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
import { after, test } from 'node:test'

import { Window } from 'happy-dom'

import type { ApiKey, TokenUsageDays } from '../../types'

const dom = new Window()
if (!('getAnimations' in dom.Element.prototype)) {
  Object.defineProperty(dom.Element.prototype, 'getAnimations', {
    configurable: true,
    value: () => [],
  })
}
const originalDescriptors = Object.getOwnPropertyDescriptors(globalThis)
const domGlobals = {
  ...Object.fromEntries(
    [
      'window',
      'document',
      'navigator',
      'HTMLElement',
      'HTMLInputElement',
      'SVGElement',
      'Node',
      'Element',
      'Event',
      'CustomEvent',
      'MutationObserver',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'getComputedStyle',
      'localStorage',
      'ResizeObserver',
      'KeyboardEvent',
      'NodeFilter',
      'HTMLButtonElement',
    ].map((key) => [key, Reflect.get(dom, key)])
  ),
  scrollTo: () => {},
  IS_REACT_ACT_ENVIRONMENT: true,
}
for (const [key, value] of Object.entries(domGlobals)) {
  Object.defineProperty(globalThis, key, { configurable: true, value })
}
after(() => {
  dom.close()
  for (const key of Object.keys(domGlobals)) {
    if (originalDescriptors[key]) {
      Object.defineProperty(globalThis, key, originalDescriptors[key])
    } else {
      Reflect.deleteProperty(globalThis, key)
    }
  }
})

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider, notifyManager, defaultScheduler } =
  await import('@tanstack/react-query')
const {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} = await import('@tanstack/react-router')
const { createInstance } = await import('i18next')
const { I18nextProvider } = await import('react-i18next')

const { api } = await import('@/lib/api')
const { ApiKeyUsageCell, TokenUsageDaysSwitcher } =
  await import('../api-key-usage-controls')
const { ApiKeyUsageDrawer } = await import('../api-key-usage-drawer')
const { ApiKeysProvider } = await import('../api-keys-provider')

const i18n = createInstance()
await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })

const sampleKey: ApiKey = {
  id: 42,
  name: 'Production Key',
  key: 'abcd**********wxyz',
  status: 1,
  remain_quota: 500_000,
  used_quota: 250_000,
  unlimited_quota: false,
  expired_time: -1,
  created_time: 1_700_000_000,
  accessed_time: 1_700_100_000,
  group: 'default',
  cross_group_retry: false,
  model_limits_enabled: false,
  model_limits: '',
  allow_ips: '',
}

async function flush() {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
  }
}

test('TokenUsageDaysSwitcher updates aria-pressed and emits 7/15/30 day selections', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const selected: TokenUsageDays[] = []

  try {
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <TokenUsageDaysSwitcher
            value={7}
            onChange={(days) => selected.push(days)}
          />
        </I18nextProvider>
      )
    })

    const buttons = [...container.querySelectorAll('button')]
    assert.equal(buttons.length, 3)
    assert.equal(buttons[0].getAttribute('aria-pressed'), 'true')
    assert.equal(buttons[1].getAttribute('aria-pressed'), 'false')
    assert.equal(buttons[2].getAttribute('aria-pressed'), 'false')

    await act(async () => {
      buttons[1].click()
      buttons[2].click()
    })
    assert.deepEqual(selected, [15, 30])
  } finally {
    await act(async () => {
      root.unmount()
    })
    container.remove()
  }
})

