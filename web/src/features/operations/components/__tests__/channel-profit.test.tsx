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
import { test, type TestContext } from 'node:test'

import { AxiosError } from 'axios'

import { installOperationsDOM } from './dom'

installOperationsDOM()

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider, notifyManager, defaultScheduler } =
  await import('@tanstack/react-query')
const { createInstance } = await import('i18next')
const { I18nextProvider } = await import('react-i18next')
const { api } = await import('@/lib/api')
const { OperationsProfitPage } = await import('../channel-profit-page')

const i18n = createInstance()
await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })

const initial = {
  revision: 1,
  site_rmb_per_usd: 0.35,
  currency_symbol: '¥',
  internal_groups: ['internal'],
  channel_costs: {
    '1': {
      upstream_multiplier: 0.2,
      upstream_rmb_per_usd: 1,
      billing_basis: 'base_usd',
    },
  },
}

async function renderProfit(
  t: TestContext,
  state: 'ready' | 'failed' | 'conflict'
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const adapter = api.defaults.adapter
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const writes: (typeof initial & {
    channel_only?: boolean
    apply_to_history?: boolean
  })[] = []
  let config = initial
  notifyManager.setScheduler(queueMicrotask)
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
    client.clear()
    api.defaults.adapter = adapter
    notifyManager.setScheduler(defaultScheduler)
  })
  api.defaults.adapter = async (request) => {
    const response = {
      config: request,
      headers: {},
      status: 200,
      statusText: 'OK',
    }
    if (request.url?.endsWith('/channel-profit')) {
      const channels = [
        {
          channel_id: 1,
          requests: 2,
          channel_name: 'Unknown',
          gross_profit_rmb: null,
          gross_margin_pct: null,
        },
        {
          channel_id: 2,
          requests: 2,
          channel_name: 'Loss',
          cost_configured: false,
          cost_rmb: 21,
          revenue_rmb: 20,
          gross_profit_rmb: -1,
          gross_margin_pct: -5,
        },
        {
          channel_id: 3,
          requests: 2,
          channel_name: 'Profit',
          gross_profit_rmb: 2,
          gross_margin_pct: 10,
        },
      ]
      return {
        ...response,
        data: {
          success: true,
          data: {
            channels,
            summary: {
              cost_rmb: null,
              gross_profit_rmb: null,
              gross_margin_pct: null,
            },
          },
        },
      }
    }
    assert.equal(request.url, '/api/operations/cost-config')
    if (state === 'failed') return { ...response, data: { success: false } }
    if (request.method === 'put') {
      writes.push(JSON.parse(request.data))
      config = { ...initial, revision: 2, site_rmb_per_usd: 0.4 }
      if (state === 'conflict') {
        throw new AxiosError('Conflict', undefined, request, undefined, {
          ...response,
          status: 409,
          data: { success: false },
        })
      }
    }
    return { ...response, data: { success: true, data: config } }
  }
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <OperationsProfitPage />
        </I18nextProvider>
      </QueryClientProvider>
    )
  })
  return { writes, container }
}

function button(label: string) {
  const result = [...document.querySelectorAll('button')].find(
    (el) => el.textContent === label
  )
  assert.ok(result, `Missing ${label}`)
  return result
}

const siteButton = 'Site Rate & Internal Groups'
test('an unavailable cost configuration cannot be replaced with empty defaults', async (t) => {
  await renderProfit(t, 'failed')
  assert.equal(button(siteButton).disabled, true)
  assert.equal(button('Set Cost').disabled, true)
})

test('site and channel edits preserve existing rules and use the saved revision', async (t) => {
  const { writes } = await renderProfit(t, 'ready')
  await act(async () => button(siteButton).click())
  await act(async () => button('Save').click())
  assert.equal(writes.length, 1)
  assert.deepEqual(writes[0], { ...initial, apply_to_history: false })
  await act(async () => button('Set Cost').click())
  await act(async () => button('Save').click())
  assert.equal(writes[1]?.channel_only, true)
  assert.equal(writes[1]?.apply_to_history, false)
  assert.equal(writes[1]?.revision, 2)
  assert.equal(writes[1]?.site_rmb_per_usd, 0.4)
  assert.deepEqual(writes[1]?.channel_costs['1'], initial.channel_costs['1'])
})

test('a conflict forces a fresh edit with reloaded settings', async (t) => {
  const { writes } = await renderProfit(t, 'conflict')
  await act(async () => button(siteButton).click())
  await act(async () => button('Save').click())
  assert.equal(writes.length, 1)
  await act(async () => button(siteButton).click())
  assert.equal(
    document.querySelector<HTMLInputElement>('[role=dialog] input')?.value,
    '0.4'
  )
})

test('unknown costs and margins render as unavailable and sort last in both directions', async (t) => {
  const { container } = await renderProfit(t, 'ready')
  assert.match(container.textContent ?? '', /Upstream Cost—/)
  // Clearing a rule today must not hide estimates for past requests.
  assert.match(container.textContent ?? '', /¥21.00/)
  const sort = container.querySelector('select')
  assert.ok(sort)
  for (const key of ['profit_asc', 'profit_desc', 'margin']) {
    await act(async () => {
      sort.value = key
      sort.dispatchEvent(new Event('change', { bubbles: true }))
    })
    assert.match(
      container.querySelector('tbody tr:last-child')?.textContent ?? '',
      /Unknown/
    )
  }
})
