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
import { describe, test } from 'node:test'

import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'

import type { ChannelStatusRow } from '../api'
import { ModelStatusList } from '../components/model-status-list'
import { filterModels, modelHealth } from '../lib/status'

const i18n = createInstance()
await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })

const active: ChannelStatusRow = {
  model_name: 'Alpha',
  enabled: true,
  channels: { enabled: 1, total: 2 },
  my_cache_rate: 97.86,
  metrics: {
    avg_latency_ms: 360,
    avg_tps: 61,
    success_rate: 98,
    hourly_success_rates: [...Array<null>(22).fill(null), 100, 0],
  },
}
const idle: ChannelStatusRow = { model_name: 'Beta', enabled: true }
const disabled: ChannelStatusRow = {
  ...active,
  model_name: 'Alpha 2',
  enabled: false,
}

function renderModels(models: ChannelStatusRow[]) {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ModelStatusList snapshot={{ models, updated_at: 1800000000 }} />
    </I18nextProvider>
  )
}

describe('Channel status', () => {
  test('shows all 24 hours in green without inventing measurements when there are no requests', () => {
    const testOnly: ChannelStatusRow = {
      ...idle,
      last_test: { tested_at: 1800000000, success_rate: 0 },
      test_metrics: {
        hourly_success_rates: [...Array<null>(22).fill(null), 100, 0],
        success_rate: 50,
        avg_latency_ms: 1800,
      },
    }
    for (const row of [idle, testOnly]) {
      const html = renderModels([row])
      assert.equal(modelHealth(row), 'healthy')
      assert.match(html, /Current status<\/span><span[^>]*>Healthy/)
      assert.match(html, /All active models operational/)
      assert.equal(
        (html.match(/rounded-\[2px\][^"]*bg-emerald-500/g) ?? []).length,
        24
      )
      assert.match(html, /role="img" aria-label="No samples"/)
      assert.equal((html.match(/<dd[^>]*>—<\/dd>/g) ?? []).length, 3)
      assert.doesNotMatch(html, /Latest channel test|\d+\.\d+%|1\.80s/)
    }
  })
  test('keeps disabled models gray for hours without requests', () => {
    const row = { ...idle, enabled: false }
    assert.equal(modelHealth(row), 'disabled')
    const html = renderModels([row])
    assert.match(html, /Current status<\/span><span[^>]*>Disabled/)
    assert.equal(
      (html.match(/rounded-\[2px\][^"]*bg-muted-foreground\/15/g) ?? []).length,
      24
    )
    const disabledWithRequestsHtml = renderModels([disabled])
    assert.equal(
      (
        disabledWithRequestsHtml.match(
          /rounded-\[2px\][^"]*bg-muted-foreground\/15/g
        ) ?? []
      ).length,
      22
    )
  })
  test('grades the current hour and defaults enabled models without current-hour samples to healthy', () => {
    assert.equal(modelHealth(active), 'critical')
    assert.equal(modelHealth(disabled), 'disabled')
    const metrics = active.metrics
    assert.ok(metrics)
    for (const [latest, expected] of [
      [null, 'healthy'],
      [0, 'critical'],
      [69, 'critical'],
      [70, 'degraded'],
      [90, 'healthy'],
      [100, 'healthy'],
    ] as const) {
      assert.equal(
        modelHealth({
          ...active,
          metrics: { ...metrics, hourly_success_rates: [0, latest] },
        }),
        expected
      )
    }
  })
  test('combines search with status and keeps matching counts across filters', () => {
    const { visible, counts } = filterModels(
      [active, idle, disabled],
      '  alPHa ',
      'disabled'
    )
    assert.deepEqual(visible, [disabled])
    assert.equal(counts.all, 2)
    assert.equal(counts.critical, 1)
    assert.equal(counts.disabled, 1)
    assert.equal(counts.idle, 0)
    assert.deepEqual(filterModels([active, idle], 'missing', 'all').visible, [])
  })
  test('shows model names without channel counts or availability subtitles', () => {
    const html = renderModels([
      active,
      idle,
      { ...disabled, channels: undefined },
    ])
    assert.match(html, /Alpha/)
    assert.match(html, /Beta/)
    assert.match(html, /Alpha 2/)
    assert.doesNotMatch(
      html,
      /channels enabled|Channel enabled|Channel disabled/i
    )
  })
  test('uses only requests for current health, hourly rates and totals even when channel tests disagree', () => {
    const mixed: ChannelStatusRow = {
      ...active,
      last_test: { tested_at: 1800000000, success_rate: 100 },
      test_metrics: {
        hourly_success_rates: [...Array<null>(21).fill(null), 100, 0, 100],
        success_rate: 66.67,
        avg_latency_ms: 2000,
      },
    }
    const html = renderModels([mixed])
    assert.match(html, /Current status<\/span><span[^>]*>Unhealthy/)
    assert.match(html, /98\.00%/)
    assert.match(html, /· 0\.00%/)
    assert.match(html, /360ms/)
    assert.match(html, /61\.0 t\/s/)
    assert.doesNotMatch(html, /Latest channel test|\(Channel test\)|66\.67%/)
    assert.equal(
      (html.match(/rounded-\[2px\][^"]*bg-red-500/g) ?? []).length,
      1
    )
    assert.equal(
      (html.match(/rounded-\[2px\][^"]*bg-emerald-500/g) ?? []).length,
      23
    )
    assert.equal(
      (html.match(/rounded-\[2px\][^"]*bg-muted-foreground\/15/g) ?? []).length,
      0
    )
    assert.match(html, /· No samples/)
  })
  test('omits personal cache rates and their notes even when the API returns them', () => {
    const html = renderModels([
      active,
      { ...idle, my_cache_rate: 0, my_cache_no_requests: true },
    ])
    assert.doesNotMatch(html, /cache rate|97\.86%|No requests yet/i)
    assert.match(html, /98\.00%/)
  })
  test('shows an empty catalog separately from models without requests', () => {
    assert.match(renderModels([]), /No models available/)
  })
  test('counts enabled models without requests as healthy and sorts failures first', () => {
    const { visible, counts } = filterModels([idle, active], '', 'all')
    assert.deepEqual(visible, [active, idle])
    assert.equal(counts.healthy, 1)
    assert.equal(counts.critical, 1)
    assert.deepEqual(filterModels([idle, active], '', 'healthy').visible, [
      idle,
    ])
    const html = renderModels([idle, active])
    assert.match(html, /1 models currently unhealthy/)
    assert.match(html, /24 hours ago/)
    assert.match(html, /Now/)
  })
  test('orders newer models first within the same health bucket while keeping failures first', () => {
    const older: ChannelStatusRow = {
      model_name: 'a-old',
      enabled: true,
      created_time: 100,
      meta_id: 1,
    }
    const newer: ChannelStatusRow = {
      model_name: 'z-new',
      enabled: true,
      created_time: 200,
      meta_id: 2,
    }
    const sameTimeHigherId: ChannelStatusRow = {
      model_name: 'm-newer-id',
      enabled: true,
      created_time: 200,
      meta_id: 5,
    }
    const { visible } = filterModels(
      [older, newer, active, sameTimeHigherId],
      '',
      'all'
    )
    assert.deepEqual(
      visible.map((row) => row.model_name),
      ['Alpha', 'm-newer-id', 'z-new', 'a-old']
    )
  })
})
