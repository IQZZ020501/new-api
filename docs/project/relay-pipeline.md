# Relay 请求链路

本文描述同步模型请求的公共链路。Midjourney、Suno 和视频等异步任务复用鉴权、渠道分发和计费思想，但由 `TaskAdaptor` 负责提交、查询和完成态结算。

## 支持的请求格式

`types/relay_format.go` 定义公共格式，包括 OpenAI、Claude、Gemini、Responses（含 HTTP `POST /v1/responses` 与 WebSocket `GET /v1/responses`）、Responses Compact、音频、图像、Realtime、Rerank、Embedding 和任务格式。具体路径由 `router/relay-router.go` 与 `router/video-router.go` 注册。

OpenAI Responses WebSocket 模式（`GET /v1/responses` 升级为 WebSocket）经过 `TokenAuth` 与 `ModelRequestRateLimit` 鉴权限流后由 `controller.RelayResponsesWebSocket` 接管：客户端在同一条持久连接上依次发送 `type: "response.create"` 文本帧，服务端按轮次执行模型校验（沿用 `maxTokensLimit` 上限）、令牌模型白名单检查、渠道亲和/选择、预扣费与按轮结算，并在当前渠道仍可用且支持该分组和模型时复用已建立的上游 WebSocket 长连接以保持 `previous_response_id` 会话粘性；上游握手非 101 或未输出前返回错误时按 `RetryTimes` 切换渠道重试，客户端在单轮中途断开时沿用 `STREAMING_TIMEOUT` 排空读取终态用量规则，日志 `other` 额外标记 `ws: true`。

## 同步请求时序

```mermaid
sequenceDiagram
    participant C as Client
    participant M as Middleware
    participant D as Distributor
    participant R as Relay Controller
    participant A as Provider Adaptor
    participant P as Upstream Provider
    participant B as Billing

    C->>M: 请求 + API Token
    M->>M: 鉴权、模型限流、保存请求体
    M->>D: 解析 model/group
    D->>D: 检查令牌限制并选择渠道
    D->>R: 注入用户、令牌、渠道上下文
    R->>R: 校验 DTO、敏感词、估算 token 与价格
    R->>B: 预扣钱包或订阅额度
    loop 首次请求与允许的重试
        R->>A: 映射模型并转换请求
        A->>P: 调用上游
        P-->>A: 普通/流式响应与 usage
        A-->>R: 转换响应或标准化错误
    end
    R->>B: 按实际 usage 结算或失败退款
    R-->>C: 兼容格式响应
```

## 1. 路由与中间件

典型 `/v1` 请求依次经过：

1. CORS、请求解压、请求体清理和统计中间件。
2. `SystemPerformanceCheck` 拒绝系统过载时的新请求。
3. `TokenAuth` 校验 API 令牌，加载用户、分组、额度、模型/IP/渠道限制等上下文。
4. `ModelRequestRateLimit` 执行用户/模型级限流。
5. `Distribute` 解析模型和可选分组，选择初始渠道并填充渠道上下文。

不同路由的中间件组合有差异，应以路由文件中的实际顺序为准。

## 2. 渠道选择

`middleware.Distribute` 与 `service/channel_select.go` 共同完成选择：

- 指定渠道令牌直接加载目标渠道，并验证启用状态。
- 普通请求先检查令牌允许的模型集合。
- 渠道亲和命中时，优先复用仍支持当前分组和模型的渠道。
- 未命中亲和时，从能力缓存中筛选支持 `group + model` 的启用渠道。
- 选择先比较优先级，再按权重随机；`auto` 分组可在用户允许的多个分组间选择。
- 重试会排除已使用渠道；启用跨组重试时，可在当前自动分组耗尽后切换分组。

`model.Ability` 是渠道、分组和模型之间的可用关系。渠道模型、分组或状态变化时，必须同步维护能力数据和缓存。

## 3. 请求解析与预扣

`controller.Relay` 执行公共准备工作：

1. `helper.GetAndValidateRequest` 根据 Relay 格式解析并校验 DTO。
2. `relaycommon.GenRelayInfo` 把请求、用户、令牌和渠道上下文汇总为 `RelayInfo`。
3. 按配置执行敏感词检查并估算输入 token。
4. `helper.ModelPriceHelper` 按服务端选定的实际分组查找单价，计算预扣额度并冻结表达式和分组倍率。组内重试沿用快照，自动跨组重试先更新快照，必要时补足预扣，结算时退还多余预留。
5. 非免费模型通过 `service.PreConsumeBilling` 创建统一 `BillingSession`，从钱包或订阅预扣，并同步扣减令牌额度。

请求在任何后续步骤失败时，延迟清理逻辑会调用计费会话退款；符合配置的违规错误可改为收取违规费用。

## 4. 适配器职责

