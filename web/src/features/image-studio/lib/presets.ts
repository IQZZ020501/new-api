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
import {
  ACCEPTED_IMAGE_MIME_TYPES,
  DALLE2_SIZE_OPTIONS,
  DALLE3_QUALITY_OPTIONS,
  DALLE3_SIZE_OPTIONS,
  GENERIC_QUALITY_OPTIONS,
  GENERIC_SIZE_OPTIONS,
  GPT_IMAGE_2_SIZE_OPTIONS,
  GPT_IMAGE_QUALITY_OPTIONS,
  GPT_IMAGE_SIZE_OPTIONS,
  IMAGE_GENERATION_ENDPOINT_TYPE,
  IMAGE_MODEL_NAME_PATTERNS,
  IMAGEN_SIZE_OPTIONS,
  MAX_EDIT_REFERENCE_IMAGES,
  MAX_EDIT_SINGLE_IMAGE_BYTES,
  MAX_EDIT_TOTAL_BYTES,
} from '../constants'
import type {
  ImageGenerationParams,
  ImageGenerationPayload,
  ImageModelFamily,
  ImageQualityOption,
  ImageQualityValue,
  ImageSizeOption,
  OpenAIImageResponseItem,
} from '../types'

const CUSTOM_SIZE_PATTERN = /^(?:\d{2,4}x\d{2,4}|\d{1,2}:\d{1,2})$/i

export function normalizeApiKey(raw: string): string {
  const trimmed = raw.trim()
  if (/^bearer\s+/i.test(trimmed)) {
    return trimmed.replace(/^bearer\s+/i, '').trim()
  }
  return trimmed
}

export function ensureSkPrefix(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  return trimmed.startsWith('sk-') ? trimmed : `sk-${trimmed}`
}

export function detectImageModelFamily(modelName: string): ImageModelFamily {
  const normalized = modelName.trim().toLowerCase()
  if (!normalized) return 'generic'
  if (normalized === 'dall-e-3' || normalized.startsWith('dall-e-3-')) {
    return 'dall-e-3'
  }
  if (
    normalized === 'dall-e-2' ||
    normalized === 'dall-e' ||
    normalized.startsWith('dall-e-2-')
  ) {
    return 'dall-e-2'
  }
  if (normalized.startsWith('gpt-image-2')) {
    return 'gpt-image-2'
  }
  if (
    normalized.startsWith('gpt-image') ||
    normalized.startsWith('chatgpt-image')
  ) {
    return 'gpt-image'
  }
  if (normalized.startsWith('imagen')) {
    return 'imagen'
  }
  return 'generic'
}

export function isLikelyImageModel(
  modelId: string,
  supportedEndpointTypes?: string[]
): boolean {
  if (
    Array.isArray(supportedEndpointTypes) &&
    supportedEndpointTypes.includes(IMAGE_GENERATION_ENDPOINT_TYPE)
  ) {
    return true
  }
  const normalized = modelId.trim()
  if (!normalized) return false
  return IMAGE_MODEL_NAME_PATTERNS.some((pattern) => pattern.test(normalized))
}

export function getSizeOptionsForModel(modelName: string): ImageSizeOption[] {
  const family = detectImageModelFamily(modelName)
  switch (family) {
    case 'gpt-image-2':
      return GPT_IMAGE_2_SIZE_OPTIONS
    case 'gpt-image':
      return GPT_IMAGE_SIZE_OPTIONS
    case 'dall-e-3':
      return DALLE3_SIZE_OPTIONS
    case 'dall-e-2':
      return DALLE2_SIZE_OPTIONS
    case 'imagen':
      return IMAGEN_SIZE_OPTIONS
    default:
      return GENERIC_SIZE_OPTIONS
  }
}

export function getQualityOptionsForModel(
  modelName: string
): ImageQualityOption[] {
  const family = detectImageModelFamily(modelName)
  switch (family) {
    case 'gpt-image-2':
    case 'gpt-image':
      return GPT_IMAGE_QUALITY_OPTIONS
    case 'dall-e-3':
      return DALLE3_QUALITY_OPTIONS
    case 'dall-e-2':
      return []
    case 'imagen':
      return GPT_IMAGE_QUALITY_OPTIONS
    default:
      return GENERIC_QUALITY_OPTIONS
  }
}

export function getMaxImageCountForModel(modelName: string): number {
  const family = detectImageModelFamily(modelName)
  if (family === 'dall-e-3') return 1
  return 4
}

export function supportsAdvancedGptImageOptions(modelName: string): boolean {
  const family = detectImageModelFamily(modelName)
  return family === 'gpt-image' || family === 'gpt-image-2'
}

export function supportsDalle3StyleOption(modelName: string): boolean {
  return detectImageModelFamily(modelName) === 'dall-e-3'
}

export function sanitizeSizeInput(raw: string): string {
  return raw.trim().replaceAll(/[×*]/g, 'x').replaceAll(/\s+/g, '')
}

export function isValidCustomSize(raw: string): boolean {
  const normalized = sanitizeSizeInput(raw)
  if (!normalized) return true
  return CUSTOM_SIZE_PATTERN.test(normalized)
}

