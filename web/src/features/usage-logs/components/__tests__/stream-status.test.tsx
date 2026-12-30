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

import { createInstance } from 'i18next'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'

import { isStreamStatusError } from '../../lib/status'
import type { LogOtherData } from '../../types'
import { StreamTpsCell } from '../timing-metrics-cell'

const i18n = createInstance()
await i18n.init({
  lng: 'en',
  resources: {
    en: { translation: { Stream: 'Stream', 'Non-stream': 'Non-stream' } },
    zh: { translation: { Stream: '流', 'Non-stream': '非流' } },
  },
})

function renderStreamTpsCell(
  streamStatus?: LogOtherData['stream_status'],
  options?: { isStream?: boolean; isWebSocket?: boolean; lng?: 'en' | 'zh' }
): string {
  const instance = i18n.cloneInstance({ lng: options?.lng ?? 'en' })
  return renderToStaticMarkup(
    <I18nextProvider i18n={instance}>
      <StreamTpsCell
        isStream={options?.isStream ?? true}
        isWebSocket={options?.isWebSocket}
        tokensPerSecond={55}
        streamStatus={streamStatus}
      />
    </I18nextProvider>
  )
}

test('isStreamStatusError treats client_gone with reported usage and no soft errors as completed', () => {
  assert.equal(
    isStreamStatusError({
      status: 'error',
      end_reason: 'client_gone',
      disconnect_usage: 'reported',
      end_error: 'context canceled',
      received_response_count: 312,
    }),
    false
  )
  assert.equal(
    isStreamStatusError({
      status: 'ok',
      end_reason: 'eof',
    }),
    false
  )
  assert.equal(isStreamStatusError(undefined), false)
})

test('isStreamStatusError keeps real stream errors and unsettled disconnects marked as error', () => {
  assert.equal(
    isStreamStatusError({
      status: 'error',
      end_reason: 'client_gone',
      disconnect_usage: 'missing',
      end_error: 'context canceled',
    }),
    true
  )
  assert.equal(
    isStreamStatusError({
      status: 'error',
      end_reason: 'client_gone',
      end_error: 'context canceled',
    }),
    true
  )
  assert.equal(
    isStreamStatusError({
      status: 'error',
      end_reason: 'client_gone',
      disconnect_usage: 'reported',
      error_count: 1,
    }),
    true
  )
  assert.equal(
    isStreamStatusError({
      status: 'error',
      end_reason: 'timeout',
    }),
    true
  )
})

test('StreamTpsCell hides alert icon for settled client_gone and keeps it for missing usage', () => {
  const settledHtml = renderStreamTpsCell({
    status: 'error',
    end_reason: 'client_gone',
    disconnect_usage: 'reported',
    end_error: 'context canceled',
  })
  assert.doesNotMatch(settledHtml, /text-destructive/)

  const missingHtml = renderStreamTpsCell({
    status: 'error',
    end_reason: 'client_gone',
    disconnect_usage: 'missing',
    end_error: 'context canceled',
  })
  assert.match(missingHtml, /text-destructive/)
})

test('StreamTpsCell appends WS marker when isWebSocket is true and omits it otherwise', () => {
  const plainText = renderStreamTpsCell(undefined, {
    isStream: true,
    isWebSocket: false,
    lng: 'zh',
  }).replaceAll(/<[^>]+>/g, '')
  assert.match(plainText, /^流55 t\/s$/)
  assert.doesNotMatch(plainText, /WS/)

  const wsZhHtml = renderStreamTpsCell(undefined, {
    isStream: true,
    isWebSocket: true,
    lng: 'zh',
  })
  assert.match(wsZhHtml, /whitespace-nowrap/)
  assert.match(wsZhHtml.replaceAll(/<[^>]+>/g, ''), /^流·WS55 t\/s$/)

  const wsNonStreamText = renderStreamTpsCell(undefined, {
    isStream: false,
    isWebSocket: true,
    lng: 'en',
  }).replaceAll(/<[^>]+>/g, '')
  assert.match(wsNonStreamText, /^Non-stream·WS55 t\/s$/)
})
