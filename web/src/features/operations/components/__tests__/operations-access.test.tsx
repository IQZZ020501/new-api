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

import { installOperationsDOM } from './dom'

installOperationsDOM()

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider } =
  await import('@tanstack/react-query')
const { createInstance } = await import('i18next')
const { I18nextProvider } = await import('react-i18next')
const { SearchProvider } = await import('@/context/search-provider')
const { useSidebarView } = await import('@/hooks/use-sidebar-view')
const { Route: operationsIndex } =
  await import('@/routes/_authenticated/operations/index')
const { ROLE } = await import('@/lib/roles')
const { useAuthStore } = await import('@/stores/auth-store')
const {
  createRouter,
  createRootRoute,
  RouterProvider,
  createMemoryHistory,
  isRedirect,
} = await import('@tanstack/react-router')

const pages = [
  [
    'Business Overview',
    (await import('@/routes/_authenticated/operations/overview')).Route,
  ],
  [
    'Channel Profit',
    (await import('@/routes/_authenticated/operations/profit')).Route,
  ],
  [
    'Anomaly Audit',
    (await import('@/routes/_authenticated/operations/anomalies')).Route,
  ],
  [
    'Speed Analysis',
    (await import('@/routes/_authenticated/operations/speed')).Route,
  ],
] as const
const i18n = createInstance()
await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })

function SidebarLinks() {
  const { navGroups } = useSidebarView()
  const operations = navGroups.find((group) => group.id === 'operations')
  return (
    <nav
      data-operations={operations?.items.map((item) => item.title).join('|')}
    />
  )
}

test('sidebar, command palette and operations routes grant the same access by role', async (t: TestContext) => {
  const client = new QueryClient()
  client.setQueryData(['status'], {})
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const auth = useAuthStore.getState().auth
  const routeTree = createRootRoute({
    component: () => (
      <SearchProvider>
        <SidebarLinks />
      </SearchProvider>
    ),
  })
  const router = createRouter({
    routeTree,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  })
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
    auth.setUser(auth.user)
    client.clear()
  })
  auth.setUser({ id: 1, username: 'review', role: ROLE.USER })
  await router.load()
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <RouterProvider router={router} />
        </I18nextProvider>
      </QueryClientProvider>
    )
  )
  await act(async () => {
    document.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })
    )
  })
  assert.match(document.body.textContent ?? '', /Usage Logs/)
  for (const [role, target] of [
    [ROLE.USER, '/403'],
    [ROLE.ADMIN, '/operations/anomalies'],
    [ROLE.SUPER_ADMIN, '/operations/overview'],
    [ROLE.USER, '/403'],
  ] as const) {
    await act(async () => auth.setUser({ id: 1, username: 'review', role }))
    assert.throws(
      () => operationsIndex.options.beforeLoad?.({} as never),
      (err) => isRedirect(err) && err.options.to === target
    )
    const nav = container.querySelector('nav')
    assert.ok(nav)
    assert.equal(nav.hasAttribute('data-operations'), role !== ROLE.USER)
    for (const [label, route] of pages) {
      const allowed =
        role === ROLE.SUPER_ADMIN ||
        (role === ROLE.ADMIN &&
          ['Anomaly Audit', 'Speed Analysis'].includes(label))
      assert.equal(
        nav.dataset.operations?.split('|').includes(label) ?? false,
        allowed,
        label
      )
      assert.equal(document.body.textContent?.includes(label), allowed, label)
      const visit = () => route.options.beforeLoad?.({} as never)
      if (allowed) {
        assert.doesNotThrow(visit)
      } else {
        assert.throws(
          visit,
          (err) => isRedirect(err) && err.options.to === '/403'
        )
      }
    }
  }
})
