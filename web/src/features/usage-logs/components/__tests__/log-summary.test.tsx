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

import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'

import { buildApiParams, getDefaultTimeRange } from '../../lib/utils'
import type { LogStatistics } from '../../types'
import { LogUsageSummary } from '../common-logs-stats'

const i18n = createInstance()
await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })

test('common logs cover the entire local day including the last second and preserve explicit dates', () => {
  const { start, end } = getDefaultTimeRange()
  assert.equal(start.getHours(), 0)
  assert.equal(end.toDateString(), start.toDateString())
  assert.equal(end.getHours(), 23)
  assert.equal(end.getMinutes(), 59)
  assert.equal(end.getSeconds(), 59)
  const config = { page: 2, pageSize: 20, isAdmin: false }
  const today = buildApiParams({ ...config, searchParams: {} })
  assert.equal(today.start_timestamp, start.getTime() / 1000)
  assert.equal(today.end_timestamp, Math.floor(end.getTime() / 1000))
  const custom = buildApiParams({
    ...config,
    searchParams: { startTime: 100000, endTime: 200000 },
  })
  assert.equal(custom.start_timestamp, 100)
  assert.equal(custom.end_timestamp, 200)
})

const sample: LogStatistics = {
  quota: 14230050,
  rpm: 7,
  tpm: 1800,
  total_requests: 2098,
  total_tokens: 307366900,
  input_tokens: 5500000,
  output_tokens: 966900,
  cache_read_tokens: 300900000,
  cache_write_tokens: 0,
  cache_rate: 98.17,
  reasoning_tokens: 228500,
  tps: 48.21,
}

function render(stats: LogStatistics, sensitiveVisible = true) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <LogUsageSummary stats={stats} sensitiveVisible={sensitiveVisible} />
    </I18nextProvider>
  ).replaceAll(/<[^>]+>/g, '')
}

test('usage summary displays all ten measurements in order without counting reasoning twice', () => {
  const text = render(sample)
  assert.match(
    text,
    /2,098.*28[.]4601.*98[.]2%.*307[.]4M.*48[.]2.*5[.]5M.*966[.]9K.*300[.]9M.*0.*228[.]5K/
  )
  const masked = render(sample, false)
  assert.match(masked, /••••/)
  assert.doesNotMatch(masked, /28[.]4601/)
})

test('no requests, measured cache misses, and unavailable usage remain distinguishable', () => {
  const empty = render({
    ...sample,
    total_requests: 0,
    cache_rate: 0,
    tps: null,
    reasoning_tokens: null,
  })
  assert.match(empty, /0%.*No requests yet/)
  const miss = render({ ...sample, cache_rate: 0, reasoning_tokens: null })
  assert.match(miss, /0[.]0%/)
  assert.doesNotMatch(miss, /No requests yet/)
  const unknown = render({
    ...sample,
    cache_rate: null,
    tps: null,
    reasoning_tokens: null,
  })
  assert.equal(unknown.match(/—/g)?.length, 3)
})