test('ApiKeyUsageCell renders usage, empty, and error states and triggers drawer open', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const opened: ApiKey[] = []

  try {
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ApiKeyUsageCell
            apiKey={sampleKey}
            days={15}
            usage={{
              token_id: 42,
              quota: 500_000,
              request_count: 12,
              prompt_tokens: 1_000,
              completion_tokens: 500,
              total_tokens: 1_500,
            }}
            isLoading={false}
            isError={false}
            onOpenUsage={(key) => opened.push(key)}
          />
        </I18nextProvider>
      )
    })

    const btn = container.querySelector('button')
    assert.ok(btn)
    assert.ok(
      !btn.className.includes('hover:bg-muted'),
      `usage cell should not render an inner hover box, got: ${btn.className}`
    )
    assert.ok(
      !btn.className.includes('-mx-'),
      `usage cell should not bleed into adjacent columns, got: ${btn.className}`
    )
    assert.ok(btn.querySelector('svg'), 'expected small bar chart icon')
    assert.equal(container.textContent?.trim(), '$1')
    assert.doesNotMatch(container.textContent ?? '', /reqs|tokens/i)

    await act(async () => {
      btn.click()
    })
    assert.equal(opened.length, 1)
    assert.equal(opened[0].id, 42)

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ApiKeyUsageCell
            apiKey={sampleKey}
            days={7}
            usage={undefined}
            isLoading={false}
            isError={false}
            onOpenUsage={() => {}}
          />
        </I18nextProvider>
      )
    })
    assert.match(container.textContent ?? '', /\$0/)
    assert.doesNotMatch(container.textContent ?? '', /No calls/i)

    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <ApiKeyUsageCell
            apiKey={sampleKey}
            days={7}
            usage={undefined}
            isLoading={false}
            isError
            onOpenUsage={() => {}}
          />
        </I18nextProvider>
      )
    })
    assert.match(container.textContent ?? '', /—/)
  } finally {
    await act(async () => {
      root.unmount()
    })
    container.remove()
  }
})