export function reconcileParamsForModel(
  modelName: string,
  current: Pick<ImageGenerationParams, 'size' | 'quality' | 'n'>
): Pick<ImageGenerationParams, 'size' | 'quality' | 'n'> {
  const sizeOptions = getSizeOptionsForModel(modelName)
  const qualityOptions = getQualityOptionsForModel(modelName)
  const maxN = getMaxImageCountForModel(modelName)

  let nextSize = current.size
  if (!sizeOptions.some((opt) => opt.value === nextSize)) {
    const preferred =
      sizeOptions.find((opt) => opt.value === '1024x1024') ??
      sizeOptions.find((opt) => opt.value === '1:1') ??
      sizeOptions[0]
    nextSize = preferred ? preferred.value : '1024x1024'
  }

  let nextQuality: ImageQualityValue = current.quality
  if (qualityOptions.length === 0) {
    nextQuality = 'auto'
  } else if (!qualityOptions.some((opt) => opt.value === nextQuality)) {
    if (
      nextQuality === 'high' &&
      qualityOptions.some((o) => o.value === 'hd')
    ) {
      nextQuality = 'hd'
    } else if (
      nextQuality === 'hd' &&
      qualityOptions.some((o) => o.value === 'high')
    ) {
      nextQuality = 'high'
    } else {
      nextQuality = qualityOptions[0].value
    }
  }

  const nextN = Math.max(1, Math.min(current.n || 1, maxN))
  return {
    size: nextSize,
    quality: nextQuality,
    n: nextN,
  }
}

export function buildImageGenerationPayload(
  params: ImageGenerationParams
): ImageGenerationPayload {
  const family = detectImageModelFamily(params.model)
  const maxN = getMaxImageCountForModel(params.model)
  const safeN = Math.max(1, Math.min(Math.floor(params.n || 1), maxN))

  const payload: ImageGenerationPayload = {
    model: params.model.trim(),
    prompt: params.prompt.trim(),
    n: safeN,
  }

  const effectiveSize =
    family === 'dall-e-2' || family === 'dall-e-3'
      ? sanitizeSizeInput(params.size)
      : sanitizeSizeInput(params.customSize || params.size)
  if (effectiveSize && effectiveSize.toLowerCase() !== 'auto') {
    payload.size = effectiveSize
  }

  const qualityOptions = getQualityOptionsForModel(params.model)
  if (
    qualityOptions.length > 0 &&
    params.quality &&
    params.quality !== 'auto'
  ) {
    payload.quality = params.quality
  }

  if (family === 'gpt-image' || family === 'gpt-image-2') {
    if (params.outputFormat && params.outputFormat !== 'auto') {
      payload.output_format = params.outputFormat
    }
    if (params.background && params.background !== 'auto') {
      payload.background = params.background
    }
  }

  if (family === 'dall-e-3') {
    if (params.style && params.style !== 'auto') {
      payload.style = params.style
    }
  }

  return payload
}

function ensureImageFilename(file: File, fallbackStem: string): string {
  const trimmed = file.name.trim()
  if (trimmed && /\.(png|jpe?g|webp)$/i.test(trimmed)) {
    return trimmed
  }
  const mime = file.type.toLowerCase()
  let ext = 'png'
  if (mime === 'image/jpeg' || mime === 'image/jpg') ext = 'jpg'
  else if (mime === 'image/webp') ext = 'webp'
  const stem = trimmed ? trimmed.replace(/\.[^.]+$/, '') : fallbackStem
  return `${stem || fallbackStem}.${ext}`
}

export function buildImageEditFormData(
  params: ImageGenerationParams,
  referenceFiles: File[],
  maskFile?: File | null
): FormData {
  const payload = buildImageGenerationPayload(params)
  const formData = new FormData()

  formData.append('model', payload.model)
  formData.append('prompt', payload.prompt)
  formData.append('n', String(payload.n))

  if (payload.size) {
    formData.append('size', payload.size)
  }
  if (payload.quality) {
    formData.append('quality', payload.quality)
  }
  if (payload.output_format) {
    formData.append('output_format', payload.output_format)
  }
  if (payload.background) {
    formData.append('background', payload.background)
  }

  const imageFieldName = referenceFiles.length > 1 ? 'image[]' : 'image'
  for (const [idx, file] of referenceFiles.entries()) {
    formData.append(
      imageFieldName,
      file,
      ensureImageFilename(file, `reference-${idx + 1}`)
    )
  }

  if (maskFile) {
    formData.append('mask', maskFile, ensureImageFilename(maskFile, 'mask'))
  }

  return formData
}

export type ReferenceImageValidationError =
  | 'unsupported_type'
  | 'file_too_large'
  | 'too_many_files'
  | 'total_too_large'

