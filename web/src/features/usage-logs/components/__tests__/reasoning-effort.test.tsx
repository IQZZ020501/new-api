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
import { formatReasoningEffort } from '../../lib/format'
import { ModelCell } from '../columns/common-logs-columns'

const i18n = createInstance()
await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })

function renderModelCell(overrides: Record<string, unknown>): string {
  const log = usageLogSchema.parse({
    id: 1,
    user_id: 1,
    type: 2,
    created_at: 1,
    model_name: 'gpt-6.3-astra',
    content: '',
    ...overrides,
  })
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ModelCell log={log} />
    </I18nextProvider>
  )
}

test('formatReasoningEffort normalizes known levels and custom values', () => {
  assert.equal(formatReasoningEffort(undefined), null)
  assert.equal(formatReasoningEffort(''), null)
  assert.equal(formatReasoningEffort('   '), null)
  assert.deepEqual(formatReasoningEffort('max'), { label: 'Max', tone: 'red' })
  assert.deepEqual(formatReasoningEffort('MAX'), { label: 'Max', tone: 'red' })
  assert.deepEqual(formatReasoningEffort('ultra'), {
    label: 'Ultra',
    tone: 'red',
  })
  assert.deepEqual(formatReasoningEffort('xhigh'), {
    label: 'XHigh',
    tone: 'purple',
  })
  assert.deepEqual(formatReasoningEffort('high'), {
    label: 'High',
    tone: 'orange',
  })
  assert.deepEqual(formatReasoningEffort('medium'), {
    label: 'Medium',
    tone: 'amber',
  })
  assert.deepEqual(formatReasoningEffort('low'), {
    label: 'Low',
    tone: 'emerald',
  })
  assert.deepEqual(formatReasoningEffort('minimal'), {
    label: 'Minimal',
    tone: 'sky',
  })
  assert.deepEqual(formatReasoningEffort('persistent'), {
    label: 'Persistent',
    tone: 'indigo',
    isPersistent: true,
  })
  assert.deepEqual(formatReasoningEffort('disabled'), {
    label: 'Persistent',
    tone: 'indigo',
    isPersistent: true,
    raw: 'disabled',
  })
  assert.deepEqual(formatReasoningEffort('none'), {
    label: 'None',
    tone: 'neutral',
  })
  assert.deepEqual(formatReasoningEffort('auto'), {
    label: 'Auto',
    tone: 'neutral',
  })
})

test('ModelCell renders Codex disabled effort as localized persistent badge with raw tooltip', async () => {
  const zhI18n = createInstance()
  await zhI18n.init({
    lng: 'zh',
    resources: {
      zh: {
        translation: {
          'Reasoning Effort': '推理强度',
          Persistent: '持续',
        },
      },
    },
  })
  const log = usageLogSchema.parse({
    id: 2,
    user_id: 1,
    type: 2,
    created_at: 1,
    model_name: 'gpt-6.3-astra',
    content: '',
    other: JSON.stringify({ reasoning_effort: 'disabled' }),
  })
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={zhI18n}>
      <ModelCell log={log} />
    </I18nextProvider>
  )
  const text = html.replaceAll(/<[^>]+>/g, '')
  assert.match(text, /gpt-6\.3-astra持续/)
  assert.match(html, /title="推理强度: 持续 \(disabled\)"/)
  assert.match(html, /text-indigo-600/)
})

test('ModelCell renders reasoning effort pill inline next to the model name', () => {
  const html = renderModelCell({
    other: JSON.stringify({ reasoning_effort: 'max' }),
  })
  const text = html.replaceAll(/<[^>]+>/g, '')
  assert.match(text, /gpt-6\.3-astraMax/)
  assert.match(html, /title="Reasoning Effort: Max"/)
  assert.match(html, /text-red-600/)
})

test('ModelCell omits reasoning effort pill when reasoning_effort is absent', () => {
  const html = renderModelCell({
    other: JSON.stringify({ cache_tokens: 100 }),
  })
  const text = html.replaceAll(/<[^>]+>/g, '')
  assert.match(text, /gpt-6\.3-astra$/)
  assert.doesNotMatch(html, /title="Reasoning Effort:/)
})

test('ModelCell renders both model speed suffix and reasoning effort cleanly', () => {
  const html = renderModelCell({
    other: JSON.stringify({
      reasoning_effort: 'xhigh',
      requested_service_tier: 'priority',
      forwarded_service_tier: 'priority',
      upstream_service_tier: 'priority',
      billed_service_tier: 'priority',
    }),
  })
  const text = html.replaceAll(/<[^>]+>/g, '')
  assert.match(text, /gpt-6\.3-astra-fastXHigh/)
  assert.match(html, /title="Reasoning Effort: XHigh"/)
  assert.match(html, /text-purple-600/)
})
