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

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'

import { ModelCard } from '../components/model-card'
import { ModelDetailsContent } from '../components/model-details'
import { getDynamicPricingSummary } from '../lib/dynamic-price'
import type { PricingModel } from '../types'

const i18n = createInstance()
await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })

const sol: PricingModel = {
  id: 1,
  model_name: 'gpt-6.1-sol',
  quota_type: 0,
  model_ratio: 1,
  completion_ratio: 5,
  enable_groups: ['OpenAI', 'private'],
  group_ratio: { OpenAI: 1.3, private: 1 },
  billing_mode: 'tiered_expr',
  billing_expr: 'tier("base", p * 2 + c * 10 + cr * 0.1)',
  group_billing_expr: {
    OpenAI:
      'len <= 272000 ? tier("base", p * 2 + c * 10 + cr * 0.2) : tier("long", p * 4 + c * 20 + cr * 0.4)',
  },
}

describe('group-specific tier prices', () => {
  test('the selected group controls both the unit prices and the multiplier', () => {
    const summary = getDynamicPricingSummary(sol, {
      tokenUnit: 'M',
      selectedGroup: 'OpenAI',
    })
    assert.deepEqual(
      summary?.entries.map((entry) => entry.formatted),
      ['$2.6', '$13', '$0.26']
    )
    assert.equal(summary?.tiers[1].outputPrice, 20)
    assert.equal(summary?.tiers[1].cacheReadPrice, 0.4)
  })

  test('a group without an override uses the unchanged default expression', () => {
    const summary = getDynamicPricingSummary(sol, {
      tokenUnit: 'M',
      selectedGroup: 'private',
    })
    assert.equal(summary?.rawExpression, sol.billing_expr)
    assert.equal(summary?.tierCount, 1)
    assert.equal(summary?.tier?.cacheReadPrice, 0.1)
  })

  test('without a selection the lowest enabled ratio and its own price are paired', () => {
    const summary = getDynamicPricingSummary(
      { ...sol, group_ratio: { OpenAI: 0.5, private: 1, hidden: 0 } },
      { tokenUnit: 'M', selectedGroup: 'all' }
    )
    assert.equal(summary?.tierCount, 2)
    assert.equal(summary?.primaryEntries[0].formatted, '$1')
  })

  test('the card label and price reflect the selected group rather than the first group', () => {
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <ModelCard
          model={{ ...sol, enable_groups: ['private', 'OpenAI'] }}
          selectedGroup='OpenAI'
          tokenUnit='M'
          onClick={() => {}}
        />
      </I18nextProvider>
    )
    assert.match(html, />OpenAI</)
    assert.match(html, />\$2\.6</)
  })

  test('details show the selected base prices and the separate tier table for each group', () => {
    const html = renderToStaticMarkup(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={new QueryClient()}>
          <ModelDetailsContent
            model={sol}
            selectedGroup='OpenAI'
            groupRatio={sol.group_ratio ?? {}}
            usableGroup={{
              OpenAI: { ratio: 1.3, desc: 'OpenAI' },
              private: { ratio: 1, desc: 'private' },
            }}
            autoGroups={[]}
            endpointMap={{}}
            tokenUnit='M'
            priceRate={1}
            usdExchangeRate={1}
          />
        </QueryClientProvider>
      </I18nextProvider>
    )
    const text = html.replaceAll(/<[^>]+>/g, ' ').replaceAll(/\s+/g, ' ')
    assert.match(text, /Base Price .*?Cache Read \$0\.2 \/ 1M/)
    assert.match(
      text,
      /OpenAI 1\.3x .*?base \$2\.6 \$13 \$0\.26 long \$5\.2 \$26 \$0\.52/
    )
    assert.match(text, /private 1x .*?base \$2 \$10 \$0\.1 Prices shown/)
  })
})
