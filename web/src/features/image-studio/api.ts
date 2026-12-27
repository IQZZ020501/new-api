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
  GeneratedImageItem,
  ImageGenerationPayload,
  ImageQualityValue,
  OpenAIImageResponse,
  OpenAIModelEntry,
  ServerImageStudioImage,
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

export interface ImageStudioAuthContext {
  isSignedIn: boolean
  apiKey?: string
}

const VALID_QUALITIES = new Set<ImageQualityValue>([
  'auto',
  'low',
  'medium',
  'high',
  'standard',
  'hd',
])

function mapServerImageToGalleryItem(
  raw: ServerImageStudioImage
): GeneratedImageItem {
  const quality = VALID_QUALITIES.has(raw.quality as ImageQualityValue)
    ? (raw.quality as ImageQualityValue)
    : 'auto'

  return {
    id: raw.id,
    mode: raw.mode === 'edit' ? 'edit' : 'generate',
    referenceCount: raw.reference_count || undefined,
    src: raw.url,
    mimeType: raw.mime_type || 'image/png',
    prompt: raw.prompt,
    revisedPrompt: raw.revised_prompt || undefined,
    model: raw.model,
    size: raw.size || 'auto',
    quality,
    outputFormat: raw.output_format || undefined,
    background: raw.background || undefined,
    style: raw.style || undefined,
    durationMs: raw.duration_ms || 0,
    createdAt: raw.created_at * 1000,
    expiresAt: raw.expires_at * 1000,
    persisted: true,
  }
}

export async function fetchImageStudioHistory(
  auth: ImageStudioAuthContext,
  signal?: AbortSignal
): Promise<GeneratedImageItem[]> {
  if (auth.isSignedIn) {
    try {
      const res = await api.get<{
        success?: boolean
        data?: { items?: ServerImageStudioImage[] }
      }>('/api/image-studio/images', {
        signal,
        skipErrorHandler: true,
        skipBusinessError: true,
      })
      const items = res.data?.data?.items
      return Array.isArray(items) ? items.map(mapServerImageToGalleryItem) : []
    } catch {
      return []
    }
  }

  const cleanedKey = normalizeApiKey(auth.apiKey || '')
  if (!cleanedKey) return []

  try {
    const response = await fetch('/api/image-studio/images', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${cleanedKey}`,
      },
      signal,
    })
    if (!response.ok) return []
    const body = (await parseResponseBody(response)) as {
      success?: boolean
      data?: { items?: ServerImageStudioImage[] }
    } | null
    const items = body?.data?.items
    return Array.isArray(items) ? items.map(mapServerImageToGalleryItem) : []
  } catch {
    return []
  }
}

async function buildPersistImageFormData(
  item: GeneratedImageItem
): Promise<FormData | null> {
  try {
    const response = await fetch(item.src)
    if (!response.ok) return null
    const blob = await response.blob()
    if (blob.size <= 0) return null

    let ext = 'png'
    if (item.mimeType === 'image/jpeg') {
      ext = 'jpg'
    } else if (item.mimeType === 'image/webp') {
      ext = 'webp'
    }
    const formData = new FormData()
    formData.append('image', blob, `image.${ext}`)
    formData.append('mode', item.mode)
    if (item.referenceCount && item.referenceCount > 0) {
      formData.append('reference_count', String(item.referenceCount))
    }
    formData.append('model', item.model)
    formData.append('prompt', item.prompt)
    if (item.revisedPrompt) {
      formData.append('revised_prompt', item.revisedPrompt)
    }
    formData.append('size', item.size)
    formData.append('quality', item.quality)
    if (item.outputFormat) {
      formData.append('output_format', item.outputFormat)
    }
    if (item.background) {
      formData.append('background', item.background)
    }
    if (item.style) {
      formData.append('style', item.style)
    }
    formData.append('duration_ms', String(Math.max(0, Math.round(item.durationMs))))
    return formData
  } catch {
    return null
  }
}

export async function saveImageStudioImage(
  auth: ImageStudioAuthContext,
  item: GeneratedImageItem
): Promise<GeneratedImageItem | null> {
  const formData = await buildPersistImageFormData(item)
  if (!formData) return null

  if (auth.isSignedIn) {
    try {
      const res = await api.post<{
        success?: boolean
        data?: ServerImageStudioImage
      }>('/api/image-studio/images', formData, {
        skipErrorHandler: true,
        skipBusinessError: true,
      })
      return res.data?.success && res.data.data
        ? mapServerImageToGalleryItem(res.data.data)
        : null
    } catch {
      return null
    }
  }

  const cleanedKey = normalizeApiKey(auth.apiKey || '')
  if (!cleanedKey) return null

  try {
    const response = await fetch('/api/image-studio/images', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cleanedKey}`,
      },
      body: formData,
    })
    if (!response.ok) return null
    const body = (await parseResponseBody(response)) as {
      success?: boolean
      data?: ServerImageStudioImage
    } | null
    return body?.success && body.data
      ? mapServerImageToGalleryItem(body.data)
      : null
  } catch {
    return null
  }
}

export async function deleteImageStudioImage(
  auth: ImageStudioAuthContext,
  id: string
): Promise<boolean> {
  const url = `/api/image-studio/images/${encodeURIComponent(id)}`
  if (auth.isSignedIn) {
    try {
      const res = await api.delete<{ success?: boolean }>(url, {
        skipErrorHandler: true,
        skipBusinessError: true,
      })
      return Boolean(res.data?.success)
    } catch {
      return false
    }
  }

  const cleanedKey = normalizeApiKey(auth.apiKey || '')
  if (!cleanedKey) return false

  try {
    const response = await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${cleanedKey}`,
      },
    })
    return response.ok
  } catch {
    return false
  }
}

export async function clearImageStudioHistory(
  auth: ImageStudioAuthContext
): Promise<boolean> {
  if (auth.isSignedIn) {
    try {
      const res = await api.delete<{ success?: boolean }>(
        '/api/image-studio/images',
        {
          skipErrorHandler: true,
          skipBusinessError: true,
        }
      )
      return Boolean(res.data?.success)
    } catch {
      return false
    }
  }

  const cleanedKey = normalizeApiKey(auth.apiKey || '')
  if (!cleanedKey) return false

  try {
    const response = await fetch('/api/image-studio/images', {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${cleanedKey}`,
      },
    })
    return response.ok
  } catch {
    return false
  }
}
