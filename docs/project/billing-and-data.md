# 数据与计费设计

## 核心数据关系

```mermaid
erDiagram
    USER ||--o{ TOKEN : owns
    USER ||--o{ TOP_UP : creates
    USER ||--o{ USER_SUBSCRIPTION : holds
    SUBSCRIPTION_PLAN ||--o{ USER_SUBSCRIPTION : defines
    CHANNEL ||--o{ ABILITY : provides
    MODEL ||--o{ ABILITY : matched_by_name
    USER ||--o{ LOG : generates
    TOKEN ||--o{ LOG : authorizes
    CHANNEL ||--o{ LOG : serves
    USER ||--o{ TASK : submits
    CHANNEL ||--o{ TASK : executes
```

下图表示业务上的逻辑关联，不表示数据库一定声明了外键约束。主要实体及职责：

| 实体 | 关键含义 | 文件 |
| --- | --- | --- |
| `User` | 身份、角色、状态、分组、钱包额度、已用额度和用户设置 | `model/user.go` |
| `Token` | 模型调用凭证及有效期、额度、模型、分组、IP、指定渠道限制 | `model/token.go` |
| `Channel` | 上游类型、密钥、模型、分组、优先级、权重、映射和覆盖配置 | `model/channel.go` |
| `Ability` | `group + model + channel_id` 的可用关系，以及该渠道对该模型最近完成的测试时间与结果 | `model/ability.go`、`model/channel_test_result.go` |
| `ChannelModelTestHistory` | 按渠道、模型和整点小时记录最近完成的渠道测试结果与耗时，供渠道状态接口单独汇总 `test_metrics` | `model/channel_test_result.go` |
| `Model`、`Vendor` | 展示和管理模型/供应商元数据 | `model/model_meta.go`、`model/vendor_meta.go` |
| `SubscriptionPlan`、`UserSubscription` | 订阅规则、周期、额度、用户持有状态和已用额度 | `model/subscription.go` |
| `Task`、`Midjourney` | 异步生成请求、上游任务 ID、状态、属性和计费上下文 | `model/task.go`、`model/midjourney.go` |
| `Log`、`QuotaData` | 单次消费日志和聚合用量 | `model/log.go`、`model/usedata.go` |
| `OperationsCostVersion` | 运营报表使用的站点折算价、自用分组、渠道成本规则及生效时间 | `model/operations.go` |
| `OperationsRefundBatch`、`OperationsRefundItem` | 批量退款的操作人、范围、原因、执行时金额、逐笔退款依据与日志同步状态 | `model/operations_refund.go`、`model/operations_refund_log.go` |
| `PerfMetric` | 按模型、分组和时间段聚合的请求性能 | `model/perf_metric.go`、`pkg/perf_metrics/` |
| `Option` | 数据库存储的运行时系统配置 | `model/option.go` |

## 数据库边界

主业务库和日志库均通过 GORM 访问。`SQL_DSN` 决定主库，`LOG_SQL_DSN` 可指定独立日志库；缺省使用 SQLite。所有数据变更必须兼容 SQLite、MySQL >= 5.7.8 和 PostgreSQL >= 9.6。

额度是整数内部单位。界面显示和真实货币之间的换算由系统配置控制，不要在新功能中自行引入另一套单位。

个人缓存率取自 `LOG_DB` 中单个用户的消费日志，不参与计费。排除渠道测试、标记为估算的用量和缺少缓存统计的记录。汇总 `other.cache_tokens` 与完整输入量后计算百分比。完整输入量优先取 `other.input_tokens_total`，否则 OpenAI 格式使用 `prompt_tokens`，Claude 格式合计普通输入、缓存读取和缓存写入。个人数据缺失时不使用共享性能统计代替。

