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
import { getSuccessRateLevel } from '@/features/performance-metrics/lib/format'

import type { ChannelStatusRow } from '../api'

export type ModelHealth =
  | 'healthy'
  | 'degraded'
  | 'critical'
  | 'idle'
  | 'disabled'

export function modelHealth(row: ChannelStatusRow): ModelHealth {
  if (row.last_test?.success_rate === 0) return 'critical'
  if (!row.enabled) return 'disabled'
  if (row.last_test) {
    return row.last_test.success_rate === 100 ? 'healthy' : 'degraded'
  }
  const rate = row.metrics?.hourly_success_rates.at(-1)
  if (rate == null) return 'idle'
  switch (getSuccessRateLevel(rate)) {
    case 'excellent':
    case 'good':
      return 'healthy'
    case 'warning':
      return 'degraded'
    case 'critical':
      return 'critical'
    default:
      return 'idle'
  }
}

const healthPriority: Record<ModelHealth, number> = {
  critical: 0,
  degraded: 1,
  healthy: 2,
  idle: 3,
  disabled: 4,
}

export function filterModels(
  models: ChannelStatusRow[],
  search: string,
  filter: ModelHealth | 'all'
) {
  const query = search.trim().toLowerCase()
  const visible: ChannelStatusRow[] = []
  const counts: Record<ModelHealth | 'all', number> = {
    all: 0,
    healthy: 0,
    degraded: 0,
    critical: 0,
    idle: 0,
    disabled: 0,
  }
  for (const row of models) {
    if (!row.model_name.toLowerCase().includes(query)) continue
    const health = modelHealth(row)
    counts[health]++
    counts.all++
    if (filter === 'all' || filter === health) visible.push(row)
  }
  visible.sort(
    (a, b) => healthPriority[modelHealth(a)] - healthPriority[modelHealth(b)]
  )
  return { visible, counts }
}
