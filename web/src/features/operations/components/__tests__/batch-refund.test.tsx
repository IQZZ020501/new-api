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

import type { OperationsRefundRequest } from '../../types'
import { installOperationsDOM } from './dom'

installOperationsDOM()

const { act } = await import('react')
const { createRoot } = await import('react-dom/client')
const { QueryClient, QueryClientProvider, notifyManager, defaultScheduler } =
  await import('@tanstack/react-query')
const { createInstance } = await import('i18next')
const { I18nextProvider } = await import('react-i18next')
const { api } = await import('@/lib/api')
const { ROLE } = await import('@/lib/roles')
const { useAuthStore } = await import('@/stores/auth-store')
const { OperationsAnomaliesPage } = await import('../anomalies-page')

const i18n = createInstance()
await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })

async function renderAudit(
  t: TestContext,
  options: {
    role?: number
    executeError?: 409 | 422
    previewState?: 'truncated' | 'empty' | 'missing-token'
    historyFailure?: boolean
    pendingPreview?: Promise<void>
  } = {}
) {
  const auth = useAuthStore.getState().auth
  auth.setUser({
    id: 1,
    username: 'operator',
    role: options.role ?? ROLE.SUPER_ADMIN,
  })
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const adapter = api.defaults.adapter
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  notifyManager.setScheduler(queueMicrotask)
  t.after(async () => {
    await act(async () => root.unmount())
    container.remove()
    client.clear()
    api.defaults.adapter = adapter
    auth.setUser(auth.user)
    notifyManager.setScheduler(defaultScheduler)
  })

  const previews: OperationsRefundRequest[] = []
  const executions: OperationsRefundRequest[] = []
  const range = { start_timestamp: 0, end_timestamp: 0 }
  const totals = {
    matched_logs: 2,
    affected_users: 2,
    total_refund_quota: 1250002,
    total_refund_usd: 1.250002,
  }
  const batch = {
    ...totals,
    batch_id: 'batch-1',
    created_at: 1790000000,
    logs_pending: true,
  }
  api.defaults.adapter = async (request) => {
    const response = {
      config: request,
      headers: {},
      status: 200,
      statusText: 'OK',
    }
    let data: unknown
    switch (request.url) {
      case '/api/operations/anomalies':
        range.start_timestamp = request.params.start_timestamp
        range.end_timestamp = request.params.end_timestamp
        data = {
          by_channel: [{ channel_id: 28, channel_name: 'Alpha', total: 2 }],
          by_model: [{ model_name: 'model-a', total: 2 }],
          items: [],
          total: 0,
        }
        break
      case '/api/operations/refund/preview':
        previews.push(JSON.parse(request.data))
        if (options.pendingPreview) await options.pendingPreview
        data = {
          ...totals,
          preview_token:
            options.previewState === 'missing-token' ? '' : 'reviewed-batch',
          skipped_unsafe_logs: 3,
          truncated: options.previewState === 'truncated',
          users: [
            { user_id: 2, username: 'alice', log_count: 1, refund_usd: 1.25 },
            { user_id: 3, username: 'bob', log_count: 1, refund_usd: 0.000002 },
          ],
        }
        if (options.previewState === 'empty') {
          data = {
            matched_logs: 0,
            affected_users: 0,
            total_refund_usd: 0,
            users: [],
          }
        }
        break
      case '/api/operations/refund/execute':
        executions.push(JSON.parse(request.data))
        if (options.executeError) {
          throw new AxiosError(
            'Refund rejected',
            undefined,
            request,
            undefined,
            {
              ...response,
              status: options.executeError,
              data: { success: false },
            }
          )
        }
        data = batch
        break
      case '/api/operations/refund/history':
        if (options.historyFailure) {
          return { ...response, data: { success: false } }
        }
        data = [{ ...batch, ...executions[0], operator_name: 'operator' }]
        break
      default:
        assert.fail(`Unexpected request ${request.url}`)
    }
    return { ...response, data: { success: true, data } }
  }
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <I18nextProvider i18n={i18n}>
          <OperationsAnomaliesPage />
        </I18nextProvider>
      </QueryClientProvider>
    )
  )
  return { previews, executions, range }
}

function button(label: string) {
  const result = [...document.querySelectorAll('button')].find(
    (el) =>
      el.textContent === label ||
      [...el.querySelectorAll('span')].some(
        (span) => span.textContent === label
      )
  )
  assert.ok(result, `Missing ${label}`)
  return result
}

async function click(label: string) {
  await act(async () => button(label).click())
}

