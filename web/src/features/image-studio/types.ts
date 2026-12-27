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
export type ImageStudioMode = 'generate' | 'edit'

export type ImageModelFamily =
  | 'gpt-image-2'
  | 'gpt-image'
  | 'dall-e-3'
  | 'dall-e-2'
  | 'imagen'
  | 'generic'

export type ImageQualityValue =
  | 'auto'
  | 'low'
  | 'medium'
  | 'high'
  | 'standard'
  | 'hd'

export type ImageOutputFormat = 'auto' | 'png' | 'jpeg' | 'webp'

export type ImageBackgroundValue = 'auto' | 'opaque' | 'transparent'

export type ImageStyleValue = 'auto' | 'vivid' | 'natural'

export interface ImageSizeOption {
  value: string
  ratioLabel: string
  sizeLabel: string
  /** CSS aspect ratio used for preview thumbnail box (e.g. "3 / 2") */
  aspectRatio: string
  /** Optional i18n key for ratio label (used for "Auto") */
  ratioLabelKey?: string
  /** Optional i18n key for size subtitle (used for "Model default") */
  sizeLabelKey?: string
  isAuto?: boolean
}

export interface ImageQualityOption {
  value: ImageQualityValue
  labelKey: string
  descriptionKey: string
}

export interface ImageModelItem {
  id: string
  ownedBy?: string
  vendorName?: string
  vendorIcon?: string
  description?: string
  supportedEndpointTypes: string[]
  isImageModel: boolean
  priceLabel?: string
}

export interface ImageGenerationParams {
  model: string
  prompt: string
  size: string
  customSize: string
  quality: ImageQualityValue
  n: number
  outputFormat: ImageOutputFormat
  background: ImageBackgroundValue
  style: ImageStyleValue
}

export interface ImageGenerationPayload {
  model: string
  prompt: string
  n: number
  size?: string
  quality?: string
  output_format?: string
  background?: string
  style?: string
}

export interface OpenAIModelEntry {
  id: string
  object?: string
  created?: number
  owned_by?: string
  supported_endpoint_types?: string[]
}

export interface OpenAIImageResponseItem {
  url?: string
  b64_json?: string
  revised_prompt?: string
}

export interface OpenAIImageResponse {
  created?: number
  output_format?: string
  size?: string
  quality?: string
  background?: string
  data?: OpenAIImageResponseItem[]
  error?: {
    message?: string
    type?: string
    code?: string | number
  }
}

export interface ReferenceImageFile {
  id: string
  file: File
  previewUrl: string
  name: string
  sizeBytes: number
}

export interface GeneratedImageItem {
  id: string
  mode: ImageStudioMode
  referenceCount?: number
  src: string
  mimeType: string
  prompt: string
  revisedPrompt?: string
  model: string
  size: string
  quality: ImageQualityValue
  outputFormat?: string
  background?: string
  style?: string
  durationMs: number
  createdAt: number
  expiresAt?: number
  persisted?: boolean
}

export interface ServerImageStudioImage {
  id: string
  mode: ImageStudioMode
  reference_count?: number
  url: string
  mime_type: string
  prompt: string
  revised_prompt?: string
  model: string
  size: string
  quality: string
  output_format?: string
  background?: string
  style?: string
  duration_ms: number
  file_size: number
  created_at: number
  expires_at: number
}

export interface PromptInspiration {
  id: string
  titleKey: string
  promptKey: string
}
