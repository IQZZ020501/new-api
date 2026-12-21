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

import i18n, { resources } from '../config'

test('operations pages and request sizes resolve in each selected language without fallback', () => {
  for (const lng of Object.keys(resources)) {
    const t = i18n.getFixedT(lng)
    for (const key of [
      'Operations Management',
      'Business Overview',
      'Channel Profit',
      'Anomaly Audit',
      'Speed Analysis',
      'Request Size',
    ]) {
      assert.ok(i18n.exists(key, { lng, fallbackLng: false }), `${lng}: ${key}`)
      if (lng !== 'en') assert.notEqual(t(key), key, lng)
    }
  }
})

test('Chinese operations labels preserve existing navigation and interpolate request sizes', () => {
  const t = i18n.getFixedT('zhCN')
  assert.equal(t('Operations Management'), '运营管理')
  assert.equal(t('Operations'), '运维')
  assert.equal(
    t('Request size: {{size}} ({{bytes}} B)', { size: '2 KB', bytes: '2,048' }),
    '请求体积：2 KB（2,048 B）'
  )
})
