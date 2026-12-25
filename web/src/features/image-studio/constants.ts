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
import type {
  ImageBackgroundValue,
  ImageOutputFormat,
  ImageQualityOption,
  ImageSizeOption,
  ImageStyleValue,
  PromptInspiration,
} from './types'

export const IMAGE_GENERATION_ENDPOINT_TYPE = 'image-generation'

export const IMAGE_COUNT_OPTIONS = [1, 2, 3, 4] as const

export const MAX_EDIT_REFERENCE_IMAGES = 10
export const MAX_EDIT_SINGLE_IMAGE_BYTES = 10 * 1024 * 1024
export const MAX_EDIT_TOTAL_BYTES = 64 * 1024 * 1024
export const ACCEPTED_IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
] as const

export const GPT_IMAGE_2_SIZE_OPTIONS: ImageSizeOption[] = [
  {
    value: 'auto',
    ratioLabel: 'Auto',
    ratioLabelKey: 'Auto',
    sizeLabel: 'Model default',
    sizeLabelKey: 'Model default',
    aspectRatio: '1 / 1',
    isAuto: true,
  },
  {
    value: '1024x1024',
    ratioLabel: '1:1',
    sizeLabel: '1024×1024',
    aspectRatio: '1 / 1',
  },
  {
    value: '1536x1024',
    ratioLabel: '3:2',
    sizeLabel: '1536×1024',
    aspectRatio: '3 / 2',
  },
  {
    value: '1024x1536',
    ratioLabel: '2:3',
    sizeLabel: '1024×1536',
    aspectRatio: '2 / 3',
  },
  {
    value: '2048x2048',
    ratioLabel: '1:1 · 2K',
    sizeLabel: '2048×2048',
    aspectRatio: '1 / 1',
  },
  {
    value: '2048x1152',
    ratioLabel: '16:9 · 2K',
    sizeLabel: '2048×1152',
    aspectRatio: '16 / 9',
  },
  {
    value: '1152x2048',
    ratioLabel: '9:16 · 2K',
    sizeLabel: '1152×2048',
    aspectRatio: '9 / 16',
  },
  {
    value: '3840x2160',
    ratioLabel: '16:9 · 4K',
    sizeLabel: '3840×2160',
    aspectRatio: '16 / 9',
  },
]

export const GPT_IMAGE_SIZE_OPTIONS: ImageSizeOption[] = [
  {
    value: 'auto',
    ratioLabel: 'Auto',
    ratioLabelKey: 'Auto',
    sizeLabel: 'Model default',
    sizeLabelKey: 'Model default',
    aspectRatio: '1 / 1',
    isAuto: true,
  },
  {
    value: '1024x1024',
    ratioLabel: '1:1',
    sizeLabel: '1024×1024',
    aspectRatio: '1 / 1',
  },
  {
    value: '1536x1024',
    ratioLabel: '3:2',
    sizeLabel: '1536×1024',
    aspectRatio: '3 / 2',
  },
  {
    value: '1024x1536',
    ratioLabel: '2:3',
    sizeLabel: '1024×1536',
    aspectRatio: '2 / 3',
  },
]

export const EXTENDED_SIZE_CHIPS: ImageSizeOption[] = [
  {
    value: '1792x1024',
    ratioLabel: '16:9',
    sizeLabel: '1792×1024',
    aspectRatio: '16 / 9',
  },
  {
    value: '1024x1792',
    ratioLabel: '9:16',
    sizeLabel: '1024×1792',
    aspectRatio: '9 / 16',
  },
  {
    value: '1152x896',
    ratioLabel: '4:3',
    sizeLabel: '1152×896',
    aspectRatio: '4 / 3',
  },
  {
    value: '896x1152',
    ratioLabel: '3:4',
    sizeLabel: '896×1152',
    aspectRatio: '3 / 4',
  },
]

