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
import type { AnomalyCategory } from './types'

export const ANOMALY_CATEGORIES: Array<{
  value: AnomalyCategory
  labelKey: string
}> = [
  { value: 'all', labelKey: 'All Anomalies' },
  { value: 'zero_quota_consume', labelKey: 'Zero Charge to Review' },
  { value: 'stream_missing_usage', labelKey: 'Missing Usage After Disconnect' },
  { value: 'upstream_error', labelKey: 'Upstream Error' },
  { value: 'local_estimated', labelKey: 'Estimated Billing' },
  { value: 'quota_clamped', labelKey: 'Quota Clamped' },
  { value: 'stream_disconnect_reported', labelKey: 'Disconnect Settled' },
]
