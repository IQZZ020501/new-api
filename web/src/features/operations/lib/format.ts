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
import type { OperationsTimePreset } from '../types'

export function resolveTimeRange(
  preset: OperationsTimePreset,
  nowMs = Date.now()
): { start_timestamp: number; end_timestamp: number } {
  const end = Math.floor(nowMs / 1000)
  if (preset === 'today') {
    const d = new Date(nowMs)
    d.setHours(0, 0, 0, 0)
    return {
      start_timestamp: Math.floor(d.getTime() / 1000),
      end_timestamp: end,
    }
  }
  if (preset === '24h') {
    return { start_timestamp: end - 24 * 3600, end_timestamp: end }
  }
  if (preset === '30d') {
    return { start_timestamp: end - 30 * 24 * 3600, end_timestamp: end }
  }
  return { start_timestamp: end - 7 * 24 * 3600, end_timestamp: end }
}

export function formatMoney(
  value: number | null,
  symbol = '¥',
  options?: { signed?: boolean; decimals?: number }
): string {
  if (value === null || !Number.isFinite(value)) return '—'
  const decimals =
    options?.decimals ?? (Math.abs(value) > 0 && Math.abs(value) < 0.01 ? 4 : 2)
  const absFormatted = Math.abs(value).toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
  if (value < 0) return `-${symbol}${absFormatted}`
  if (options?.signed && value > 0) return `+${symbol}${absFormatted}`
  return `${symbol}${absFormatted}`
}

export function formatUSD(value: number): string {
  return formatMoney(value, '$')
}

export function formatPercent(value: number | null, decimals = 1): string {
  if (value === null || !Number.isFinite(value)) return '—'
  return `${value.toFixed(decimals)}%`
}

export function formatCompactCount(value: number): string {
  if (!Number.isFinite(value)) return '0'
  if (Math.abs(value) >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(2)}M`
  }
  if (Math.abs(value) >= 1_000) {
    return `${(value / 1_000).toFixed(1)}K`
  }
  return Math.round(value).toLocaleString()
}

export function formatLatencyMs(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '-'
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`
  return `${Math.round(ms)}ms`
}

export function formatTps(tps: number): string {
  if (!Number.isFinite(tps) || tps <= 0) return '-'
  return `${tps.toFixed(1)} tok/s`
}

export function formatServiceTierName(tier: string): string {
  const t = (tier || '').trim().toLowerCase()
  if (t === 'priority' || t === 'fast') return 'Fast'
  if (t === 'ultrafast') return 'Ultrafast'
  if (t === 'default') return 'Standard'
  if (t === 'flex') return 'Flex'
  return t || '-'
}
