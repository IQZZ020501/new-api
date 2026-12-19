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

import {
  flexRender,
  getCoreRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'

import { usageLogSchema } from '../../data/schema'
import { formatModelName } from '../../lib/format'
import type { LogOtherData } from '../../types'
import { useCommonLogsColumns } from '../columns/common-logs-columns'
import { ServiceTierDetails } from '../dialogs/details-dialog'

const i18n = createInstance()
await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })

function ModelCell(props: { other: LogOtherData }) {
  const log = usageLogSchema.parse({
    id: 1,
    type: 2,
    user_id: 1,
    created_at: 1,
    content: '',
    model_name: 'gpt-6.2-sol',
    other: JSON.stringify(props.other),
  })
  const table = useReactTable({
    data: [log],
    columns: useCommonLogsColumns(false),
    getCoreRowModel: getCoreRowModel(),
  })
  const cell = table
    .getRowModel()
    .rows[0].getAllCells()
    .find((c) => c.column.id === 'model_name')
  assert.ok(cell)
  assert.equal(cell.getValue(), 'gpt-6.2-sol')
  return <>{flexRender(cell.column.columnDef.cell, cell.getContext())}</>
}

function render(other: LogOtherData, mode: 'table' | 'details'): string {
  return renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      {mode === 'table' ? (
        <ModelCell other={other} />
      ) : (
        <ServiceTierDetails other={other} />
      )}
    </I18nextProvider>
  ).replaceAll(/<[^>]+>/g, '')
}

test('a priority request confirmed as fast has one concise model label', () => {
  const other = {
    requested_service_tier: 'priority',
    forwarded_service_tier: 'priority',
    upstream_service_tier: 'fast',
    billed_service_tier: 'fast',
  }
  assert.match(render(other, 'table'), /gpt-6\.2-sol-fast$/)
  assert.match(
    render(other, 'details'),
    /RequestFast.*ForwardedFast.*Upstream ResponseFast.*BilledFast/
  )
})

test('confirmed Ultrafast is appended only once and preserves the mapped model and filter value', () => {
  const other = {
    requested_service_tier: 'ultrafast',
    forwarded_service_tier: 'ultrafast',
    upstream_service_tier: 'ultrafast',
    billed_service_tier: 'ultrafast',
    is_model_mapped: true,
    upstream_model_name: 'origin',
  }
  assert.match(render(other, 'table'), /gpt-6\.2-sol-ultrafast$/)
  const log = usageLogSchema.parse({
    id: 1,
    user_id: 1,
    type: 2,
    created_at: 1,
    content: '',
    model_name: 'gpt-6.2-sol-ultrafast',
  })
  assert.deepEqual(formatModelName(log, other), {
    name: 'gpt-6.2-sol-ultrafast',
    isMapped: true,
    actualModel: 'origin',
  })
})

test('a downgrade appends the Fast billing alias while retaining the upstream change', () => {
  const other = {
    requested_service_tier: 'ultrafast',
    forwarded_service_tier: 'ultrafast',
    upstream_service_tier: 'fast',
    billed_service_tier: 'priority',
  }
  assert.match(render(other, 'table'), /gpt-6\.2-sol-fastUltrafast → Fast/)
})

test('the mobile model badge wraps a long billed name but still copies the API model', () => {
  const html = renderToStaticMarkup(
    <I18nextProvider i18n={i18n}>
      <ModelCell other={{ billed_service_tier: 'ultrafast' }} />
    </I18nextProvider>
  )
  assert.match(html, /title="Click to copy: gpt-6\.2-sol"/)
  assert.match(
    html,
    /class="[^"]*whitespace-normal[^"]*">gpt-6\.2-sol-ultrafast</
  )
})

test('missing, standard or invalid billing leaves the model name unchanged even if accelerated', () => {
  for (const billed of [undefined, 'default', 'unknown']) {
    const view = render(
      { upstream_service_tier: 'fast', billed_service_tier: billed },
      'table'
    )
    assert.doesNotMatch(view, /gpt-6\.2-sol-/)
  }
})

test('an Ultrafast downgrade displays the returned speed separately from the charge', () => {
  const other = {
    requested_service_tier: 'ultrafast',
    forwarded_service_tier: 'ultrafast',
    upstream_service_tier: 'fast',
    billed_service_tier: 'default',
  }
  assert.match(render(other, 'table'), /Ultrafast → Fast/)
  assert.match(
    render(other, 'details'),
    /RequestUltrafast.*ForwardedUltrafast.*Upstream ResponseFast.*BilledStandard/
  )
})

test('a filtered tier and a missing response do not imply successful acceleration', () => {
  const other = {
    requested_service_tier: 'ultrafast',
    billed_service_tier: 'default',
  }
  assert.match(render(other, 'table'), /Ultrafast → Not forwarded/)
  assert.match(
    render(other, 'details'),
    /ForwardedNot forwarded.*Upstream ResponseNot returned.*BilledStandard/
  )
  const forwarded = { ...other, forwarded_service_tier: 'ultrafast' }
  assert.match(render(forwarded, 'table'), /Ultrafast → Not returned/)
})

test('a default upstream response without a requested tier does not imply a blocked request', () => {
  const other = {
    upstream_service_tier: 'default',
    billed_service_tier: 'default',
  }
  assert.match(
    render(other, 'details'),
    /RequestNot set.*ForwardedNot set.*Upstream ResponseStandard/
  )
  assert.doesNotMatch(render(other, 'table'), /Fast|Standard|Ultrafast/)
})

test('request metadata alone does not infer billing or expose unrecognized tier values', () => {
  const other = {
    requested_service_tier: 'auto',
    upstream_service_tier: 'unexpected-value',
  }
  const view = render(other, 'details')
  assert.match(
    view,
    /RequestAuto.*Upstream ResponseUnknown.*BilledNot recorded/
  )
  assert.doesNotMatch(view, /unexpected-value/)
})

test('legacy logs with Ultra reasoning or a price tier alone do not show service speeds', () => {
  const other = { reasoning_effort: 'ultra', matched_tier: 'base' }
  assert.equal(render(other, 'details'), '')
  assert.doesNotMatch(render(other, 'table'), /Fast|Standard|Ultrafast/)
})
