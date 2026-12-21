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
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  formatCompactCount,
  formatLatencyMs,
  formatMoney,
  formatPercent,
  formatServiceTierName,
  formatTps,
  resolveTimeRange,
} from '../format'

test('formatMoney handles signed, negative, small, and non-finite amounts', () => {
  assert.equal(formatMoney(12.5, '¥'), '¥12.50')
  assert.equal(formatMoney(12.5, '¥', { signed: true }), '+¥12.50')
  assert.equal(formatMoney(-3.45, '¥', { signed: true }), '-¥3.45')
  assert.equal(formatMoney(0.0025, '¥'), '¥0.0025')
  assert.equal(formatMoney(Number.NaN, '¥'), '—')
})

test('format helpers format counts, latency, tps, and service tiers', () => {
  assert.equal(formatCompactCount(1_250_000), '1.25M')
  assert.equal(formatCompactCount(12_400), '12.4K')
  assert.equal(formatPercent(46.666), '46.7%')
  assert.equal(formatLatencyMs(420), '420ms')
  assert.equal(formatLatencyMs(1350), '1.35s')
  assert.equal(formatLatencyMs(0), '-')
  assert.equal(formatTps(98.44), '98.4 tok/s')
  assert.equal(formatTps(0), '-')
  assert.equal(formatServiceTierName('priority'), 'Fast')
  assert.equal(formatServiceTierName('fast'), 'Fast')
  assert.equal(formatServiceTierName('ultrafast'), 'Ultrafast')
  assert.equal(formatServiceTierName('default'), 'Standard')
})

test('resolveTimeRange calculates exact preset windows', () => {
  const fixedNow = new Date(2026, 11, 20, 15, 30, 0).getTime()
  const today = resolveTimeRange('today', fixedNow)
  const expectedStart = Math.floor(
    new Date(2026, 11, 20, 0, 0, 0).getTime() / 1000
  )
  assert.equal(today.start_timestamp, expectedStart)
  assert.equal(today.end_timestamp, Math.floor(fixedNow / 1000))

  const week = resolveTimeRange('7d', fixedNow)
  assert.equal(week.end_timestamp - week.start_timestamp, 7 * 24 * 3600)
})