- 今日缓存率按服务器时区从当天零点统计到当前请求时间，次日零点自动切换范围，无需清空日志或上游缓存。两个接口均返回 `cache_reset_at`，表示下次切换的 Unix 秒数。
- 渠道状态按当前用户 ID 和可见分组逐模型计算。模型调用分析通过 `GET /api/data/cache-rate` 请求单个用户的跨模型汇总。默认仅统计本人，只有管理员可以指定 `username` 选择其他账号。
- 当天没有消费记录时返回零并标注暂无调用。有消费但无法取得有效输入与缓存用量时省略百分比。有效输入的缓存读取量为零时，命中率为零且不标注暂无调用。
- 历史查询仍可通过 `/api/data/self` 或管理接口 `/api/data/` 的 `include_cache_rate=true` 获取原筛选时段的加权百分比。无有效用量时省略顶层 `cache_rate`，其余额度数据保持不变。

## 使用日志汇总

通用日志的汇总使用与列表相同的时间、账号、模型、令牌、分组、渠道和请求 ID 筛选，按全部匹配的消费记录计算。个人接口按登录用户 ID 限定范围。管理员默认排除模型测试，可手动包含。只筛选错误、充值等非消费类型时，消费请求数和费用为零。

- 总请求数为消费日志条数，费用按日志实际扣除额度合计。原有 RPM、TPM 统计最近 60 秒。
- 总 Tokens 为完整输入与输出之和。页面「输入」指完整输入减去缓存读与缓存写，思考量已包含在输出中。缓存写优先使用 `cache_write_tokens`，旧记录使用创建总数或分时写入量，避免重复计算。
- 缓存率对当前筛选范围中有可靠缓存数据的输入 Token 加权。无消费时为 0%，有消费但无有效数据时为未知。
- 整体 TPS 为有有效耗时的输出 Token 总和除以相应的生成秒数。优先取 `generation_ms`，旧日志按 `use_time` 估算，流式调用扣除有效的首响应耗时 `frt`。无可用耗时或没有记录思考量时，对应字段为 `null`。

## 运营报表

`/api/operations/*` 仅供管理员和根用户使用。报表查询最多覆盖 90 天，逐行读取日志库中的匹配记录，排除渠道测试。汇总遍历整个查询范围，异常明细只保留所请求的一页，加速分析最多展示最近 50 个样本。

管理员与根用户都可查看以下两项。

- 异常对账按日志条数去重，同一条记录可同时命中多个类别。断流按 `stream_status.disconnect_usage` 区分已收到和缺失用量。零扣费筛查排除订阅和有明确免费定价的调用。错误日志、额度触及上限和本地估算用量分别标记。
- 加速分析按客户端申请的档位分组，`priority` 和 `fast` 合并为 Fast。只有申请、转发、上游返回三档一致才计入原档确认。其余分为未转发、降档和未确认。加速计费次数按实际结算档统计，TPS 沿用使用日志的加权口径。

经营概览、渠道收益和成本配置的读写均限根用户。收入和成本来自消费日志及配置折算，属于估算值，无法代替支付流水和上游账单。配置仅用于统计，不改变用户扣款。

- 对外收入按扣除退款后的额度折算。成本按渠道选择实扣额度或还原分组倍率后的基础额度，再乘上游倍率与采购单价。自用分组按名称区分大小写，单列消耗和成本，不计对外收入。净收益从对外毛利中再减去自用成本。
- 补扣和退款按日志发生时间计入当期，均不增加请求数。异步任务优先按提交时间选取成本配置，旧记录缺少有效提交时间时按日志时间选取。缓存率与个人用量统计共用有效输入和缓存读取口径。
- 成本覆盖率按对外扣费、退款的绝对额度加权。缺少费用依据时，对应的成本、利润和利润率返回 `null`。自用成本缺失会影响净收益，仍可单独计算配置完整的对外毛利。
- 主库按版本追加保存配置。首次编辑兼容旧的 `operations.cost_config`，保留原值作为历史基准。站点和各渠道的首次设置可用于估算此前没有规则的时期。后续调整或移除从保存后的下一秒生效，重新添加规则不会补写移除期间的成本。保存需携带读取时的 `revision`，版本冲突返回 HTTP 409。

## 按时间段批量回退退款

根用户在「运营管理 → 异常对账」操作。预览、执行和查询最近 50 个批次的接口都使用 `RootAuth`。退款返还站内额度，不触发外部支付渠道退款。

