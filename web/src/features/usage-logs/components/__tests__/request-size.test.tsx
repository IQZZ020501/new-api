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

import { usageLogSchema } from '../../data/schema'
import { formatRequestBodySize } from '../../lib/format'
import { TokensCell } from '../columns/common-logs-columns'

const i18n = createInstance()
await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })

function renderTokensCell(overrides: Record<string, unknown>): string {
  const log = usageLogSchema.parse({
    id: 1,
    user_id: 1,
    type: 2,
    created_at: 1,
    content: '',
    ...overrides,
  })
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <TokensCell log={log} />
    </I18nextProvider>
  )
}

test('formatRequestBodySize formats bytes, KB, MB, and GB cleanly', () => {
  assert.equal(formatRequestBodySize(undefined), null)
  assert.equal(formatRequestBodySize(null), null)
  assert.equal(formatRequestBodySize(0), null)
  assert.equal(formatRequestBodySize(-100), null)
  assert.equal(formatRequestBodySize(512), '512 B')
  assert.equal(formatRequestBodySize(1536), '1.5 KB')
  assert.equal(formatRequestBodySize(43_827), '42.8 KB')
  assert.equal(formatRequestBodySize(190_464), '186 KB')
  assert.equal(formatRequestBodySize(1_415_577), '1.35 MB')
  assert.equal(formatRequestBodySize(13_002_342), '12.4 MB')
  assert.equal(formatRequestBodySize(110_100_480), '105 MB')
  assert.equal(formatRequestBodySize(1_610_612_736), '1.50 GB')
})

test('TokensCell shows request size inline alongside cache tokens on the secondary row', () => {
  const html = renderTokensCell({
    prompt_tokens: 78_000,
    completion_tokens: 1_234,
    other: JSON.stringify({
      cache_tokens: 64_000,
      request_body_size: 190_464,
    }),
  })
  const text = html.replaceAll(/<[^>]+>/g, '')
  assert.match(text, /78,000 \/ 1,234/)
  assert.match(text, /Cache↓ 64,000·186 KB/)
  assert.match(html, /title="Request size: 186 KB \(190,464 B\)"/)
})

test('TokensCell shows request size on the secondary row without a separator when cache is absent', () => {
  const text = renderTokensCell({
    prompt_tokens: 12_400,
    completion_tokens: 850,
    other: JSON.stringify({
      request_body_size: 43_520,
    }),
  }).replaceAll(/<[^>]+>/g, '')
  assert.match(text, /12,400 \/ 850/)
  assert.match(text, /42\.5 KB/)
  assert.doesNotMatch(text, /·/)
})

test('TokensCell shows request size for error logs with zero tokens', () => {
  const text = renderTokensCell({
    type: 5,
    prompt_tokens: 0,
    completion_tokens: 0,
    other: JSON.stringify({
      request_body_size: 250_880,
    }),
  }).replaceAll(/<[^>]+>/g, '')
  assert.equal(text, '245 KB')
})

test('TokensCell keeps dash fallback for legacy logs without tokens or size', () => {
  const text = renderTokensCell({
    type: 5,
    prompt_tokens: 0,
    completion_tokens: 0,
    other: '',
  }).replaceAll(/<[^>]+>/g, '')
  assert.equal(text, '-')
})