async function fill(label: string, value: string) {
  const field = [
    ...document.querySelectorAll<HTMLLabelElement>('[role=dialog] label'),
  ].find((item) => item.textContent === label)
  assert.ok(field, `Missing ${label}`)
  const input = field.control
  assert.ok(input instanceof HTMLInputElement)
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value'
  )?.set
  assert.ok(setter)
  await act(async () => {
    setter.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

const open = 'Batch Rollback Refund'
const preview = 'Preview Refund'
const confirm = 'Confirm & Refund'
const reason = 'Refund Reason'

test('an admin may audit anomalies but has no refund action', async (t) => {
  await renderAudit(t, { role: ROLE.ADMIN })
  assert.match(document.body.textContent ?? '', /Anomaly Audit/)
  assert.doesNotMatch(document.body.textContent ?? '', /Batch Rollback Refund/)
})

test('Root previews the current audit scope and executes exactly the reviewed request with a reason', async (t) => {
  const { previews, executions, range } = await renderAudit(t)
  await click('Estimated Billing')
  await click('Alpha')
  await click('model-a')
  await click(open)
  assert.ok(button(confirm).disabled)
  await click('50%')
  await click(preview)
  assert.deepEqual(previews, [
    {
      ...range,
      category: 'local_estimated',
      channel_id: 28,
      model_name: 'model-a',
      exclude_root: true,
      refund_ratio: 0.5,
    },
  ])
  assert.match(document.body.textContent ?? '', /alice/)
  assert.match(
    document.body.textContent ?? '',
    /Skipped tasks or unverified charges: 3/
  )
  assert.match(
    document.querySelector('[role=dialog] tbody')?.textContent ?? '',
    /\$0\.000002/
  )
  assert.ok(button(confirm).disabled)
  await fill(reason, '  billing correction  ')
  await click(confirm)
  assert.deepEqual(executions, [
    {
      ...previews[0],
      preview_token: 'reviewed-batch',
      reason: 'billing correction',
    },
  ])
  const history =
    document.querySelector('[role=dialog] tbody')?.textContent ?? ''
  assert.match(history, /batch-1/)
  assert.match(history, /Estimated Billing/)
  assert.match(history, /\$1\.250002/)
  assert.match(history, /Usage logs pending synchronization/)
})

test('a changed percentage invalidates an in-flight preview even if its response arrives later', async (t) => {
  let finish!: () => void
  const pendingPreview = new Promise<void>((resolve) => {
    finish = resolve
  })
  const { previews } = await renderAudit(t, { pendingPreview })
  await click(open)
  await click(preview)
  assert.ok(button('Scanning...').disabled)
  await click('25%')
  await act(async () => finish())
  assert.equal(previews.length, 1)
  assert.ok(button(confirm).disabled)
  assert.doesNotMatch(document.body.textContent ?? '', /alice/)
  await click(preview)
  assert.equal(previews[1]?.refund_ratio, 0.25)
  assert.match(document.body.textContent ?? '', /alice/)
})

for (const [status, reasonForRejection] of [
  [409, 'a stale preview'],
  [422, 'a wallet or key that cannot be credited'],
] as const) {
  test(`${reasonForRejection} invalidates approval and requires a new preview`, async (t) => {
    const { executions } = await renderAudit(t, { executeError: status })
    await click(open)
    await click(preview)
    await fill(reason, 'correction')
    await click(confirm)
    assert.equal(executions.length, 1)
    assert.ok(button(confirm).disabled)
    assert.doesNotMatch(document.body.textContent ?? '', /alice/)
  })
}

test('truncated results warn Root and prevent a partial refund', async (t) => {
  const { executions } = await renderAudit(t, { previewState: 'truncated' })
  await click(open)
  await click(preview)
  assert.match(document.body.textContent ?? '', /20,000/)
  assert.ok(button(confirm).disabled)
  assert.deepEqual(executions, [])
})

test('reopening uses the new audit category and discards the prior approval', async (t) => {
  const { previews } = await renderAudit(t)
  await click(open)
  await click(preview)
  await fill(reason, 'approved')
  assert.equal(button(confirm).disabled, false)
  await click('Cancel')
  await click('Disconnect Settled')
  await click(open)
  assert.ok(button(confirm).disabled)
  await click(preview)
  assert.deepEqual(
    previews.map((request) => request.category),
    ['all', 'stream_disconnect_reported']
  )
  assert.ok(button(confirm).disabled)
})

test('a preview without a token cannot be approved, even with a valid reason', async (t) => {
  await renderAudit(t, { previewState: 'missing-token' })
  await click(open)
  await click(preview)
  await fill(reason, 'billing correction')
  assert.ok(button(confirm).disabled)
})

test('empty results leave no charge to approve', async (t) => {
  await renderAudit(t, { previewState: 'empty' })
  await click(open)
  await click(preview)
  assert.match(document.body.textContent ?? '', /Matched Logs0/)
  assert.ok(button(confirm).disabled)
  assert.equal(document.body.textContent?.includes(reason), false)
})

test('invalid percentages and windows over 30 days never reach the preview API', async (t) => {
  const { previews } = await renderAudit(t)
  await click(open)
  await fill('Refund Percentage (%)', '0')
  await click(preview)
  await click('100%')
  await fill('Start Time', '2025-02-01T12:00:00')
  await fill('End Time', '2025-03-05T12:00:00')
  await click(preview)
  assert.deepEqual(previews, [])
})

test('failed history requests never appear as an empty refund history', async (t) => {
  await renderAudit(t, { historyFailure: true })
  await click(open)
  await click('Refund History')
  assert.match(
    document.querySelector('[role=alert]')?.textContent ?? '',
    /Failed to load refund history/
  )
  assert.doesNotMatch(document.body.textContent ?? '', /No batch refunds/)
})