export const DALLE3_SIZE_OPTIONS: ImageSizeOption[] = [
  {
    value: '1024x1024',
    ratioLabel: '1:1',
    sizeLabel: '1024×1024',
    aspectRatio: '1 / 1',
  },
  {
    value: '1792x1024',
    ratioLabel: '16:9',
    sizeLabel: '1792×1024',
    aspectRatio: '16 / 9',
  },
  {
    value: '1024x1792',
    ratioLabel: '9:16',
    sizeLabel: '1024×1792',
    aspectRatio: '9 / 16',
  },
]

export const DALLE2_SIZE_OPTIONS: ImageSizeOption[] = [
  {
    value: '256x256',
    ratioLabel: '1:1',
    sizeLabel: '256×256',
    aspectRatio: '1 / 1',
  },
  {
    value: '512x512',
    ratioLabel: '1:1',
    sizeLabel: '512×512',
    aspectRatio: '1 / 1',
  },
  {
    value: '1024x1024',
    ratioLabel: '1:1',
    sizeLabel: '1024×1024',
    aspectRatio: '1 / 1',
  },
]

export const IMAGEN_SIZE_OPTIONS: ImageSizeOption[] = [
  {
    value: '1:1',
    ratioLabel: '1:1',
    sizeLabel: 'Square',
    sizeLabelKey: 'Square',
    aspectRatio: '1 / 1',
  },
  {
    value: '3:2',
    ratioLabel: '3:2',
    sizeLabel: 'Landscape',
    sizeLabelKey: 'Landscape',
    aspectRatio: '3 / 2',
  },
  {
    value: '2:3',
    ratioLabel: '2:3',
    sizeLabel: 'Portrait',
    sizeLabelKey: 'Portrait',
    aspectRatio: '2 / 3',
  },
  {
    value: '4:3',
    ratioLabel: '4:3',
    sizeLabel: 'Classic',
    sizeLabelKey: 'Classic',
    aspectRatio: '4 / 3',
  },
  {
    value: '3:4',
    ratioLabel: '3:4',
    sizeLabel: 'Vertical',
    sizeLabelKey: 'Vertical',
    aspectRatio: '3 / 4',
  },
  {
    value: '16:9',
    ratioLabel: '16:9',
    sizeLabel: 'Widescreen',
    sizeLabelKey: 'Widescreen',
    aspectRatio: '16 / 9',
  },
  {
    value: '9:16',
    ratioLabel: '9:16',
    sizeLabel: 'Mobile',
    sizeLabelKey: 'Mobile',
    aspectRatio: '9 / 16',
  },
]

export const GENERIC_SIZE_OPTIONS: ImageSizeOption[] = [
  ...GPT_IMAGE_SIZE_OPTIONS,
  ...EXTENDED_SIZE_CHIPS,
]

export const GPT_IMAGE_QUALITY_OPTIONS: ImageQualityOption[] = [
  {
    value: 'auto',
    labelKey: 'Auto',
    descriptionKey: 'Let the model choose balanced detail',
  },
  {
    value: 'low',
    labelKey: 'Low',
    descriptionKey: 'Fastest generation and lowest cost',
  },
  {
    value: 'medium',
    labelKey: 'Medium',
    descriptionKey: 'Balanced speed and crisp detail',
  },
  {
    value: 'high',
    labelKey: 'High',
    descriptionKey: 'Maximum sharpness and fine texture',
  },
]

export const DALLE3_QUALITY_OPTIONS: ImageQualityOption[] = [
  {
    value: 'standard',
    labelKey: 'Standard',
    descriptionKey: 'Standard generation speed and detail',
  },
  {
    value: 'hd',
    labelKey: 'HD',
    descriptionKey: 'Finer detail and greater consistency',
  },
]

export const GENERIC_QUALITY_OPTIONS: ImageQualityOption[] = [
  {
    value: 'auto',
    labelKey: 'Default',
    descriptionKey: 'Use the provider default quality',
  },
  {
    value: 'standard',
    labelKey: 'Standard',
    descriptionKey: 'Standard generation speed and detail',
  },
  {
    value: 'medium',
    labelKey: 'Medium',
    descriptionKey: 'Balanced speed and crisp detail',
  },
  {
    value: 'high',
    labelKey: 'High',
    descriptionKey: 'Maximum sharpness and fine texture',
  },
  {
    value: 'hd',
    labelKey: 'HD',
    descriptionKey: 'Finer detail and greater consistency',
  },
]

