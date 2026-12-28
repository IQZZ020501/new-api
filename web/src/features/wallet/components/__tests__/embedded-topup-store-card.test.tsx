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

const dom = new Window()
const originalDescriptors = Object.getOwnPropertyDescriptors(globalThis)
const domGlobals = {
  ...Object.fromEntries(
    [
      'window',
      'document',
      'navigator',
      'HTMLElement',
      'HTMLIFrameElement',
      'SVGElement',
      'Node',
      'Element',
      'Event',
      'CustomEvent',
      'MutationObserver',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'getComputedStyle',
      'NodeFilter',
    ].map((key) => [key, Reflect.get(dom, key)])
  ),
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
const { createInstance } = await import('i18next')
const { I18nextProvider } = await import('react-i18next')

const { EmbeddedTopupStoreCard } = await import('../embedded-topup-store-card')

const i18n = createInstance()
await i18n.init({
  lng: 'zh',
  fallbackLng: 'en',
  resources: {
    zh: {
      translation: {
        'Get one here': '购买兑换码',
        Refresh: '刷新',
        'Open in new tab': '在新标签页中打开',
      },
    },
  },
})

test('EmbeddedTopupStoreCard rejects unsafe or invalid URLs', async () => {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)

  for (const invalidUrl of [
    'javascript:alert(1)',
    'data:text/html,<h1>x</h1>',
    '   ',
    'not-a-url',
  ]) {
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <EmbeddedTopupStoreCard topupLink={invalidUrl} enabled />
        </I18nextProvider>
      )
    })
    assert.equal(container.querySelector('iframe'), null)
  }

  await act(async () => {
    root.unmount()
  })
  container.remove()
})

test('EmbeddedTopupStoreCard renders iframe and fallback link when enabled with valid topupLink', async () => {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)

  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <EmbeddedTopupStoreCard
          topupLink='https://wzyp.cn/shop/GN743MVS'
          enabled
        />
      </I18nextProvider>
    )
  })

  const iframe = container.querySelector('iframe')
  assert.ok(iframe, 'expected embedded store iframe')
  assert.equal(iframe.getAttribute('src'), 'https://wzyp.cn/shop/GN743MVS')
  assert.equal(iframe.getAttribute('referrerpolicy'), 'no-referrer')
  assert.match(
    iframe.getAttribute('sandbox') ?? '',
    /allow-popups-to-escape-sandbox/
  )

  const openLink = container.querySelector('a[target="_blank"]')
  assert.ok(openLink, 'expected open-in-new-tab fallback link')
  assert.equal(openLink.getAttribute('href'), 'https://wzyp.cn/shop/GN743MVS')
  assert.match(container.textContent ?? '', /wzyp\.cn/)

  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <EmbeddedTopupStoreCard
          topupLink='https://wzyp.cn/shop/GN743MVS'
          enabled={false}
        />
      </I18nextProvider>
    )
  })
  assert.equal(container.querySelector('iframe'), null)

  await act(async () => {
    root.unmount()
  })
  container.remove()
})
