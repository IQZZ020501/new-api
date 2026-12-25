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

import {
  buildImageEditFormData,
  buildImageGenerationPayload,
  detectImageModelFamily,
  ensureSkPrefix,
  extractApiErrorMessage,
  formatDownloadFilename,
  getSizeOptionsForModel,
  isLikelyImageModel,
  isValidCustomSize,
  normalizeApiKey,
  reconcileParamsForModel,
  resolveImageDataSrc,
  resolvePreviewAspectRatio,
  validateReferenceImageAdditions,
} from '../lib/presets'

describe('Image studio presets and payload builders', () => {
  test('normalizes pasted API keys and ensures sk- prefix for token records', () => {
    assert.equal(normalizeApiKey('  Bearer sk-abc123  '), 'sk-abc123')
    assert.equal(normalizeApiKey('bearer   sk-xyz '), 'sk-xyz')
    assert.equal(normalizeApiKey('  sk-plain '), 'sk-plain')

    assert.equal(ensureSkPrefix('abc123'), 'sk-abc123')
    assert.equal(ensureSkPrefix('sk-abc123'), 'sk-abc123')
    assert.equal(ensureSkPrefix('   '), '')
  })

  test('detects image model families accurately', () => {
    assert.equal(detectImageModelFamily('gpt-image-1'), 'gpt-image')
    assert.equal(detectImageModelFamily('gpt-image-2'), 'gpt-image-2')
    assert.equal(
      detectImageModelFamily('gpt-image-2.6-sunburst'),
      'gpt-image-2'
    )
    assert.equal(detectImageModelFamily('chatgpt-image-latest'), 'gpt-image')
    assert.equal(detectImageModelFamily('dall-e-3'), 'dall-e-3')
    assert.equal(detectImageModelFamily('dall-e-2'), 'dall-e-2')
    assert.equal(detectImageModelFamily('imagen-3.0-generate-002'), 'imagen')
    assert.equal(detectImageModelFamily('flux-1.1-pro'), 'generic')

    const gpt2Sizes = new Set(
      getSizeOptionsForModel('gpt-image-2.6-sunburst').map((opt) => opt.value)
    )
    assert.ok(gpt2Sizes.has('2048x2048'))
    assert.ok(gpt2Sizes.has('2048x1152'))
    assert.ok(gpt2Sizes.has('3840x2160'))
  })

  test('identifies image models via endpoint metadata or naming heuristics', () => {
    assert.equal(
      isLikelyImageModel('custom-brand-v1', ['image-generation']),
      true
    )
    assert.equal(isLikelyImageModel('gpt-image-2.6', []), true)
    assert.equal(isLikelyImageModel('dall-e-3'), true)
    assert.equal(isLikelyImageModel('grok-imagine-image'), true)
    assert.equal(isLikelyImageModel('gpt-4o', ['openai']), false)
    assert.equal(isLikelyImageModel('claude-sonnet-4', ['anthropic']), false)
  })

  test('reconciles size, quality, and count when switching across model families', () => {
    assert.deepEqual(
      reconcileParamsForModel('dall-e-3', {
        size: '1536x1024',
        quality: 'high',
        n: 4,
      }),
      {
        size: '1024x1024',
        quality: 'hd',
        n: 1,
      }
    )

    assert.deepEqual(
      reconcileParamsForModel('dall-e-2', {
        size: '1792x1024',
        quality: 'hd',
        n: 2,
      }),
      {
        size: '1024x1024',
        quality: 'auto',
        n: 2,
      }
    )

    assert.deepEqual(
      reconcileParamsForModel('gpt-image-2.6', {
        size: '1792x1024',
        quality: 'hd',
        n: 1,
      }),
      {
        size: '1024x1024',
        quality: 'high',
        n: 1,
      }
    )

    assert.deepEqual(
      reconcileParamsForModel('imagen-3.0', {
        size: '1536x1024',
        quality: 'medium',
        n: 2,
      }),
      {
        size: '1:1',
        quality: 'medium',
        n: 2,
      }
    )
  })

  test('builds OpenAI image payloads cleanly and sanitizes multiplication signs', () => {
    const gptPayload = buildImageGenerationPayload({
      model: 'gpt-image-2.6',
      prompt: 'A minimalist glass vase',
      size: '1536x1024',
      customSize: '',
      quality: 'high',
      n: 2,
      outputFormat: 'webp',
      background: 'transparent',
      style: 'vivid',
    })
    assert.deepEqual(gptPayload, {
      model: 'gpt-image-2.6',
      prompt: 'A minimalist glass vase',
      n: 2,
      size: '1536x1024',
      quality: 'high',
      output_format: 'webp',
      background: 'transparent',
    })

    const autoPayload = buildImageGenerationPayload({
      model: 'gpt-image-1',
      prompt: 'Morning coffee',
      size: 'auto',
      customSize: '',
      quality: 'auto',
      n: 1,
      outputFormat: 'auto',
      background: 'auto',
      style: 'auto',
    })
    assert.deepEqual(autoPayload, {
      model: 'gpt-image-1',
      prompt: 'Morning coffee',
      n: 1,
    })

    const dalle3Payload = buildImageGenerationPayload({
      model: 'dall-e-3',
      prompt: 'Neon street',
      size: '1792×1024',
      customSize: '2048x1152',
      quality: 'hd',
      n: 4,
      outputFormat: 'png',
      background: 'transparent',
      style: 'natural',
    })
    assert.deepEqual(dalle3Payload, {
      model: 'dall-e-3',
      prompt: 'Neon street',
      n: 1,
      size: '1792x1024',
      quality: 'hd',
      style: 'natural',
    })

    const customSizePayload = buildImageGenerationPayload({
      model: 'flux-pro',
      prompt: 'Alpine sunrise',
      size: '1024x1024',
      customSize: '1344 × 768',
      quality: 'auto',
      n: 1,
      outputFormat: 'auto',
      background: 'auto',
      style: 'auto',
    })
    assert.equal(customSizePayload.size, '1344x768')
  })

  test('validates custom size strings and computes preview aspect ratios', () => {
    assert.equal(isValidCustomSize(''), true)
    assert.equal(isValidCustomSize('1536x1024'), true)
    assert.equal(isValidCustomSize('1536×1024'), true)
    assert.equal(isValidCustomSize('16:9'), true)
    assert.equal(isValidCustomSize('invalid-size'), false)

    assert.equal(resolvePreviewAspectRatio('1536x1024'), '1536 / 1024')
    assert.equal(resolvePreviewAspectRatio('9:16'), '9 / 16')
    assert.equal(resolvePreviewAspectRatio('auto'), '1 / 1')
  })

  test('resolves both b64_json and remote image URLs with MIME detection', () => {
    assert.deepEqual(resolveImageDataSrc({ b64_json: 'iVBORw0KGgoAAA' }), {
      src: 'data:image/png;base64,iVBORw0KGgoAAA',
      mimeType: 'image/png',
    })
    assert.deepEqual(resolveImageDataSrc({ b64_json: '/9j/4AAQSkZJRg' }), {
      src: 'data:image/jpeg;base64,/9j/4AAQSkZJRg',
      mimeType: 'image/jpeg',
    })
    assert.deepEqual(resolveImageDataSrc({ b64_json: 'UklGRh4AAABXRUJQ' }), {
      src: 'data:image/webp;base64,UklGRh4AAABXRUJQ',
      mimeType: 'image/webp',
    })
    assert.deepEqual(
      resolveImageDataSrc({ url: 'https://cdn.example.com/out.webp' }),
      {
        src: 'https://cdn.example.com/out.webp',
        mimeType: 'image/webp',
      }
    )
    assert.equal(resolveImageDataSrc({}), null)
  })

  test('extracts readable API error messages and builds safe download names', () => {
    assert.equal(
      extractApiErrorMessage(
        { error: { message: 'Invalid API key provided' } },
        'HTTP 401'
      ),
      'Invalid API key provided'
    )
    assert.equal(
      extractApiErrorMessage({ message: 'Quota exhausted' }, 'HTTP 403'),
      'Quota exhausted'
    )
    assert.equal(extractApiErrorMessage(null, 'HTTP 502'), 'HTTP 502')

    const filename = formatDownloadFilename(
      'gpt-image-2.6/sunburst',
      'image/webp',
      Date.UTC(2026, 11, 25, 9, 30, 0)
    )
    assert.equal(filename, 'gpt-image-2.6-sunburst-2026-12-25T09-30-00.webp')
  })

  test('builds multipart FormData for single and multi-image edits with optional mask', () => {
    const fileA = new File([new Uint8Array([1, 2, 3])], 'ref-a.png', {
      type: 'image/png',
    })
    const fileB = new File([new Uint8Array([4, 5, 6])], 'ref-b.webp', {
      type: 'image/webp',
    })
    const mask = new File([new Uint8Array([7, 8])], 'mask.png', {
      type: 'image/png',
    })

    const singleForm = buildImageEditFormData(
      {
        model: 'gpt-image-2',
        prompt: 'Replace background with snow',
        size: '2048x1152',
        customSize: '',
        quality: 'high',
        n: 1,
        outputFormat: 'png',
        background: 'auto',
        style: 'auto',
      },
      [fileA],
      mask
    )
    assert.equal(singleForm.get('model'), 'gpt-image-2')
    assert.equal(singleForm.get('size'), '2048x1152')
    assert.equal(singleForm.get('quality'), 'high')
    assert.equal(singleForm.getAll('image').length, 1)
    assert.equal(singleForm.getAll('image[]').length, 0)
    assert.ok(singleForm.get('mask'))

    const multiForm = buildImageEditFormData(
      {
        model: 'gpt-image-2.6-sunburst',
        prompt: 'Combine both objects',
        size: 'auto',
        customSize: '',
        quality: 'auto',
        n: 2,
        outputFormat: 'auto',
        background: 'auto',
        style: 'auto',
      },
      [fileA, fileB]
    )
    assert.equal(multiForm.get('size'), null)
    assert.equal(multiForm.get('quality'), null)
    assert.equal(multiForm.get('n'), '2')
    assert.equal(multiForm.getAll('image[]').length, 2)
    const blobWithoutExt = new File([new Uint8Array([9, 10])], 'blob', {
      type: 'image/webp',
    })
    const pastedForm = buildImageEditFormData(
      {
        model: 'gpt-image-2',
        prompt: 'Brighten image',
        size: '1024x1024',
        customSize: '',
        quality: 'medium',
        n: 1,
        outputFormat: 'auto',
        background: 'auto',
        style: 'auto',
      },
      [blobWithoutExt]
    )
    const uploadedEntry = pastedForm.get('image') as File
    assert.equal(uploadedEntry.name, 'blob.webp')
  })

  test('validates reference image types, per-file size, count limit, and total size', () => {
    const validPng = new File([new Uint8Array(1024)], 'ok.png', {
      type: 'image/png',
    })
    const invalidTxt = new File([new Uint8Array(100)], 'notes.txt', {
      type: 'text/plain',
    })
    const oversized = new File(
      [new Uint8Array(10 * 1024 * 1024 + 1)],
      'huge.png',
      { type: 'image/png' }
    )

    const result = validateReferenceImageAdditions(
      [],
      [validPng, invalidTxt, oversized]
    )
    assert.equal(result.accepted.length, 1)
    assert.ok(result.errors.includes('unsupported_type'))
    assert.ok(result.errors.includes('file_too_large'))

    const existingTen = Array.from({ length: 10 }, () => ({ size: 1024 }))
    const countExceeded = validateReferenceImageAdditions(existingTen, [
      validPng,
    ])
    assert.equal(countExceeded.accepted.length, 0)
    assert.ok(countExceeded.errors.includes('too_many_files'))
  })
})
