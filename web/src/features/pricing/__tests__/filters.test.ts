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
import { describe, test } from 'node:test'

import { SORT_OPTIONS } from '../constants'
import { sortModels } from '../lib/filters'
import type { PricingModel } from '../types'

function makeModel(overrides: Partial<PricingModel>): PricingModel {
  return {
    id: 1,
    model_name: 'gpt-6-sol',
    quota_type: 0,
    model_ratio: 1,
    completion_ratio: 1,
    enable_groups: ['OpenAI'],
    ...overrides,
  }
}

describe('Pricing model sorting', () => {
  test('orders newest models first by created_time, meta_id, then name', () => {
    const models = [
      makeModel({ model_name: 'a-old', created_time: 100, meta_id: 1 }),
      makeModel({ model_name: 'b-same-time-old-id', created_time: 200, meta_id: 2 }),
      makeModel({ model_name: 'c-same-time-new-id', created_time: 200, meta_id: 5 }),
      makeModel({ model_name: 'd-newest', created_time: 300, meta_id: 3 }),
      makeModel({ model_name: 'e-undated' }),
    ]

    assert.deepEqual(
      sortModels(models, SORT_OPTIONS.NEWEST).map((m) => m.model_name),
      [
        'd-newest',
        'c-same-time-new-id',
        'b-same-time-old-id',
        'a-old',
        'e-undated',
      ]
    )
    assert.deepEqual(
      sortModels(models, SORT_OPTIONS.NAME).map((m) => m.model_name),
      [
        'a-old',
        'b-same-time-old-id',
        'c-same-time-new-id',
        'd-newest',
        'e-undated',
      ]
    )
  })
})