export function validateReferenceImageAdditions(
  existingFiles: Array<{ size: number }>,
  incomingFiles: File[]
): { accepted: File[]; errors: ReferenceImageValidationError[] } {
  const accepted: File[] = []
  const errorSet = new Set<ReferenceImageValidationError>()
  let runningCount = existingFiles.length
  let runningBytes = existingFiles.reduce((sum, f) => sum + f.size, 0)

  for (const file of incomingFiles) {
    const mime = file.type.toLowerCase()
    const isAllowedMime =
      (ACCEPTED_IMAGE_MIME_TYPES as readonly string[]).includes(mime) ||
      /\.(png|jpe?g|webp)$/i.test(file.name)

    if (!isAllowedMime) {
      errorSet.add('unsupported_type')
      continue
    }
    if (file.size > MAX_EDIT_SINGLE_IMAGE_BYTES) {
      errorSet.add('file_too_large')
      continue
    }
    if (runningCount >= MAX_EDIT_REFERENCE_IMAGES) {
      errorSet.add('too_many_files')
      continue
    }
    if (runningBytes + file.size > MAX_EDIT_TOTAL_BYTES) {
      errorSet.add('total_too_large')
      continue
    }

    accepted.push(file)
    runningCount += 1
    runningBytes += file.size
  }

  return { accepted, errors: [...errorSet] }
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function detectBase64MimeType(
  base64: string,
  fallbackFormat?: string
): string {
  const trimmed = base64.trim()
  if (trimmed.startsWith('iVBOR')) return 'image/png'
  if (trimmed.startsWith('/9j/')) return 'image/jpeg'
  if (trimmed.startsWith('UklGR')) return 'image/webp'
  if (trimmed.startsWith('R0lGOD')) return 'image/gif'

  const fmt = fallbackFormat?.trim().toLowerCase()
  if (fmt === 'jpg' || fmt === 'jpeg') return 'image/jpeg'
  if (fmt === 'webp') return 'image/webp'
  return 'image/png'
}

export function resolveImageDataSrc(
  item: OpenAIImageResponseItem,
  fallbackFormat?: string
): { src: string; mimeType: string } | null {
  if (item.b64_json && item.b64_json.trim() !== '') {
    const raw = item.b64_json.trim()
    if (raw.startsWith('data:image/')) {
      const mimeMatch = /^data:(image\/[a-zA-Z0-9.+-]+);/.exec(raw)
      return {
        src: raw,
        mimeType: mimeMatch ? mimeMatch[1] : 'image/png',
      }
    }
    const mimeType = detectBase64MimeType(raw, fallbackFormat)
    return {
      src: `data:${mimeType};base64,${raw}`,
      mimeType,
    }
  }

  if (item.url && item.url.trim() !== '') {
    const url = item.url.trim()
    const lower = url.toLowerCase()
    let mimeType = 'image/png'
    if (lower.includes('.jpg') || lower.includes('.jpeg')) {
      mimeType = 'image/jpeg'
    } else if (lower.includes('.webp')) {
      mimeType = 'image/webp'
    }
    return { src: url, mimeType }
  }

  return null
}

export function resolvePreviewAspectRatio(size: string): string {
  const normalized = sanitizeSizeInput(size)
  if (!normalized || normalized.toLowerCase() === 'auto') {
    return '1 / 1'
  }
  const pixelMatch = /^(\d+)x(\d+)$/i.exec(normalized)
  if (pixelMatch) {
    const w = Number(pixelMatch[1])
    const h = Number(pixelMatch[2])
    if (w > 0 && h > 0) return `${w} / ${h}`
  }
  const ratioMatch = /^(\d+):(\d+)$/.exec(normalized)
  if (ratioMatch) {
    const w = Number(ratioMatch[1])
    const h = Number(ratioMatch[2])
    if (w > 0 && h > 0) return `${w} / ${h}`
  }
  return '1 / 1'
}

export function formatDownloadFilename(
  model: string,
  mimeType: string,
  createdAt: number
): string {
  const safeModel =
    model
      .trim()
      .toLowerCase()
      .replaceAll(/[^a-z0-9._-]+/g, '-')
      .replaceAll(/^-+|-+$/g, '') || 'image'
  let ext = 'png'
  if (mimeType === 'image/jpeg') ext = 'jpg'
  else if (mimeType === 'image/webp') ext = 'webp'
  else if (mimeType === 'image/gif') ext = 'gif'
  const stamp = new Date(createdAt)
    .toISOString()
    .replaceAll(/[:.]/g, '-')
    .slice(0, 19)
  return `${safeModel}-${stamp}.${ext}`
}

export function extractApiErrorMessage(
  body: unknown,
  fallbackStatusText: string
): string {
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>
    if (record.error && typeof record.error === 'object') {
      const errObj = record.error as Record<string, unknown>
      if (typeof errObj.message === 'string' && errObj.message.trim() !== '') {
        return errObj.message.trim()
      }
    }
    if (typeof record.error === 'string' && record.error.trim() !== '') {
      return record.error.trim()
    }
    if (typeof record.message === 'string' && record.message.trim() !== '') {
      return record.message.trim()
    }
  }
  if (typeof body === 'string' && body.trim() !== '') {
    return body.trim()
  }
  return fallbackStatusText
}