- `POST /api/operations/refund/preview` 按起止时间（Unix 秒，含两端，跨度最多 30 天）、渠道、模型、分组和用户名查找正扣费消费，排除渠道测试。超过 20,000 条候选时返回截断提示，不允许执行。沿用异常对账的分类，`all` 仅指全部异常类别。已结算断流也属于对账类别，操作人应当核实是否确需退费。
- 只处理明确标记为钱包扣费的异常记录。跳过订阅、资金来源不明、异步任务及其结算调整、已关联退款的请求和已批退的消费。默认排除根用户，可显式取消。按每条原始额度的 1% 至 100% 整数百分比四舍五入，零值跳过。每笔最多批退一次，部分退款也占用这次机会。
- 预览不修改余额。确认时调用 `POST /api/operations/refund/execute`，提交原筛选条件、比例、预览凭据和 1 至 200 字的原因。凭据有效 10 分钟，绑定操作人、退款范围、换算单位与逐笔金额。跨实例使用时各节点须共享签名配置。执行时重新计算，预览过期、条件或明细改变、重复确认返回 HTTP 409，需要重新预览。
- 主库事务写入批次和逐笔凭证，同时恢复用户钱包和原 API 令牌剩余额度，扣减相应已用额度。仅因额度耗尽而停用、未过期且恢复正余额的令牌会重新启用。账户或令牌缺失、归属不符、已入账的用量不足或余额将溢出时整批回滚，返回 HTTP 422。启用批量更新时应等待原消费入账后再预览。
- 主库对 SQL 消费日志 ID 建唯一约束。ClickHouse 的日志 ID 可能为 0，改用请求 ID，跳过缺失或候选中重复的请求 ID。每笔退款写一条退款日志，在退款时计入报表，并按原消费时间和分组倍率冲销。
- 同库时退款日志与余额一同提交。分库时先持久化明细与待同步状态，提交后按批次和明细 ID 生成固定的退款请求 ID。写入失败时 `logs_pending` 为真，表示额度已退，主节点每分钟重试补写缺失日志，不再触碰余额。可用 `GET /api/operations/refund/history` 核对，待同步期间使用日志和运营报表可能晚于钱包更新。新批次保存执行时折算的金额，旧记录缺少快照时按当前单位换算。

## 价格计算模式

当前价格计算包含以下来源：

- 模型倍率与补全倍率。
- 按次固定模型价格。
- 缓存、图像、音频及任务参数等附加倍率。
- 基于表达式的动态/阶梯计费。
- 用户分组倍率。

预扣入口是 `relay/helper/price.go`，实际结算按请求类型进入 `service/text_quota.go`、`service/quota.go`、任务计费服务或动态计费结算。

动态计费表达式的变量、版本、token 归一化和换算公式以 [Billing Expression System](../../pkg/billingexpr/expr.md) 为唯一详细说明。本文件只说明它在总链路中的位置。

### 分组单价

在 `billing_setting.group_billing_expr` 中按实际使用分组和原始模型 ID 配置标准档表达式。例如 `{"retail":{"shared":"tier(\"base\", p * 2 + c * 10 + cr * 0.2)"}}`。通过管理员选项接口保存时，value 是整张表序列化后的 JSON 字符串。写入前校验全部表达式，非法配置保留原表。用空对象 `{}` 清除覆盖。

仅 `tiered_expr` 模型使用分组单价。未命中时回退到该模型的全局表达式。表达式系数不含分组倍率，使用分组或用户专属倍率仍只应用一次。全局模型价格同步与分组价格独立，更新全局价后应另行复核已覆盖的分组。

### OpenAI 速度档

