/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

export type BillingBasis = 'base_usd' | 'billed_usd'

export interface ChannelCostRule {
  upstream_rmb_per_usd: number
  upstream_multiplier: number
  billing_basis: BillingBasis
  note?: string
}

export interface OperationsCostConfig {
  revision: number
  site_rmb_per_usd: number
  currency_symbol: string
  internal_groups: string[]
  channel_costs: Record<string, ChannelCostRule>
}

export interface OperationsOverviewSummary {
  currency_symbol: string
  site_rmb_per_usd: number
  revenue_rmb: number
  billed_usd: number
  internal_billed_usd: number
  cost_rmb: number | null
  internal_cost_rmb: number | null
  total_cost_rmb: number | null
  gross_profit_rmb: number | null
  net_profit_rmb: number | null
  gross_margin_pct: number | null
  cost_coverage_pct: number
  configured_channel_count: number
  unconfigured_channel_count: number
  total_requests: number
  error_requests: number
  success_rate_pct: number
  active_users: number
  total_prompt_tokens: number
  total_completion_tokens: number
  cache_read_tokens: number
  cache_hit_rate_pct: number | null
  anomaly_count: number
}

export interface OperationsTimePoint {
  bucket_label: string
  timestamp: number
  revenue_rmb: number
  cost_rmb: number | null
  gross_profit_rmb: number | null
  requests: number
  error_requests: number
}

export interface OperationsGroupRow {
  group: string
  is_internal: boolean
  requests: number
  billed_usd: number
  revenue_rmb: number
  cost_rmb: number | null
  gross_profit_rmb: number | null
  gross_margin_pct: number | null
}

export interface OperationsModelRow {
  model_name: string
  requests: number
  billed_usd: number
  revenue_rmb: number
  cost_rmb: number | null
  gross_profit_rmb: number | null
}

export interface ChannelTopModel {
  model_name: string
  requests: number
  revenue_rmb: number
  cost_rmb: number | null
}

export type ProfitStatus =
  | 'profit'
  | 'loss'
  | 'breakeven'
  | 'unconfigured'
  | 'internal_only'

export interface ChannelProfitRow {
  channel_id: number
  channel_name: string
  channel_type: number
  status: number
  group: string
  tag: string
  balance: number
  requests: number
  error_requests: number
  success_rate_pct: number
  billed_usd: number
  base_usd: number
  internal_billed_usd: number
  revenue_rmb: number
  cost_rmb: number | null
  internal_cost_rmb: number | null
  gross_profit_rmb: number | null
  gross_margin_pct: number | null
  cost_configured: boolean
  cost_rule?: ChannelCostRule
  profit_status: ProfitStatus
  top_models?: ChannelTopModel[]
}

export interface OperationsOverviewResponse {
  start_timestamp: number
  end_timestamp: number
  granularity: 'hour' | 'day'
  summary: OperationsOverviewSummary
  series: OperationsTimePoint[]
  groups: OperationsGroupRow[]
  top_channels: ChannelProfitRow[]
  top_models: OperationsModelRow[]
}

export interface ChannelProfitReportResponse {
  start_timestamp: number
  end_timestamp: number
  config: OperationsCostConfig
  summary: OperationsOverviewSummary
  channels: ChannelProfitRow[]
}

export type AnomalyCategory =
  | 'all'
  | 'zero_quota_consume'
  | 'stream_missing_usage'
  | 'stream_disconnect_reported'
  | 'upstream_error'
  | 'quota_clamped'
  | 'local_estimated'

export interface AnomalySummary {
  total_anomalies: number
  zero_quota_count: number
  zero_quota_tokens: number
  stream_missing_count: number
  stream_reported_count: number
  upstream_error_count: number
  quota_clamped_count: number
  local_estimated_count: number
  affected_channel_count: number
  affected_model_count: number
}

export interface AnomalyChannelBreakdown {
  channel_id: number
  channel_name: string
  total: number
  zero_quota_count: number
  stream_missing_count: number
  upstream_error_count: number
  local_estimated_count: number
}

export interface AnomalyModelBreakdown {
  model_name: string
  total: number
  zero_quota_count: number
  stream_missing_count: number
  upstream_error_count: number
}

export interface AnomalyItem {
  log_id: number
  created_at: number
  category: string
  categories: string[]
  severity: 'high' | 'medium' | 'low' | string
  channel_id: number
  channel_name: string
  model_name: string
  username: string
  group: string
  prompt_tokens: number
  completion_tokens: number
  quota: number
  billed_usd: number
  use_time: number
  is_stream: boolean
  request_body_size: number
  status_code: number
  end_reason: string
  disconnect_usage: string
  request_id: string
  upstream_request_id: string
  detail: string
}

