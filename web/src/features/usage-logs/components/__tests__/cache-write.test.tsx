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

import { DynamicPricingBreakdown } from '@/features/pricing/components/dynamic-pricing-breakdown'

import { usageLogSchema } from '../../data/schema'
import { getTieredBillingSummary } from '../../lib/format'
import type { LogOtherData } from '../../types'
import { TokenBreakdown } from '../dialogs/details-dialog'

const i18n = createInstance()
await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })

const expression =
  'len <= 272000 ? tier("base", p * 16 + c * 80 + cr * 0.8 + cc * 20 + cc12h * 40) : tier("long_context (> 272K)", p * 32 + c * 120 + cr * 1.6 + cc * 40 + cc12h * 80)'

function renderTokens(other: LogOtherData): string {
  const log = usageLogSchema.parse({
    id: 1,
    user_id: 1,
    type: 2,
    created_at: 1,
    content: '',
    prompt_tokens: 900,
  })
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <TokenBreakdown other={other} log={log} />
    </I18nextProvider>
  ).replaceAll(/<[^>]+>/g, '')
}

test('a 12h split removes the same writes from the 30m total in the token breakdown', () => {
  const view = renderTokens({
    cache_write_tokens: 160,
    cache_write_tokens_12h: 60,
  })
  assert.match(view, /Cache Write \(30m\)100.*Cache Write \(12h\)60/)
  assert.doesNotMatch(view, /160|\(1h\)|\(5m\)/)
})

test('a full 12h write omits the empty 30m row, while malformed splits retain the reported total', () => {
  const full = renderTokens({
    cache_write_tokens: 60,
    cache_write_tokens_12h: 60,
  })
  assert.match(full, /Cache Write \(12h\)60/)
  assert.doesNotMatch(full, /30m/)
  const invalid = renderTokens({
    cache_write_tokens: 60,
    cache_write_tokens_12h: 100,
  })
  assert.match(invalid, /Cache Write60/)
  assert.doesNotMatch(invalid, /30m|12h|-40/)
})

test('legacy Claude 5m and 1h writes still use only their own split counts', () => {
  const view = renderTokens({
    cache_creation_tokens: 90,
    cache_creation_tokens_5m: 50,
    cache_creation_tokens_1h: 40,
  })
  assert.match(view, /Cache Write \(5m\)50.*Cache Write \(1h\)40/)
  assert.doesNotMatch(view, /30m|12h|Cache Write90/)
})

test('the selected long-context price uses the 30m and 12h prices in the frozen expression', () => {
  const summary = getTieredBillingSummary({
    cache_write_tokens: 200,
    cache_write_tokens_12h: 120,
    billing_mode: 'tiered_expr',
    expr_b64: Buffer.from(expression).toString('base64'),
    matched_tier: 'long_context (> 272K)',
  })
  assert.deepEqual(
    summary?.priceEntries
      .filter((entry) => entry.shortLabel.startsWith('Cache Write'))
      .map((entry) => [entry.shortLabel, entry.price]),
    [
      ['Cache Write (30m)', 40],
      ['Cache Write (12h)', 80],
    ]
  )
})

test('the dynamic price table separates 30m and 12h columns without adding the Claude 1h price', () => {
  const view = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <DynamicPricingBreakdown
        compact
        billingExpr={expression}
        matchedTierLabel='base'
      />
    </I18nextProvider>
  ).replaceAll(/<[^>]+>/g, '')
  assert.match(
    view,
    /Cache Write \(30m\).*20\.0000.*Cache Write \(12h\).*40\.0000/
  )
  assert.doesNotMatch(view, /Cache Write \(1h\)/)
})
