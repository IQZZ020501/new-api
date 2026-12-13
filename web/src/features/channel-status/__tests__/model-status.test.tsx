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
  test('uses the latest channel tests for current health and keeps request history', () => {
    const tested = {
      ...active,
      last_test: { tested_at: 1800000000, success_rate: 100 },
    }
    const failed = {
      ...idle,
      last_test: { tested_at: 1800000000, success_rate: 0 },
    }
    assert.equal(modelHealth(tested), 'healthy')
    assert.equal(modelHealth(failed), 'critical')
    assert.equal(modelHealth({ ...failed, enabled: false }), 'critical')
    assert.equal(modelHealth({ ...tested, enabled: false }), 'disabled')
    for (const rate of [12.5, 50, 99]) {
      assert.equal(
        modelHealth({
          ...tested,
          last_test: { ...tested.last_test, success_rate: rate },
        }),
        'degraded'
      )
    }
    const filtered = filterModels([tested, failed], '', 'healthy')
    assert.deepEqual(filtered.visible, [tested])
    assert.equal(filtered.counts.healthy, 1)
    assert.equal(filtered.counts.critical, 1)
    const html = renderModels([tested])
    assert.match(html, /Current status<\/span><span[^>]*>Healthy/)
    assert.match(html, /Latest channel test/)
    assert.match(html, /· 0\.00%/)
    assert.match(html, /98\.00%/)
  })
  test('grades the current hour and distinguishes a complete failure from no samples', () => {
    assert.equal(modelHealth(active), 'critical')
    assert.equal(modelHealth(idle), 'idle')
    assert.equal(modelHealth(disabled), 'disabled')
    const metrics = active.metrics
    assert.ok(metrics)
    for (const [latest, expected] of [
      [null, 'idle'],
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
  test('shows hourly failures separately from aggregate performance', () => {
    const html = renderModels([active])
    assert.match(html, /98.00%/)
    assert.match(html, /· 0.00%/)
    assert.match(html, /360ms/)
    assert.match(html, /61.0 t\/s/)
    assert.match(html, /rounded-\[2px\][^"]*bg-red-500/)
    assert.equal(
      (html.match(/rounded-\[2px\][^"]*bg-emerald-500/g) ?? []).length,
      1
    )
    assert.equal(
      (html.match(/rounded-\[2px\][^"]*bg-muted-foreground\/15/g) ?? []).length,
      22
    )
  })
  test('falls back to hourly channel test results for empty hours and test-only summaries', () => {
    const testOnlyPass: ChannelStatusRow = {
      model_name: 'Tested Pass',
      enabled: true,
      last_test: { tested_at: 1800000000, success_rate: 100 },
      test_metrics: {
        hourly_success_rates: [...Array<null>(22).fill(null), 100, 100],
        success_rate: 100,
        avg_latency_ms: 1800,
      },
    }
    const passHtml = renderModels([testOnlyPass])
    assert.match(passHtml, /Current status<\/span><span[^>]*>Healthy/)
    assert.equal(
      (passHtml.match(/rounded-\[2px\][^"]*bg-emerald-500/g) ?? []).length,
      2
    )
    assert.equal(
      (passHtml.match(/rounded-\[2px\][^"]*bg-muted-foreground\/15/g) ?? [])
        .length,
      22
    )
    assert.match(passHtml, /100\.00% \(Channel test\)/)
    assert.match(passHtml, /100\.00%/)
    assert.match(passHtml, /1\.80s/)

    const testOnlyFail: ChannelStatusRow = {
      model_name: 'Tested Fail',
      enabled: true,
      last_test: { tested_at: 1800000000, success_rate: 0 },
      test_metrics: {
        hourly_success_rates: [...Array<null>(23).fill(null), 0],
        success_rate: 0,
        avg_latency_ms: 0,
      },
    }
    const failHtml = renderModels([testOnlyFail])
    assert.match(failHtml, /Current status<\/span><span[^>]*>Unhealthy/)
    assert.equal(
      (failHtml.match(/rounded-\[2px\][^"]*bg-red-500/g) ?? []).length,
      1
    )
    assert.doesNotMatch(failHtml, /rounded-\[2px\][^"]*bg-emerald-500/)
    assert.match(failHtml, /0\.00% \(Channel test\)/)

    // Actual requests take priority over channel tests in the same hour and in summary metrics.
    const mixed: ChannelStatusRow = {
      ...active,
      last_test: { tested_at: 1800000000, success_rate: 100 },
      test_metrics: {
        hourly_success_rates: [...Array<null>(21).fill(null), 100, 0, 100],
        success_rate: 66.67,
        avg_latency_ms: 2000,
      },
    }
    const mixedHtml = renderModels([mixed])
    // Slot 21: test 100% (green), Slot 22: real request 100% overrides test 0% (green), Slot 23: real request 0% overrides test 100% (red)
    assert.equal(
      (mixedHtml.match(/rounded-\[2px\][^"]*bg-emerald-500/g) ?? []).length,
      2
    )
    assert.equal(
      (mixedHtml.match(/rounded-\[2px\][^"]*bg-red-500/g) ?? []).length,
      1
    )
    assert.match(mixedHtml, /98\.00%/)
    assert.match(mixedHtml, /360ms/)
    assert.match(mixedHtml, /61\.0 t\/s/)
    assert.doesNotMatch(mixedHtml, /66\.67%/)
  })
  test('omits personal cache rates and their notes even when the API returns them', () => {
    const html = renderModels([
      active,
      { ...idle, my_cache_rate: 0, my_cache_no_requests: true },
    ])
    assert.doesNotMatch(html, /cache rate|97\.86%|No requests yet/i)
    assert.match(html, /98\.00%/)
  })
  test('shows enabled models without traffic and a distinct state for an empty catalog', () => {
    const html = renderModels([idle])
    assert.match(html, /Beta/)
    assert.match(html, /No samples/)
    assert.doesNotMatch(html, /\b0\.00%|NaN/)
    assert.match(renderModels([]), /No models available/)
  })
  test('surfaces unhealthy models first and displays overall health summary', () => {
    const healthy: ChannelStatusRow = {
      model_name: 'Alpha Healthy',
      enabled: true,
      last_test: { tested_at: 1800000000, success_rate: 100 },
    }
    const critical: ChannelStatusRow = {
      model_name: 'Zeta Broken',
      enabled: true,
      last_test: { tested_at: 1800000000, success_rate: 0 },
    }
    const { visible } = filterModels([healthy, idle, critical], '', 'all')
    assert.deepEqual(
      visible.map((row) => row.model_name),
      ['Zeta Broken', 'Alpha Healthy', 'Beta']
    )
    const disruptionHtml = renderModels([healthy, critical])
    assert.match(disruptionHtml, /1 models currently unhealthy/)
    assert.match(disruptionHtml, /24 hours ago/)
    assert.match(disruptionHtml, /Now/)

    const healthyHtml = renderModels([healthy])
    assert.match(healthyHtml, /All active models operational/)
  })
})