test('ApiKeyUsageDrawer loads detail, switches periods/metrics, handles empty/error, and navigates to Usage Logs', async () => {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const originalAdapter = api.defaults.adapter
  const requestedUrls: string[] = []
  let failNext = false
  let emptyMode = false

  notifyManager.setScheduler(queueMicrotask)

  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  })

  api.defaults.adapter = async (config) => {
    const url = config.url ?? ''
    requestedUrls.push(url)
    if (failNext) {
      failNext = false
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: { success: false, message: 'temporary failure' },
      }
    }
    const daysMatch = /days=(\d+)/.exec(url)
    const days = Number(daysMatch?.[1] ?? 7)
    const startTs = 1_797_436_800
    const endTs = 1_798_000_000
    return {
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: {
        success: true,
        message: '',
        data: emptyMode
          ? {
              token_id: 42,
              token_name: 'Production Key',
              days,
              start_timestamp: startTs,
              end_timestamp: endTs,
              summary: {
                quota: 0,
                request_count: 0,
                prompt_tokens: 0,
                completion_tokens: 0,
                total_tokens: 0,
              },
              daily: [
                {
                  date: '2026-12-23',
                  quota: 0,
                  request_count: 0,
                  prompt_tokens: 0,
                  completion_tokens: 0,
                  total_tokens: 0,
                },
              ],
              models: [],
            }
          : {
              token_id: 42,
              token_name: 'Production Key',
              days,
              start_timestamp: startTs,
              end_timestamp: endTs,
              summary: {
                quota: days === 30 ? 2_500_000 : 1_000_000,
                request_count: days === 30 ? 40 : 15,
                prompt_tokens: 8_000,
                completion_tokens: 2_000,
                total_tokens: 10_000,
              },
              daily: [
                {
                  date: '2026-12-22',
                  quota: 400_000,
                  request_count: 6,
                  prompt_tokens: 3_000,
                  completion_tokens: 1_000,
                  total_tokens: 4_000,
                },
                {
                  date: '2026-12-23',
                  quota: 600_000,
                  request_count: 9,
                  prompt_tokens: 5_000,
                  completion_tokens: 1_000,
                  total_tokens: 6_000,
                },
              ],
              models: [
                {
                  model_name: 'gpt-4o',
                  quota: 700_000,
                  request_count: 10,
                  prompt_tokens: 6_000,
                  completion_tokens: 1_500,
                  total_tokens: 7_500,
                },
                {
                  model_name: 'claude-sonnet',
                  quota: 300_000,
                  request_count: 5,
                  prompt_tokens: 2_000,
                  completion_tokens: 500,
                  total_tokens: 2_500,
                },
              ],
            },
      },
    }
  }

  let drawerOpen = true
  const rootRoute = createRootRoute()
  const keysRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/keys',
    component: () => (
      <ApiKeysProvider>
        <ApiKeyUsageDrawer
          open={drawerOpen}
          onOpenChange={(next) => {
            drawerOpen = next
          }}
          apiKey={sampleKey}
        />
      </ApiKeysProvider>
    ),
  })
  const logsRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/usage-logs/$section',
    component: () => <div data-testid='usage-logs-page'>Logs</div>,
  })
  const routeTree = rootRoute.addChildren([keysRoute, logsRoute])
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ['/keys'] }),
  })

  try {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <I18nextProvider i18n={i18n}>
            <RouterProvider router={router} />
          </I18nextProvider>
        </QueryClientProvider>
      )
    })
    await flush()

    const bodyText = document.body.textContent ?? ''
    assert.match(bodyText, /Production Key/)
    assert.match(bodyText, /gpt-4o/)
    assert.match(bodyText, /claude-sonnet/)
    assert.ok(requestedUrls.includes('/api/token/42/usage?days=7'))

    // Regression: cards inside the flex-col scroll body must not shrink and clip the chart/X-axis.
    const sections = [...document.body.querySelectorAll('section')]
    assert.equal(sections.length, 2)
    for (const section of sections) {
      assert.ok(
        section.className.includes('shrink-0'),
        `expected drawer section to include shrink-0, got: ${section.className}`
      )
    }
    const kpiStrip = document.body.querySelector(
      '[data-testid="key-usage-kpi-strip"]'
    )
    assert.ok(kpiStrip, 'expected KPI strip to render')
    assert.ok(
      kpiStrip.className.includes('shrink-0'),
      `expected KPI strip to include shrink-0, got: ${kpiStrip.className}`
    )

    // Switch to 30 Days
    const thirtyBtn = [...document.body.querySelectorAll('button')].find(
      (btn) => btn.textContent?.trim() === '30 Days'
    )
    assert.ok(thirtyBtn)
    await act(async () => {
      thirtyBtn.click()
    })
    await flush()
    assert.ok(requestedUrls.includes('/api/token/42/usage?days=30'))

    // Toggle trend metric to Tokens
    const tokensMetricBtn = [...document.body.querySelectorAll('button')].find(
      (btn) => btn.textContent?.trim() === 'Tokens'
    )
    assert.ok(tokensMetricBtn)
    await act(async () => {
      tokensMetricBtn.click()
    })
    assert.equal(tokensMetricBtn.getAttribute('aria-pressed'), 'true')

    // Error state and retry on 15 Days
    failNext = true
    const fifteenBtn = [...document.body.querySelectorAll('button')].find(
      (btn) => btn.textContent?.trim() === '15 Days'
    )
    assert.ok(fifteenBtn)
    await act(async () => {
      fifteenBtn.click()
    })
    await flush()
    assert.ok(document.body.querySelector('[role="alert"]'))

    // Retry succeeds with empty state
    emptyMode = true
    const retryBtn = [...document.body.querySelectorAll('button')].find(
      (btn) => btn.textContent?.trim() === 'Retry'
    )
    assert.ok(retryBtn)
    await act(async () => {
      retryBtn.click()
    })
    await flush()
    assert.match(document.body.textContent ?? '', /No usage data/)
    assert.match(
      document.body.textContent ?? '',
      /No model calls in this period/
    )

    // Clicking "View Usage Logs" navigates with token and ms timestamps
    const viewLogsBtn = [...document.body.querySelectorAll('button')].find(
      (btn) => btn.textContent?.includes('View Usage Logs')
    )
    assert.ok(viewLogsBtn)
    await act(async () => {
      viewLogsBtn.click()
    })
    await flush()

    assert.equal(router.state.location.pathname, '/usage-logs/common')
    const search = router.state.location.search as Record<string, unknown>
    assert.equal(search.token, 'Production Key')
    assert.equal(search.startTime, 1_797_436_800_000)
    assert.equal(search.endTime, 1_798_000_000_000)
    assert.equal(drawerOpen, false)
  } finally {
    notifyManager.setScheduler(defaultScheduler)
    api.defaults.adapter = originalAdapter
    client.clear()
    await act(async () => {
      root.unmount()
    })
    container.remove()
  }
})
