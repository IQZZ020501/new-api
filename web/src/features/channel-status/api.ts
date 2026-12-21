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
import type { PerfModelSummary } from '@/features/performance-metrics/types'
import { api } from '@/lib/api'

export type ChannelStatusRow = {
  meta_id?: number
  created_time?: number
  model_name: string
  icon?: string
  enabled: boolean
  channels?: { enabled: number; total: number }
  last_test?: { tested_at: number; success_rate: number }
  test_metrics?: {
    hourly_success_rates: (number | null)[]
    success_rate: number
    avg_latency_ms: number
  }
  my_cache_rate?: number
  my_cache_no_requests?: boolean
  metrics?: Pick<
    PerfModelSummary,
    'avg_latency_ms' | 'avg_tps' | 'success_rate'
  > & {
    hourly_success_rates: (number | null)[]
  }
}

export type ChannelStatusSnapshot = {
  updated_at: number
  cache_reset_at?: number
  models: ChannelStatusRow[]
}

export async function getChannelStatus(): Promise<ChannelStatusSnapshot> {
  const { data } = await api.get<{
    success: boolean
    message?: string
    data?: ChannelStatusSnapshot
  }>('/api/channel-status', { skipBusinessError: true, skipErrorHandler: true })
  if (!data.success || !data.data) throw new Error(data.message)
  return data.data
}
