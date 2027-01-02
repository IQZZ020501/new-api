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
import { after, beforeEach, test } from 'node:test'

import { Window } from 'happy-dom'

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
const { QueryClient, QueryClientProvider } = await import(
  '@tanstack/react-query'
)
const { createInstance } = await import('i18next')
const { I18nextProvider } = await import('react-i18next')

const { useAuthStore } = await import('@/stores/auth-store')
const { useNotificationStore } = await import('@/stores/notification-store')
const { AnnouncementPopup } = await import('../announcement-popup')

const i18n = createInstance()
await i18n.init({
  lng: 'zh',
  fallbackLng: 'en',
  resources: {
    zh: {
      translation: {
        'System Notice': '系统公告',
        'Published:': '已发布：',
        Confirm: '确认',
      },
    },
  },
})

function resetStores() {
  localStorage.clear()
  useNotificationStore.setState({
    lastReadNotice: '',
    readAnnouncementKeys: [],
    dismissedAnnouncementPopupKeys: [],
    closedUntilDate: null,
  })
  useAuthStore.setState((state) => ({
    ...state,
    auth: {
      ...state.auth,
      user: null,
      accessToken: '',
    },
  }))
}

function setLoggedInUser(id: number, username: string) {
  useAuthStore.setState((state) => ({
    ...state,
    auth: {
      ...state.auth,
      user: {
        id,
        username,
        display_name: username,
        role: 1,
        status: 1,
        quota: 0,
        used_quota: 0,
        request_count: 0,
        group: 'default',
        aff_code: '',
        inviter_id: 0,
      },
      accessToken: `token-${id}`,
    },
  }))
}

function renderPopup(statusData: Record<string, unknown>) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: Infinity,
      },
    },
  })
  queryClient.setQueryData(['status'], statusData)

  const mount = async () => {
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <QueryClientProvider client={queryClient}>
            <AnnouncementPopup />
          </QueryClientProvider>
        </I18nextProvider>
      )
    })
  }

  const unmount = async () => {
    await act(async () => {
      root.unmount()
    })
    container.remove()
    queryClient.clear()
  }

  return { mount, unmount, queryClient }
}

beforeEach(() => {
  resetStores()
})

test('AnnouncementPopup opens once per user, marks read on confirm, and reopens for other users or updated content', async () => {
  const baseStatus = {
    announcements_enabled: true,
    announcements: [
      {
        id: 2,
        type: 'default',
        content: '新增直连地址 https://api.muke.chat/v1',
        extra: '价格见模型广场',
        publishDate: '2026-12-28T08:08:23.000Z',
      },
    ],
  }

  setLoggedInUser(101, 'alice')
  const firstMount = renderPopup(baseStatus)
  await firstMount.mount()

  assert.match(document.body.textContent ?? '', /系统公告/)
  assert.match(document.body.textContent ?? '', /https:\/\/api\.muke\.chat\/v1/)
  assert.match(document.body.textContent ?? '', /价格见模型广场/)

  const confirmButton = [...document.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === '确认'
  )
  assert.ok(confirmButton, 'expected Confirm button in announcement dialog')

  await act(async () => {
    confirmButton.click()
  })

  assert.ok(
    useNotificationStore.getState().readAnnouncementKeys.includes('id:2'),
    'confirming popup should mark announcement read for the notification bell'
  )
  await firstMount.unmount()

  // Remounting for the same user should not reopen the same announcement
  const secondMount = renderPopup(baseStatus)
  await secondMount.mount()
  assert.doesNotMatch(
    document.body.textContent ?? '',
    /https:\/\/api\.muke\.chat\/v1/
  )
  await secondMount.unmount()

  // Another logged-in user on the same browser should still see it once
  setLoggedInUser(202, 'bob')
  const otherUserMount = renderPopup(baseStatus)
  await otherUserMount.mount()
  assert.match(
    document.body.textContent ?? '',
    /https:\/\/api\.muke\.chat\/v1/
  )
  await otherUserMount.unmount()

  // Updating announcement content should show again for alice
  setLoggedInUser(101, 'alice')
  const updatedMount = renderPopup({
    announcements_enabled: true,
    announcements: [
      {
        id: 2,
        type: 'default',
        content: '新增直连地址 https://api.muke.chat/v1（已更新）',
        extra: '价格见模型广场',
        publishDate: '2026-12-28T09:00:00.000Z',
      },
    ],
  })
  await updatedMount.mount()
  assert.match(document.body.textContent ?? '', /已更新/)
  await updatedMount.unmount()
})

test('AnnouncementPopup stays hidden when announcements are disabled or empty', async () => {
  setLoggedInUser(101, 'alice')

  const disabledMount = renderPopup({
    announcements_enabled: false,
    announcements: [{ id: 2, content: '隐藏公告' }],
  })
  await disabledMount.mount()
  assert.doesNotMatch(document.body.textContent ?? '', /隐藏公告/)
  await disabledMount.unmount()

  const emptyMount = renderPopup({
    announcements_enabled: true,
    announcements: [],
  })
  await emptyMount.mount()
  assert.doesNotMatch(document.body.textContent ?? '', /系统公告/)
  await emptyMount.unmount()
})

test('AnnouncementPopup promotes leading bracketed title to dialog heading without duplicating it in body', async () => {
  setLoggedInUser(303, 'carol')

  const mount = renderPopup({
    announcements_enabled: true,
    announcements: [
      {
        id: 9,
        type: 'default',
        content: '【线路提速 & 新功能】\n1. 新增直连地址 `https://api.muke.chat/v1`',
        extra: '价格见模型广场',
        publishDate: '2026-12-28T08:08:23.000Z',
      },
    ],
  })
  await mount.mount()

  const heading = document.querySelector('[data-slot="dialog-title"]')
  assert.equal(heading?.textContent?.trim(), '线路提速 & 新功能')
  assert.doesNotMatch(document.body.textContent ?? '', /【线路提速 & 新功能】/)
  assert.match(document.body.textContent ?? '', /新增直连地址/)
  assert.match(document.body.textContent ?? '', /系统公告/)

  await mount.unmount()
})
