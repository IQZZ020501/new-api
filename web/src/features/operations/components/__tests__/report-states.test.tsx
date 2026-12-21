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

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'

import { OperationsAnomaliesPage } from '../anomalies-page'
import { OperationsSpeedAnalysisPage } from '../speed-analysis-page'

const i18n = createInstance()
await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })

async function renderReport(page: React.ReactNode, data?: unknown) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, enabled: false, queryKeyHashFn: () => 'report' },
    },
  })
  try {
    await client.prefetchQuery({
      queryKey: ['report'],
      queryFn: () =>
        data === undefined
          ? Promise.reject(new Error('offline'))
          : Promise.resolve(data),
    })
    return renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>{page}</I18nextProvider>
      </QueryClientProvider>
    )
  } finally {
    client.clear()
  }
}

test('speed report distinguishes an unconfirmed sample from a downgrade', async () => {
  const report = await renderReport(<OperationsSpeedAnalysisPage />, {
    summary: {
      fast_requested: 3,
      fast_confirmed: 1,
      downgraded_count: 0,
      unconfirmed_count: 2,
    },
    by_channel: [
      {
        channel_id: 1,
        tier: 'priority',
        verdict: 'unconfirmed',
        requested: 2,
        forwarded: 2,
        confirmed: 0,
        effective_rate_pct: 0,
      },
    ],
  })
  assert.match(report, /Unconfirmed/)
  assert.doesNotMatch(report, /Ineffective/)
})

test('a failed speed request renders an error instead of an empty report', async () => {
  const report = await renderReport(<OperationsSpeedAnalysisPage />)
  assert.match(report, /Failed to load speed analysis report/)
  assert.doesNotMatch(report, /No Fast or Ultrafast requests/)
})

test('a failed anomaly request never claims that no anomalies were found', async () => {
  const report = await renderReport(<OperationsAnomaliesPage />)
  assert.match(report, /Failed to load anomaly audit report/)
  assert.doesNotMatch(report, /No anomalous records found/)
})