同步适配器实现 `relay/channel.Adaptor`。公共处理器负责调用顺序，供应商适配器负责差异：

- 初始化渠道和 Relay 信息。
- 构造 URL 与请求头。
- 转换 OpenAI、Claude、Gemini、Responses、Rerank、Embedding、Audio 或 Image 请求。
- 发送上游请求。
- 把普通或流式响应转换为客户端格式，并返回统一 usage。

OpenAI 兼容渠道可以复用 OpenAI 适配器。只有协议或认证确实不同的供应商才需要独立实现。

请求转换前可应用模型映射、系统提示词、禁用字段、参数覆盖和请求头覆盖。全局或渠道开启透传时，会跳过普通请求体转换并转发保存的原始请求体。

## 5. 响应、重试与渠道状态

公共处理器把上游非成功状态转换为 `NewAPIError`，再应用状态码映射。重试由 `controller.shouldRetry` 控制：

- 渠道类错误可触发重试。
- 标记为跳过重试的错误、指定渠道请求和已耗尽次数的请求不重试。
- 业务配置可按错误码或 HTTP 状态码决定是否重试。
- 渠道亲和失败策略可以阻止继续切换渠道。

失败会记录渠道错误；符合自动禁用条件且渠道允许自动禁用时，后台逻辑会更新渠道或多 Key 状态。请求体在每次重试前复位，确保所有适配器读取相同输入。

## 6. 结算与日志

适配器从响应中生成统一 usage。文本、音频、图像、Realtime 和任务请求分别进入对应结算函数，最终由 `BillingSession.Settle` 按“实际额度 - 预扣额度”的差值补扣或退还。

结算完成后记录用户、令牌、渠道、模型、分组、token 明细、计费模式、命中档位和请求耗时。流式请求还会记录结束原因、结束错误、已接收响应数和处理过程中收集的错误，供管理员在使用日志详情中诊断客户端断开、超时或上游读取失败。动态表达式的详细语义见 [Billing Expression System](../../pkg/billingexpr/expr.md)。

OpenAI 文本 Responses、Chat Completions 及两者互转的流式请求在客户端断开后停止下行写入，继续读取原上游连接以获取最终用量。自断开起最多等待 `STREAMING_TIMEOUT` 秒（默认 300 秒），数据和心跳均不能延长此期限。原有空闲超时及上游请求超时仍可提前结束连接。等待期间上游可能继续生成并计费。

收到有效的 Responses 终态用量或 Chat 独立用量块即可提前结束。Chat 结束块若带有用量，后续独立用量块优先。原请求等待扫描和处理结束，再进入一次结算。超时或流结束仍缺用量时，记录 `disconnect_usage=missing` 并按请求 ID 对账。原生 Responses 流式响应若已在客户端连接有效期间将无错误的终态完成事件（`response.completed` / `response.done`）及终态用量成功写回并刷新给客户端，此后客户端立即关闭连接按正常结束（`done`）记账，不覆写为 `client_gone`。其他流式适配器默认在断开时立即关闭上游。

文本消费日志在 `other` 中记录生成时长 `generation_ms`，流式请求从首个响应开始计时。上游返回有效的正数思考量时写入 `reasoning_tokens`，兼容 Chat Completions 与 Responses 的输出明细。两项均用于展示，不参与额度结算。

OpenAI Chat Completions、Responses 及 Chat 转 Responses 路径在 `other` 中分别记录 `requested_service_tier`（申请）、`forwarded_service_tier`（过滤和参数覆盖后）、`upstream_service_tier`（上游确认）和 `billed_service_tier`（结算）。未知或缺失的字段省略。每次重试保留申请档并重置渠道结果。普通响应只从成功响应的顶层取值，流式 Responses 只采信完成事件，流式 Chat 只采信结束或独立用量块。推理强度 `ultra` 与速度无关。渠道透传权限维持原设置，计费条件见 [OpenAI 速度档](billing-and-data.md#openai-速度档)。

异步任务的消费、补扣和退款日志在管理员专属的 `other.admin_info.task_submitted_at` 中保留提交时间，供[运营报表](billing-and-data.md#运营报表)按原配置估算成本。Midjourney 任务另存原始分组、倍率和提交时间，避免轮询覆盖上游时间后影响退款统计。退款成功后才记录退款日志。

## 新增渠道检查表

新增渠道前，先阅读 [development-guide.md](development-guide.md)，至少确认：

- 渠道类型、API 类型与适配器注册齐全。
- 支持的请求格式、模型列表、认证、Base URL 和错误响应已实现。
- 流式与非流式响应均能产生正确 usage。
- 客户端显式传入的 `0` 或 `false` 不会在 DTO 转发时丢失。
- 已确认 `StreamOptions` 是否受支持。
- 失败重试不会重复消费不可复用的请求体或重复结算。
