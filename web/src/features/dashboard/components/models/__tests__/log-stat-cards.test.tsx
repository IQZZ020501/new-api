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

import { Window } from 'happy-dom'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'

import { cacheRateRefreshInterval } from '@/lib/time'

import type { DashboardFilters } from '../../../types'

test('refreshes at server midnight when the next minute would cross the daily reset', () => {
  const reset = Date.parse('2026-12-13T00:00:00+08:00')
  assert.equal(cacheRateRefreshInterval(reset / 1000, reset - 90_000), 60_000)
  assert.equal(cacheRateRefreshInterval(reset / 1000, reset - 2_500), 2_500)
  assert.equal(cacheRateRefreshInterval(reset / 1000, reset), 60_000)
})

test('model analytics refreshes today’s personal cache rate independently of chart dates and user selection', async () => {
  const dom = new Window()
  const globals = {
    window: dom,
    document: dom.document,
    localStorage: dom.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  }
  const original = Object.getOwnPropertyDescriptors(globalThis)
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { configurable: true, value })
  }
  try {
    const { act } = await import('react')
    const { createRoot } = await import('react-dom/client')
    const {
      QueryClient,
      QueryClientProvider,
      notifyManager,
      defaultScheduler,
    } = await import('@tanstack/react-query')
    const client = new QueryClient()
    const { api } = await import('@/lib/api')
    const { useAuthStore } = await import('@/stores/auth-store')
    const { LogStatCards } = await import('../log-stat-cards')
    const i18n = createInstance()
    await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })
    const container = document.createElement('div')
    const root = createRoot(container)
    const auth = useAuthStore.getState().auth
    const adapter = api.defaults.adapter

    async function render(filters: DashboardFilters) {
      await act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <I18nextProvider i18n={i18n}>
              <LogStatCards filters={filters} />
            </I18nextProvider>
          </QueryClientProvider>
        )
      })
      return container.textContent ?? ''
    }

    try {
      notifyManager.setScheduler(queueMicrotask)
      auth.setUser({ id: 1, role: 10, username: 'alice' })
      let personal: { cache_rate?: number; no_requests: boolean } = {
        cache_rate: 0,
        no_requests: true,
      }
      api.defaults.adapter = async (config) => {
        const daily =
          config.params?.username === 'bob'
            ? { cache_rate: 0, no_requests: false }
            : personal
        return {
          config,
          status: 200,
          statusText: 'OK',
          headers: {},
          data:
            config.url === '/api/data/cache-rate'
              ? { success: true, data: daily }
              : { success: true, data: [], cache_rate: 99 },
        }
      }
      const range = {
        start_timestamp: new Date(1000000),
        end_timestamp: new Date(2000000),
        time_granularity: 'hour' as const,
      }
      assert.match(
        await render(range),
        /Average TPM.*Today's cache rate0%\s*No requests yet/
      )
      personal = { cache_rate: 82.5, no_requests: false }
      await act(async () => {
        await client.refetchQueries()
      })
      assert.match(container.textContent ?? '', /Today's cache rate82\.50%/)
      assert.doesNotMatch(container.textContent ?? '', /No requests yet/)
      const historical = await render({
        ...range,
        start_timestamp: new Date(1500000),
      })
      assert.match(historical, /Today's cache rate82\.50%/)
      personal = { no_requests: false }
      await act(async () => {
        await client.refetchQueries()
      })
      assert.match(container.textContent ?? '', /Today's cache rate—/)
      assert.doesNotMatch(container.textContent ?? '', /No requests yet/)
      assert.match(
        await render({ ...range, username: 'bob' }),
        /Today's cache rate0\.00%bob/
      )
      assert.doesNotMatch(
        container.textContent ?? '',
        /82\.50%|No requests yet/
      )
    } finally {
      await act(async () => root.unmount())
      client.clear()
      notifyManager.setScheduler(defaultScheduler)
      api.defaults.adapter = adapter
      useAuthStore.setState({ auth })
    }
  } finally {
    dom.close()
    for (const key of Object.keys(globals)) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key])
      else Reflect.deleteProperty(globalThis, key)
    }
  }
})
