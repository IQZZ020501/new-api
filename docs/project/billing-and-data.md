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
| `ChannelModelTestHistory` | 按渠道、模型和整点小时记录最近完成的渠道测试结果与耗时，用于渠道状态 24 小时历史兜底 | `model/channel_test_result.go` |
| `Model`、`Vendor` | 展示和管理模型/供应商元数据 | `model/model_meta.go`、`model/vendor_meta.go` |
| `SubscriptionPlan`、`UserSubscription` | 订阅规则、周期、额度、用户持有状态和已用额度 | `model/subscription.go` |
| `Task`、`Midjourney` | 异步生成请求、上游任务 ID、状态、属性和计费上下文 | `model/task.go`、`model/midjourney.go` |
| `Log`、`QuotaData` | 单次消费日志和聚合用量 | `model/log.go`、`model/usedata.go` |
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

## 价格计算模式

当前价格计算包含以下来源：

- 模型倍率与补全倍率。
- 按次固定模型价格。
- 缓存、图像、音频及任务参数等附加倍率。
- 基于表达式的动态/阶梯计费。
- 用户分组倍率。

预扣入口是 `relay/helper/price.go`，实际结算按请求类型进入 `service/text_quota.go`、`service/quota.go`、任务计费服务或动态计费结算。

动态计费表达式的变量、版本、token 归一化和换算公式以 [Billing Expression System](../../pkg/billingexpr/expr.md) 为唯一详细说明。本文件只说明它在总链路中的位置。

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