export const OUTPUT_FORMAT_OPTIONS: Array<{
  value: ImageOutputFormat
  labelKey: string
}> = [
  { value: 'auto', labelKey: 'Default' },
  { value: 'png', labelKey: 'PNG' },
  { value: 'jpeg', labelKey: 'JPEG' },
  { value: 'webp', labelKey: 'WebP' },
]

export const BACKGROUND_OPTIONS: Array<{
  value: ImageBackgroundValue
  labelKey: string
}> = [
  { value: 'auto', labelKey: 'Auto' },
  { value: 'opaque', labelKey: 'Opaque' },
  { value: 'transparent', labelKey: 'Transparent' },
]

export const STYLE_OPTIONS: Array<{
  value: ImageStyleValue
  labelKey: string
}> = [
  { value: 'auto', labelKey: 'Default' },
  { value: 'vivid', labelKey: 'Vivid' },
  { value: 'natural', labelKey: 'Natural' },
]

export const PROMPT_INSPIRATIONS: PromptInspiration[] = [
  {
    id: 'product-studio',
    titleKey: 'Minimalist product shot',
    promptKey:
      'Minimalist industrial design photograph of a matte anodized aluminum desk lamp on warm travertine stone, soft morning window shadows, architectural magazine lighting, ultra clean composition',
  },
  {
    id: 'kyoto-rain',
    titleKey: 'Rainy street photography',
    promptKey:
      'Cinematic 35mm film photograph of a quiet Kyoto alleyway after evening rain, warm paper lanterns reflecting on wet cobblestones, subtle mist, shallow depth of field, natural color grading',
  },
  {
    id: 'botanical-glass',
    titleKey: 'Botanical glass art',
    promptKey:
      'Editorial macro still life of translucent hand-blown glass vessels holding fresh eucalyptus and white camellia stems on brushed linen, diffused studio daylight, refined neutral palette',
  },
  {
    id: 'isometric-cafe',
    titleKey: 'Isometric cozy cafe',
    promptKey:
      'Charming isometric 3D diorama of a sunlit neighborhood coffee roastery with warm oak shelves, copper espresso machine, hanging plants, and soft clay textures, clean studio backdrop',
  },
]

export const EDIT_PROMPT_INSPIRATIONS: PromptInspiration[] = [
  {
    id: 'edit-snow-bg',
    titleKey: 'Snowy mountain backdrop',
    promptKey:
      'Keep the main subject unchanged and replace the background with a sunlit snowy alpine mountain landscape, natural winter lighting and matching reflections',
  },
  {
    id: 'edit-golden-hour',
    titleKey: 'Golden hour lighting',
    promptKey:
      'Relight the entire scene with warm golden hour sunset sunlight casting long soft shadows, preserving all subject details, textures, and composition',
  },
  {
    id: 'edit-studio-clean',
    titleKey: 'Clean studio background',
    promptKey:
      'Place the main object cleanly on a minimalist matte off-white studio surface with soft diffused commercial product lighting and subtle contact shadow',
  },
  {
    id: 'edit-watercolor',
    titleKey: 'Watercolor illustration',
    promptKey:
      'Transform this image into a delicate editorial watercolor and ink illustration on textured cold-press paper while keeping the original layout and key subjects',
  },
]

export const IMAGE_MODEL_NAME_PATTERNS: RegExp[] = [
  /gpt-image/i,
  /chatgpt-image/i,
  /dall-e/i,
  /^imagen/i,
  /imagen-/i,
  /flux/i,
  /midjourney/i,
  /stable-diffusion/i,
  /sdxl/i,
  /sd3/i,
  /qwen-image/i,
  /wanx/i,
  /seedream/i,
  /jimeng/i,
  /cogview/i,
  /kolors/i,
  /ideogram/i,
  /recraft/i,
  /grok-imagine/i,
  /image-generation/i,
  /playground-v/i,
]
