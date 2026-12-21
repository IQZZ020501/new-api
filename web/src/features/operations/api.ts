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
import { api } from '@/lib/api'

import type {
  AnomalyReconciliationResponse,
  ChannelProfitReportResponse,
  OperationsCostConfig,
  OperationsOverviewResponse,
  OperationsRefundBatchRecord,
  OperationsRefundExecuteRequest,
  OperationsRefundExecuteResponse,
  OperationsRefundPreviewResponse,
  OperationsRefundRequest,
  SpeedAnalysisResponse,
} from './types'

interface ApiEnvelope<T> {
  success: boolean
  message?: string
  data?: T
}

function unwrap<T>(res: ApiEnvelope<T>, fallbackError: string): T {
  if (!res.success || res.data === undefined) {
    throw new Error(res.message || fallbackError)
  }
  return res.data
}

export async function getOperationsOverview(params: {
  start_timestamp: number
  end_timestamp: number
  channel_id?: number
  group?: string
  model_name?: string
}): Promise<OperationsOverviewResponse> {
  const { data } = await api.get<ApiEnvelope<OperationsOverviewResponse>>(
    '/api/operations/overview',
    { params }
  )
  return unwrap(data, 'Failed to load operations overview')
}

export async function getOperationsChannelProfit(params: {
  start_timestamp: number
  end_timestamp: number
  group?: string
  model_name?: string
}): Promise<ChannelProfitReportResponse> {
  const { data } = await api.get<ApiEnvelope<ChannelProfitReportResponse>>(
    '/api/operations/channel-profit',
    { params }
  )
  return unwrap(data, 'Failed to load channel profit report')
}

export async function getOperationsCostConfig(): Promise<OperationsCostConfig> {
  const { data } = await api.get<ApiEnvelope<OperationsCostConfig>>(
    '/api/operations/cost-config',
    { skipBusinessError: true, skipErrorHandler: true }
  )
  return unwrap(data, 'Failed to load cost configuration')
}

export async function updateOperationsCostConfig(
  payload: OperationsCostConfig & {
    channel_only?: boolean
    apply_to_history?: boolean
  }
): Promise<OperationsCostConfig> {
  const { data } = await api.put<ApiEnvelope<OperationsCostConfig>>(
    '/api/operations/cost-config',
    payload,
    { skipBusinessError: true, skipErrorHandler: true }
  )
  return unwrap(data, 'Failed to save cost configuration')
}

export async function getOperationsAnomalies(params: {
  start_timestamp: number
  end_timestamp: number
  category?: string
  channel_id?: number
  model_name?: string
  group?: string
  page?: number
  page_size?: number
}): Promise<AnomalyReconciliationResponse> {
  const { data } = await api.get<ApiEnvelope<AnomalyReconciliationResponse>>(
    '/api/operations/anomalies',
    { params }
  )
  return unwrap(data, 'Failed to load anomaly audit report')
}

export async function getOperationsSpeedAnalysis(params: {
  start_timestamp: number
  end_timestamp: number
  tier?: string
  channel_id?: number
  model_name?: string
  group?: string
}): Promise<SpeedAnalysisResponse> {
  const { data } = await api.get<ApiEnvelope<SpeedAnalysisResponse>>(
    '/api/operations/speed-analysis',
    { params }
  )
  return unwrap(data, 'Failed to load speed analysis report')
}

export async function previewOperationsBatchRefund(
  payload: OperationsRefundRequest
): Promise<OperationsRefundPreviewResponse> {
  const { data } = await api.post<ApiEnvelope<OperationsRefundPreviewResponse>>(
    '/api/operations/refund/preview',
    payload,
    { skipBusinessError: true, skipErrorHandler: true }
  )
  return unwrap(data, 'Failed to preview batch refund')
}

export async function executeOperationsBatchRefund(
  payload: OperationsRefundExecuteRequest
): Promise<OperationsRefundExecuteResponse> {
  const { data } = await api.post<ApiEnvelope<OperationsRefundExecuteResponse>>(
    '/api/operations/refund/execute',
    payload,
    { skipBusinessError: true, skipErrorHandler: true }
  )
  return unwrap(data, 'Failed to execute batch refund')
}

export async function listOperationsRefundHistory(): Promise<
  OperationsRefundBatchRecord[]
> {
  const { data } = await api.get<ApiEnvelope<OperationsRefundBatchRecord[]>>(
    '/api/operations/refund/history',
    { skipBusinessError: true, skipErrorHandler: true }
  )
  return unwrap(data, 'Failed to load refund history')
}
