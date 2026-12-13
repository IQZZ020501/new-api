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
import { after, test, type TestContext } from 'node:test'

import { Window } from 'happy-dom'
import type { ComponentProps } from 'react'

const domWindow = new Window()
const domGlobals = [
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
] as const

for (const key of domGlobals) {
  Object.defineProperty(globalThis, key, {
    configurable: true,
    value: domWindow[key],
  })
}

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } =
  await import('@tanstack/react-query')
const { createInstance } = await import('i18next')
const { I18nextProvider, initReactI18next } = await import('react-i18next')
const { api } = await import('@/lib/api')
const { RoutingReliabilitySection } =
  await import('../routing-reliability-section')

const i18n = createInstance()
await i18n.use(initReactI18next).init({
  lng: 'en',
  resources: { en: { translation: {} } },
})
const reactTestGlobals = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean
}
const originalActEnvironment = reactTestGlobals.IS_REACT_ACT_ENVIRONMENT
reactTestGlobals.IS_REACT_ACT_ENVIRONMENT = true
after(() => {
  reactTestGlobals.IS_REACT_ACT_ENVIRONMENT = originalActEnvironment
  domWindow.close()
})

async function renderRoutingSettings(t: TestContext, allModels: boolean) {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false } },
  })
  const originalAdapter = api.defaults.adapter
  const updates: { key: string; value: unknown }[] = []
  api.defaults.adapter = async (config) => {
    updates.push(JSON.parse(config.data as string))
    return {
      config,
      status: 200,
      statusText: 'OK',
      headers: {},
      data: { success: true },
    }
  }
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
    queryClient.clear()
    api.defaults.adapter = originalAdapter
  })
  const defaults: ComponentProps<
    typeof RoutingReliabilitySection
  >['defaultValues'] = {
    RetryTimes: 0,
    ChannelDisableThreshold: '',
    AutomaticDisableChannelEnabled: false,
    AutomaticEnableChannelEnabled: false,
    AutomaticDisableKeywords: '',
    AutomaticDisableStatusCodes: '401',
    AutomaticRetryStatusCodes: '500',
    'monitor_setting.auto_test_channel_enabled': allModels,
    'monitor_setting.auto_test_channel_minutes': allModels ? 60 : 10,
    'monitor_setting.auto_test_all_models': allModels,
    'monitor_setting.channel_test_mode': 'scheduled_all',
  }
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <I18nextProvider i18n={i18n}>
          <RoutingReliabilitySection defaultValues={defaults} />
        </I18nextProvider>
      </QueryClientProvider>
    )
  })
  return { container, updates }
}

function labeledControl(container: HTMLElement, labelText: string) {
  const label = [...container.querySelectorAll('label')].find(
    (candidate) => candidate.textContent === labelText
  )
  assert.ok(label)
  const switchControl = [
    ...container.querySelectorAll<HTMLElement>('[role="switch"]'),
  ].find((candidate) => candidate.getAttribute('aria-labelledby') === label.id)
  if (switchControl) return switchControl
  const control = container.querySelector<HTMLElement>(
    `[id="${label.htmlFor}"]`
  )
  assert.ok(control)
  return control
}

test('saves hourly scheduling with all channel models selected', async (t) => {
  const { container, updates } = await renderRoutingSettings(t, false)
  const scheduled = labeledControl(container, 'Scheduled channel tests')
  const allModels = labeledControl(container, 'Test all models in each channel')
  const interval = labeledControl(container, 'Test interval (minutes)')
  assert.equal(allModels.getAttribute('aria-checked'), 'false')

  await act(async () => {
    scheduled.click()
    allModels.click()
    const setter = Object.getOwnPropertyDescriptor(
      domWindow.HTMLInputElement.prototype,
      'value'
    )?.set
    assert.ok(setter)
    setter.call(interval, '60')
    interval.dispatchEvent(
      new domWindow.Event('input', { bubbles: true }) as unknown as Event
    )
  })
  assert.equal(allModels.getAttribute('aria-checked'), 'true')
  const form = container.querySelector('form')
  assert.ok(form)
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })

  assert.deepEqual(updates, [
    { key: 'monitor_setting.auto_test_channel_enabled', value: true },
    { key: 'monitor_setting.auto_test_channel_minutes', value: 60 },
    { key: 'monitor_setting.auto_test_all_models', value: true },
  ])
})

test('loads the saved model scope and can restore single-model tests', async (t) => {
  const { container, updates } = await renderRoutingSettings(t, true)
  const allModels = labeledControl(container, 'Test all models in each channel')
  assert.equal(allModels.getAttribute('aria-checked'), 'true')
  assert.equal(
    (labeledControl(container, 'Test interval (minutes)') as HTMLInputElement)
      .value,
    '60'
  )

  await act(async () => allModels.click())
  const form = container.querySelector('form')
  assert.ok(form)
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })

  assert.deepEqual(updates, [
    { key: 'monitor_setting.auto_test_all_models', value: false },
  ])
})
