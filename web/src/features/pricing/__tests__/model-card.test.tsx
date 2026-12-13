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

import { ModelCard } from '../components/model-card'
import type { PricingModel } from '../types'

const i18n = createInstance()
await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })

const tokenModel: PricingModel = {
  id: 1,
  model_name: 'gpt-5.4-pro',
  quota_type: 0,
  model_ratio: 15,
  completion_ratio: 6,
  cache_ratio: 0.25,
  model_price: 0,
  vendor_name: 'OpenAI',
  description: 'OpenAI GPT-5.4 Pro demo model',
  enable_groups: ['Plus', 'default'],
  supported_endpoint_types: ['openai', 'openai-response'],
  tags: 'reasoning,text,vision',
}

const requestModel: PricingModel = {
  id: 2,
  model_name: 'dall-e-3',
  quota_type: 1,
  model_ratio: 0,
  completion_ratio: 1,
  model_price: 0.04,
  vendor_name: 'OpenAI',
  enable_groups: ['default'],
  supported_endpoint_types: ['image-generation'],
  tags: 'image',
}

function renderCard(model: PricingModel, tokenUnit: 'M' | 'K' = 'M') {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ModelCard model={model} tokenUnit={tokenUnit} onClick={() => {}} />
    </I18nextProvider>
  )
}

describe('ModelCard', () => {
  test('renders full model name, token pricing tray, and separated metadata without perf data', () => {
    const html = renderCard(tokenModel)
    assert.match(html, /gpt-5\.4-pro/)
    assert.match(html, /OpenAI GPT-5\.4 Pro demo model/)
    assert.match(html, /Input/)
    assert.match(html, /Output/)
    assert.match(html, /Cached/)
    assert.match(html, /\/1M/)
    assert.match(html, /Plus/)
    assert.match(html, /Token-based/)
    assert.match(html, /openai-response/)
    assert.match(html, /\+2/)
    assert.doesNotMatch(html, /grid-cols-\[minmax\(0,1fr\)_auto\]/)
  })

  test('renders per-request pricing and fallback description cleanly', () => {
    const html = renderCard(requestModel)
    assert.match(html, /dall-e-3/)
    assert.match(html, /Per request/)
    assert.match(html, /No description available\./)
    assert.match(html, /image-generation/)
  })
})
