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
import test from 'node:test'

import {
  AUDIT_LOG_TYPE_FILTERS,
  LOG_TYPE_ENUM,
  USAGE_LOG_TYPE_FILTERS,
} from '../../constants'
import { buildApiParams } from '../../lib/utils'
import { isUsageLogsSectionId } from '../../section-registry'

test('usage and audit log type filters partition log types without overlap', () => {
  const usageValues = USAGE_LOG_TYPE_FILTERS.map((item) => item.value)
  const auditValues = AUDIT_LOG_TYPE_FILTERS.map((item) => item.value)

  assert.deepEqual(usageValues, [
    '0',
    String(LOG_TYPE_ENUM.CONSUME),
    String(LOG_TYPE_ENUM.ERROR),
    String(LOG_TYPE_ENUM.REFUND),
  ])
  assert.deepEqual(auditValues, [
    '0',
    String(LOG_TYPE_ENUM.TOPUP),
    String(LOG_TYPE_ENUM.MANAGE),
    String(LOG_TYPE_ENUM.SYSTEM),
    String(LOG_TYPE_ENUM.LOGIN),
  ])
  assert.equal(isUsageLogsSectionId('audit'), true)
})

test('buildApiParams forwards usage and audit category scopes cleanly', () => {
  const usageParams = buildApiParams({
    page: 1,
    pageSize: 20,
    searchParams: { type: ['2'] },
    isAdmin: true,
    category: 'usage',
  })
  assert.equal(usageParams.category, 'usage')
  assert.equal(usageParams.type, 2)

  const auditParams = buildApiParams({
    page: 1,
    pageSize: 20,
    searchParams: { type: ['7'], username: 'Felix' },
    isAdmin: true,
    category: 'audit',
  })
  assert.equal(auditParams.category, 'audit')
  assert.equal(auditParams.type, 7)
  assert.equal(auditParams.username, 'Felix')
})