export interface AnomalyReconciliationResponse {
  start_timestamp: number
  end_timestamp: number
  summary: AnomalySummary
  by_channel: AnomalyChannelBreakdown[]
  by_model: AnomalyModelBreakdown[]
  items: AnomalyItem[]
  total: number
  page: number
  page_size: number
}

export type SpeedTierFilter = 'all' | 'priority' | 'ultrafast'

export interface SpeedAnalysisSummary {
  total_speed_requests: number
  fast_requested: number
  fast_confirmed: number
  fast_effective_rate_pct: number
  ultrafast_requested: number
  ultrafast_confirmed: number
  ultrafast_effective_rate_pct: number
  downgraded_count: number
  not_forwarded_count: number
  unconfirmed_count: number
  billed_accelerated_count: number
  avg_ttft_confirmed_ms: number
  avg_ttft_downgraded_ms: number
  avg_tps_confirmed: number
  avg_tps_downgraded: number
}

export type SpeedVerdict =
  | 'verified'
  | 'partial'
  | 'ineffective'
  | 'not_forwarded'
  | 'unconfirmed'

export interface SpeedChannelTierRow {
  channel_id: number
  channel_name: string
  model_name?: string
  tier: string
  requested: number
  forwarded: number
  confirmed: number
  downgraded: number
  not_forwarded: number
  unconfirmed: number
  billed_accelerated: number
  effective_rate_pct: number
  avg_ttft_confirmed_ms: number
  avg_ttft_downgraded_ms: number
  avg_tps_confirmed: number
  avg_tps_downgraded: number
  verdict: SpeedVerdict
}

export interface SpeedSampleItem {
  log_id: number
  created_at: number
  channel_id: number
  channel_name: string
  model_name: string
  username: string
  group: string
  requested_tier: string
  forwarded_tier: string
  upstream_tier: string
  billed_tier: string
  outcome: 'confirmed' | 'downgraded' | 'not_forwarded' | 'unconfirmed'
  frt_ms: number
  use_time: number
  completion_tokens: number
  tps: number
  request_id: string
}

export interface SpeedAnalysisResponse {
  start_timestamp: number
  end_timestamp: number
  summary: SpeedAnalysisSummary
  by_channel: SpeedChannelTierRow[]
  by_model: SpeedChannelTierRow[]
  recent_samples: SpeedSampleItem[]
}

export type OperationsTimePreset = 'today' | '24h' | '7d' | '30d'

export interface OperationsRefundRequest {
  start_timestamp: number
  end_timestamp: number
  channel_id?: number
  model_name?: string
  group?: string
  username?: string
  category: AnomalyCategory
  refund_ratio: number
  exclude_root: boolean
}

export type OperationsRefundExecuteRequest = OperationsRefundRequest & {
  reason: string
  preview_token: string
}

export interface OperationsRefundUserSummary {
  user_id: number
  username: string
  log_count: number
  original_quota: number
  refund_quota: number
  refund_usd: number
}

export interface OperationsRefundChannelSummary {
  channel_id: number
  channel_name: string
  log_count: number
  refund_quota: number
  refund_usd: number
}

export interface OperationsRefundPreviewResponse {
  preview_token: string
  start_timestamp: number
  end_timestamp: number
  refund_ratio: number
  exclude_root: boolean
  truncated: boolean
  matched_logs: number
  already_refunded_logs: number
  skipped_root_logs: number
  skipped_subscription_logs: number
  skipped_unsafe_logs: number
  affected_users: number
  total_original_quota: number
  total_refund_quota: number
  total_refund_usd: number
  users: OperationsRefundUserSummary[]
  channels: OperationsRefundChannelSummary[]
}

export interface OperationsRefundExecuteResponse {
  batch_id: string
  matched_logs: number
  affected_users: number
  total_refund_quota: number
  total_refund_usd: number
  reason: string
  created_at: number
  logs_pending: boolean
  users: OperationsRefundUserSummary[]
}

export interface OperationsRefundBatchRecord {
  id: number
  batch_id: string
  operator_id: number
  operator_name: string
  start_timestamp: number
  end_timestamp: number
  category: AnomalyCategory
  channel_id: number
  model_name: string
  group: string
  username: string
  refund_ratio: number
  exclude_root: boolean
  reason: string
  affected_users: number
  matched_logs: number
  total_refund_quota: number
  total_refund_usd: number
  logs_pending: boolean
  created_at: number
}