采用 `tiered_expr` 的 OpenAI 文本模型以管理员配置的表达式作为标准价。`service/service_tier.go` 按模型和服务档选择[官方 API 价格](https://developers.openai.com/api/docs/pricing#text-tokens)（核对日期 2026-12-19）。加速价使用独立表达式，沿用请求开始时的分组倍率和额度换算，工具调用费单算。固定价、倍率模式和单独命名的 Compact 计价项沿用原配置。

- Fast 接受 `priority`、`fast`。GPT-6 系列及 GPT-5.6 的列价模型按 272,000 输入 token（含缓存）区分长短上下文。GPT-5.5 仅在输入少于 272,000 时有 Fast 价。
- Ultrafast 适用于 GPT-6.2 Astra、GPT-6.2 Sol、GPT-6 Astra、GPT-6.1 Sol。前两者在太平洋时间 2027-03-01 零点前为官方标准价的 3 倍，此后为 6 倍。后两者为 6 倍。以请求开始时间为准。
- 请求加速时保留钱包和令牌的预扣检查。按渠道实际发出的档位补充预留，跨渠道重试只补差额。最终服务档不得超过客户端申请档和实际转发档，上游从 Ultrafast 降至 Fast 时按 Fast 价结算。模型被替换、档位缺失、未透传、超出授权或未列价时按标准表达式结算。表达式执行失败时，额外预留的加速差额不能计入回退费用。
- 维护价格时同步核对 `service/service_tier_test.go` 的缓存拆分、上下文、促销时间、降档和分组倍率用例。日志的 `expr_b64` 保存实际结算表达式，便于核账。

## 统一计费会话

`service.BillingSession` 封装一次请求的预扣、补充预留、结算和退款。它同时处理资金来源与 API 令牌额度，避免各 Relay 处理器自行拼装扣费步骤。

```mermaid
stateDiagram-v2
    [*] --> Created
    Created --> PreConsumed: 令牌与资金来源预扣成功
    PreConsumed --> Reserved: 实际上限提高时补充预留
    PreConsumed --> Settled: 上游成功，按差额结算
    Reserved --> Settled: 按实际用量结算
    PreConsumed --> Refunded: 请求失败
    Reserved --> Refunded: 请求失败
    Settled --> [*]
    Refunded --> [*]
```

关键约束：

- 预扣先处理令牌额度，再处理资金来源；资金来源失败时回滚令牌额度。
- 结算以 `actualQuota - preConsumedQuota` 为差额，正数补扣，负数退还。
- `Settle` 和 `Refund` 有状态保护，避免同一会话重复处理。
- OpenAI 文本流在客户端断开后用 `other.stream_status.disconnect_usage` 标记对账状态。`reported` 表示收到上游最终用量，按原分组快照和实际确认的速度档结算。未完成响应有明确用量时按标准档计费。`missing` 表示未取得可用的最终用量，退回 Token 预扣，仅结算已确认的工具调用费，并通过本地与上游请求 ID 对账。断开记录保留 `client_gone`，部分文本和预估输入量不参与断开后的 Token 扣费。
- 钱包退款是非幂等加法，不能盲目重试；订阅退款依赖请求 ID 和事务保护，可有限重试。
- 免费模型跳过预扣；高额度钱包用户可按信任阈值跳过预扣，但订阅不使用该旁路。
- 异步任务可强制预扣，完成轮询后再根据真实任务参数调整。

## 资金来源与回退

资金来源实现 `service.FundingSource`：

- `WalletFunding` 操作 `User.Quota`。
- `SubscriptionFunding` 操作用户订阅额度及预扣记录。

用户计费偏好支持：

| 偏好 | 行为 |
| --- | --- |
| `subscription_first` | 默认先尝试订阅，不可用时回退钱包 |
| `wallet_first` | 先尝试钱包，额度不足时回退订阅 |
| `subscription_only` | 只使用订阅 |
| `wallet_only` | 只使用钱包 |

新增资金来源会扩大结算和退款的一致性风险；除非业务明确要求，不应绕过 `BillingSession` 或新增平行扣费链路。

## 修改计费时的验证重点

- 预扣不足时不调用上游。
- 上游成功后只结算一次，实际额高低于预扣时都正确。
- 请求失败、转换失败和重试耗尽时能退款。
- 钱包、订阅、令牌额度和日志记录保持一致。
- 普通、流式、Realtime、音频/图像和异步任务的 usage 语义正确。
- 动态表达式对 OpenAI 与 Claude usage 的 token 归一化正确。
- 数据库更新在三种受支持数据库上行为一致。
