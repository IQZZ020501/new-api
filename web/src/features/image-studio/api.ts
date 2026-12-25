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
import type { PricingData } from '@/features/pricing/types'
import { api } from '@/lib/api'

import { extractApiErrorMessage, normalizeApiKey } from './lib/presets'
import type {
  ImageGenerationPayload,
  OpenAIImageResponse,
  OpenAIModelEntry,
} from './types'

export class ImageStudioApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ImageStudioApiError'
    this.status = status
  }
}

async function parseResponseBody(response: Response): Promise<unknown> {
  const contentType = response.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    try {
      return await response.json()
    } catch {
      return null
    }
  }
  try {
    return await response.text()
  } catch {
    return null
  }
}

/**
 * Optionally fetch site pricing metadata to enrich image model icons and
 * reference prices. Uses silent flags so a 401 (when pricing requires login)
 * never redirects unauthenticated visitors away from Image Square.
 */
export async function fetchOptionalPricing(): Promise<PricingData | null> {
  try {
    const res = await api.get<PricingData>('/api/pricing', {
      skipAuthRefresh: true,
      skipErrorHandler: true,
      skipBusinessError: true,
    })
    return res.data ?? null
  } catch {
    return null
  }
}

/**
 * Fetch available models for a user-supplied API Key via /v1/models.
 * Uses native fetch directly so the app's JWT auth interceptor never
 * overwrites the Bearer API key or triggers session logout on 401.
 */
export async function fetchModelsByApiKey(
  rawApiKey: string,
  signal?: AbortSignal
): Promise<OpenAIModelEntry[]> {
  const apiKey = normalizeApiKey(rawApiKey)
  if (!apiKey) {
    throw new ImageStudioApiError('API key is required', 401)
  }

  const response = await fetch('/v1/models', {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    signal,
  })

  const body = await parseResponseBody(response)
  if (!response.ok) {
    const message = extractApiErrorMessage(
      body,
      `HTTP ${response.status} ${response.statusText}`.trim()
    )
    throw new ImageStudioApiError(message, response.status)
  }

  if (body && typeof body === 'object') {
    const record = body as {
      success?: boolean
      message?: string
      data?: unknown
      error?: unknown
    }
    if (record.error) {
      throw new ImageStudioApiError(
        extractApiErrorMessage(body, 'Failed to load models'),
        response.status
      )
    }
    if (record.success === false) {
      throw new ImageStudioApiError(
        record.message || 'Failed to load models',
        response.status
      )
    }
    if (Array.isArray(record.data)) {
      return record.data as OpenAIModelEntry[]
    }
  }

  return []
}

/**
 * Generate images with a user-supplied API Key via /v1/images/generations.
 * Uses native fetch directly so the user's API key is sent verbatim.
 */
export async function generateImagesWithApiKey(
  rawApiKey: string,
  payload: ImageGenerationPayload,
  signal?: AbortSignal
): Promise<OpenAIImageResponse> {
  const apiKey = normalizeApiKey(rawApiKey)
  if (!apiKey) {
    throw new ImageStudioApiError('API key is required', 401)
  }

  const response = await fetch('/v1/images/generations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    signal,
  })

  const body = await parseResponseBody(response)
  if (!response.ok) {
    const message = extractApiErrorMessage(
      body,
      `HTTP ${response.status} ${response.statusText}`.trim()
    )
    throw new ImageStudioApiError(message, response.status)
  }

  if (!body || typeof body !== 'object') {
    throw new ImageStudioApiError(
      'Invalid response from image generation endpoint',
      response.status
    )
  }

  const parsed = body as OpenAIImageResponse
  if (parsed.error) {
    throw new ImageStudioApiError(
      extractApiErrorMessage(parsed, 'Image generation failed'),
      response.status
    )
  }

  return parsed
}

/**
 * Edit / transform images with a user-supplied API Key via /v1/images/edits.
 * Sends multipart/form-data without setting Content-Type manually so fetch
 * automatically includes the multipart boundary.
 */
export async function editImagesWithApiKey(
  rawApiKey: string,
  formData: FormData,
  signal?: AbortSignal
): Promise<OpenAIImageResponse> {
  const apiKey = normalizeApiKey(rawApiKey)
  if (!apiKey) {
    throw new ImageStudioApiError('API key is required', 401)
  }

  const response = await fetch('/v1/images/edits', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
    },
    body: formData,
    signal,
  })

  const body = await parseResponseBody(response)
  if (!response.ok) {
    const message = extractApiErrorMessage(
      body,
      `HTTP ${response.status} ${response.statusText}`.trim()
    )
    throw new ImageStudioApiError(message, response.status)
  }

  if (!body || typeof body !== 'object') {
    throw new ImageStudioApiError(
      'Invalid response from image edit endpoint',
      response.status
    )
  }

  const parsed = body as OpenAIImageResponse
  if (parsed.error) {
    throw new ImageStudioApiError(
      extractApiErrorMessage(parsed, 'Image edit failed'),
      response.status
    )
  }

  return parsed
}

/**
 * Convert a generated image (data URL or remote URL) into a File object so
 * the user can send it directly back into Image Edit mode as a reference image.
 */
export async function imageSrcToFile(
  src: string,
  filename: string,
  fallbackMimeType: string
): Promise<File> {
  const response = await fetch(src)
  if (!response.ok) {
    throw new Error('Failed to load image for editing')
  }
  const blob = await response.blob()
  const mimeType = blob.type || fallbackMimeType || 'image/png'
  return new File([blob], filename, { type: mimeType })
}

/**
 * Download an image (data URL or remote URL) cleanly to the user's device.
 */
export async function downloadImageFile(
  src: string,
  filename: string
): Promise<void> {
  if (src.startsWith('data:')) {
    const link = document.createElement('a')
    link.href = src
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    return
  }

  try {
    const res = await fetch(src)
    if (!res.ok) throw new Error('Failed to fetch image')
    const blob = await res.blob()
    const blobUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = blobUrl
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
  } catch {
    window.open(src, '_blank', 'noopener,noreferrer')
  }
}
