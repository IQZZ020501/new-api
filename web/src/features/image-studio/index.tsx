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
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, X } from 'lucide-react'
import { nanoid } from 'nanoid'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { PublicLayout } from '@/components/layout'
import { PageTransition } from '@/components/page-transition'
import { Button } from '@/components/ui/button'
import { fetchTokenKey, getApiKeys } from '@/features/keys/api'
import type { PricingModel } from '@/features/pricing/types'
import { useAuthStore } from '@/stores/auth-store'

import {
  clearImageStudioHistory,
  deleteImageStudioImage,
  downloadImageFile,
  editImagesWithApiKey,
  fetchImageStudioHistory,
  fetchModelsByApiKey,
  fetchOptionalPricing,
  generateImagesWithApiKey,
  imageSrcToFile,
  ImageStudioApiError,
  saveImageStudioImage,
} from './api'
import { ApiKeySelector } from './components/api-key-selector'
import { ImageGallery } from './components/image-gallery'
import { ImagePreviewDialog } from './components/image-preview-dialog'
import { PromptComposer } from './components/prompt-composer'
import { StudioControls } from './components/studio-controls'
import { MAX_EDIT_SINGLE_IMAGE_BYTES } from './constants'
import {
  buildImageEditFormData,
  buildImageGenerationPayload,
  detectImageModelFamily,
  ensureSkPrefix,
  formatDownloadFilename,
  getSizeOptionsForModel,
  isLikelyImageModel,
  isValidCustomSize,
  normalizeApiKey,
  reconcileParamsForModel,
  resolveImageDataSrc,
  sanitizeSizeInput,
  validateReferenceImageAdditions,
} from './lib/presets'
import type {
  GeneratedImageItem,
  ImageBackgroundValue,
  ImageModelItem,
  ImageOutputFormat,
  ImageQualityValue,
  ImageStudioMode,
  ImageStyleValue,
  OpenAIModelEntry,
  ReferenceImageFile,
} from './types'

function formatPricingBadge(model: PricingModel): string | undefined {
  if (
    model.quota_type === 1 &&
    typeof model.model_price === 'number' &&
    model.model_price > 0
  ) {
    return `$${Number(model.model_price.toFixed(4))}`
  }
  return undefined
}

export function ImageStudio() {
  const { t } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
  const accessToken = useAuthStore((state) => state.auth.accessToken)
  const isSignedIn = Boolean(user && accessToken)

  // API key stays in component memory only — never written to localStorage.
  const [apiKey, setApiKey] = useState('')
  const [selectedTokenId, setSelectedTokenId] = useState('')
  const [resolvingTokenId, setResolvingTokenId] = useState<number | null>(null)
  const [keyModels, setKeyModels] = useState<OpenAIModelEntry[] | null>(null)
  const [isVerifyingKey, setIsVerifyingKey] = useState(false)
  const [verifyError, setVerifyError] = useState<string | null>(null)

  // Generation parameters
  const [mode, setMode] = useState<ImageStudioMode>('generate')
  const [referenceImages, setReferenceImages] = useState<ReferenceImageFile[]>(
    []
  )
  const [maskImage, setMaskImage] = useState<ReferenceImageFile | null>(null)
  const [showAllModels, setShowAllModels] = useState(false)
  const [model, setModel] = useState('')
  const [size, setSize] = useState('1024x1024')
  const [customSize, setCustomSize] = useState('')
  const [quality, setQuality] = useState<ImageQualityValue>('auto')
  const [count, setCount] = useState(1)
  const [outputFormat, setOutputFormat] = useState<ImageOutputFormat>('auto')
  const [background, setBackground] = useState<ImageBackgroundValue>('auto')
  const [style, setStyle] = useState<ImageStyleValue>('auto')
  const [prompt, setPrompt] = useState('')

  // Generation runtime state
  const [isGenerating, setIsGenerating] = useState(false)
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [generationError, setGenerationError] = useState<string | null>(null)
  const [gallery, setGallery] = useState<GeneratedImageItem[]>([])
  const [previewItem, setPreviewItem] = useState<GeneratedImageItem | null>(
    null
  )

  const verifyAbortRef = useRef<AbortController | null>(null)
  const generateAbortRef = useRef<AbortController | null>(null)
  const historyAbortRef = useRef<AbortController | null>(null)
  const deletedLocalIdsRef = useRef<Set<string>>(new Set())
  const clearedAtRef = useRef<number>(0)
  const galleryRef = useRef<GeneratedImageItem[]>(gallery)
  galleryRef.current = gallery
  const referenceImagesRef = useRef<ReferenceImageFile[]>(referenceImages)
  referenceImagesRef.current = referenceImages
  const maskImageRef = useRef<ReferenceImageFile | null>(maskImage)
  maskImageRef.current = maskImage
  const modelRef = useRef(model)
  modelRef.current = model

  // Load user's saved API keys when signed in
  const { data: userKeysRes, isLoading: isLoadingUserKeys } = useQuery({
    queryKey: ['image-studio', 'user-keys', user?.id],
    queryFn: () => getApiKeys({ p: 1, size: 100 }),
    enabled: isSignedIn,
    staleTime: 30_000,
    retry: 1,
  })
  const userKeys = userKeysRes?.data?.items ?? []

  // Load site pricing catalog when available (silently ignored on 401 so
  // unauthenticated visitors with an API key are never redirected to sign-in).
  const { data: pricingData } = useQuery({
    queryKey: ['image-studio', 'pricing', isSignedIn],
    queryFn: fetchOptionalPricing,
    enabled: isSignedIn,
    staleTime: 5 * 60_000,
    retry: 0,
  })

  const pricingByModelName = useMemo(() => {
    const map = new Map<string, PricingModel>()
    for (const item of pricingData?.data ?? []) {
      map.set(item.model_name, item)
    }
    return map
  }, [pricingData])

  // Unified model list: prefers models returned for the active API key,
  // falling back to site catalog preview before a key is verified.
  const models: ImageModelItem[] = useMemo(() => {
    if (keyModels !== null) {
      const seen = new Set<string>()
      const list: ImageModelItem[] = []
      for (const entry of keyModels) {
        if (!entry.id || seen.has(entry.id)) continue
        seen.add(entry.id)
        const meta = pricingByModelName.get(entry.id)
        const endpoints =
          entry.supported_endpoint_types &&
          entry.supported_endpoint_types.length > 0
            ? entry.supported_endpoint_types
            : (meta?.supported_endpoint_types ?? [])
        list.push({
          id: entry.id,
          ownedBy: entry.owned_by,
          vendorName: meta?.vendor_name,
          vendorIcon: meta?.vendor_icon || meta?.icon,
          description: meta?.description,
          supportedEndpointTypes: endpoints,
          isImageModel: isLikelyImageModel(entry.id, endpoints),
          priceLabel: meta ? formatPricingBadge(meta) : undefined,
        })
      }
      return list.sort((a, b) => {
        if (a.isImageModel !== b.isImageModel) return a.isImageModel ? -1 : 1
        return a.id.localeCompare(b.id)
      })
    }

    const catalogList: ImageModelItem[] = []
    for (const meta of pricingData?.data ?? []) {
      const endpoints = meta.supported_endpoint_types ?? []
      const isImg = isLikelyImageModel(meta.model_name, endpoints)
      catalogList.push({
        id: meta.model_name,
        vendorName: meta.vendor_name,
        vendorIcon: meta.vendor_icon || meta.icon,
        description: meta.description,
        supportedEndpointTypes: endpoints,
        isImageModel: isImg,
        priceLabel: formatPricingBadge(meta),
      })
    }
    return catalogList
  }, [keyModels, pricingByModelName, pricingData])

  const verifiedImageModelCount = useMemo(() => {
    if (keyModels === null) return null
    return models.filter((item) => item.isImageModel).length
  }, [keyModels, models])

  const applyModelSelection = useCallback(
    (nextModel: string) => {
      setModel(nextModel)
      const family = detectImageModelFamily(nextModel)
      if (family === 'dall-e-2' || family === 'dall-e-3') {
        setCustomSize('')
      }
      const reconciled = reconcileParamsForModel(nextModel, {
        size,
        quality,
        n: count,
      })
      setSize(reconciled.size)
      setQuality(reconciled.quality)
      setCount(reconciled.n)
    },
    [count, quality, size]
  )

  // Auto-select first image model from catalog on initial load if none chosen yet
  useEffect(() => {
    if (model || models.length === 0) return
    const firstImageModel = models.find((item) => item.isImageModel)
    if (firstImageModel) {
      applyModelSelection(firstImageModel.id)
    }
  }, [applyModelSelection, model, models])

  // Abort pending requests and release object URLs on unmount
  useEffect(() => {
    return () => {
      verifyAbortRef.current?.abort()
      generateAbortRef.current?.abort()
      historyAbortRef.current?.abort()
      for (const item of referenceImagesRef.current) {
        URL.revokeObjectURL(item.previewUrl)
      }
      if (maskImageRef.current) {
        URL.revokeObjectURL(maskImageRef.current.previewUrl)
      }
    }
  }, [])

  // Restore 24-hour server-persisted gallery when signed in, or after an
  // unauthenticated user verifies an API key.
  useEffect(() => {
    const cleanedKey = normalizeApiKey(apiKey)
    const canFetchWithKey = !isSignedIn && keyModels !== null && cleanedKey.length > 0
    if (!isSignedIn && !canFetchWithKey) {
      return
    }

    historyAbortRef.current?.abort()
    const controller = new AbortController()
    historyAbortRef.current = controller

    void fetchImageStudioHistory(
      { isSignedIn, apiKey: cleanedKey },
      controller.signal
    ).then((serverItems) => {
      if (controller.signal.aborted) return
      const now = Date.now()
      const activeServerItems = serverItems.filter(
        (item) => !item.expiresAt || item.expiresAt > now
      )
      setGallery((prev) => {
        const unsavedLocal = prev.filter((item) => !item.persisted)
        const seenIds = new Set(unsavedLocal.map((item) => item.id))
        const merged = [...unsavedLocal]
        for (const item of activeServerItems) {
          if (seenIds.has(item.id)) continue
          seenIds.add(item.id)
          merged.push(item)
        }
        return merged.sort((a, b) => b.createdAt - a.createdAt)
      })
    })

    return () => {
      controller.abort()
    }
  }, [apiKey, isSignedIn, keyModels, user?.id])

  // Elapsed timer while generating
  useEffect(() => {
    if (!isGenerating) {
      setElapsedSeconds(0)
      return
    }
    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      setElapsedSeconds(
        Math.max(1, Math.floor((Date.now() - startedAt) / 1000))
      )
    }, 500)
    return () => window.clearInterval(timer)
  }, [isGenerating])

  const verifyAndLoadModels = useCallback(
    async (rawKey: string) => {
      const cleaned = normalizeApiKey(rawKey)
      verifyAbortRef.current?.abort()

      if (!cleaned) {
        setKeyModels(null)
        setVerifyError(null)
        setIsVerifyingKey(false)
        return
      }

      const controller = new AbortController()
      verifyAbortRef.current = controller
      setIsVerifyingKey(true)
      setVerifyError(null)

      try {
        const fetched = await fetchModelsByApiKey(cleaned, controller.signal)
        if (controller.signal.aborted) return
        setKeyModels(fetched)

        const imageCandidates = fetched.filter((entry) =>
          isLikelyImageModel(entry.id, entry.supported_endpoint_types)
        )
        const currentModel = modelRef.current.trim()
        const currentStillAvailable =
          currentModel !== '' &&
          fetched.some((entry) => entry.id === currentModel)

        if (!currentStillAvailable && imageCandidates.length > 0) {
          const next = imageCandidates[0].id
          setModel(next)
          setSize(
            (prevSize) =>
              reconcileParamsForModel(next, {
                size: prevSize,
                quality,
                n: count,
              }).size
          )
          setQuality(
            (prevQuality) =>
              reconcileParamsForModel(next, {
                size,
                quality: prevQuality,
                n: count,
              }).quality
          )
          setCount(
            (prevCount) =>
              reconcileParamsForModel(next, {
                size,
                quality,
                n: prevCount,
              }).n
          )
        }
      } catch (err) {
        if (controller.signal.aborted) return
        setKeyModels(null)
        const message =
          err instanceof Error
            ? err.message
            : t('Failed to verify API key and load models')
        setVerifyError(message)
      } finally {
        if (!controller.signal.aborted) {
          setIsVerifyingKey(false)
        }
      }
    },
    [count, quality, size, t]
  )

  const handleManualApiKeyChange = (value: string) => {
    setApiKey(value)
    setSelectedTokenId('')
    setVerifyError(null)
    if (!value.trim()) {
      verifyAbortRef.current?.abort()
      setKeyModels(null)
    }
  }

  // Auto-verify manually pasted sk-... keys after a brief debounce
  useEffect(() => {
    if (selectedTokenId) return
    const cleaned = normalizeApiKey(apiKey)
    if (!cleaned.startsWith('sk-') || cleaned.length < 12) return

    const timer = window.setTimeout(() => {
      void verifyAndLoadModels(cleaned)
    }, 550)
    return () => window.clearTimeout(timer)
  }, [apiKey, selectedTokenId, verifyAndLoadModels])

  const handleSelectUserToken = async (tokenIdStr: string) => {
    const tokenId = Number(tokenIdStr)
    if (!Number.isFinite(tokenId)) return

    setSelectedTokenId(tokenIdStr)
    setResolvingTokenId(tokenId)
    setVerifyError(null)

    try {
      const res = await fetchTokenKey(tokenId)
      if (!res.success || !res.data?.key) {
        toast.error(res.message || t('Failed to load selected API key'))
        return
      }
      const fullKey = ensureSkPrefix(res.data.key)
      setApiKey(fullKey)
      await verifyAndLoadModels(fullKey)
    } catch {
      toast.error(t('Failed to load selected API key'))
    } finally {
      setResolvingTokenId(null)
    }
  }

  const handleAddReferenceImages = useCallback(
    (incomingFiles: File[]) => {
      if (incomingFiles.length === 0) return
      const existingSizes = referenceImagesRef.current.map((item) => ({
        size: item.sizeBytes,
      }))
      const { accepted, errors } = validateReferenceImageAdditions(
        existingSizes,
        incomingFiles
      )

      if (errors.includes('unsupported_type')) {
        toast.error(t('Only PNG, JPEG, and WebP images are supported.'))
      }
      if (errors.includes('file_too_large')) {
        toast.error(t('Each reference image must be 10 MB or smaller.'))
      }
      if (errors.includes('too_many_files')) {
        toast.error(t('You can upload at most 10 reference images.'))
      }
      if (errors.includes('total_too_large')) {
        toast.error(t('Total uploaded image size must not exceed 64 MB.'))
      }

      if (accepted.length === 0) return

      const created: ReferenceImageFile[] = accepted.map((file) => ({
        id: nanoid(),
        file,
        previewUrl: URL.createObjectURL(file),
        name: file.name || 'image.png',
        sizeBytes: file.size,
      }))
      setReferenceImages((prev) => [...prev, ...created])
    },
    [t]
  )

  const handleRemoveReferenceImage = useCallback((id: string) => {
    setReferenceImages((prev) => {
      const target = prev.find((item) => item.id === id)
      if (target) URL.revokeObjectURL(target.previewUrl)
      return prev.filter((item) => item.id !== id)
    })
  }, [])

  const handleClearReferenceImages = useCallback(() => {
    setReferenceImages((prev) => {
      for (const item of prev) {
        URL.revokeObjectURL(item.previewUrl)
      }
      return []
    })
  }, [])

  const handleSetMaskImage = useCallback(
    (file: File | null) => {
      if (!file) {
        setMaskImage((prev) => {
          if (prev) URL.revokeObjectURL(prev.previewUrl)
          return null
        })
        return
      }

      const isPng =
        file.type.toLowerCase() === 'image/png' || /\.png$/i.test(file.name)
      if (!isPng) {
        toast.error(t('Mask image must be a PNG file.'))
        return
      }
      if (file.size > MAX_EDIT_SINGLE_IMAGE_BYTES) {
        toast.error(t('Mask image must be 10 MB or smaller.'))
        return
      }

      setMaskImage((prev) => {
        if (prev) URL.revokeObjectURL(prev.previewUrl)
        return {
          id: nanoid(),
          file,
          previewUrl: URL.createObjectURL(file),
          name: file.name || 'mask.png',
          sizeBytes: file.size,
        }
      })
    },
    [t]
  )

  const handleEditFromResult = useCallback(
    async (item: GeneratedImageItem) => {
      try {
        const filename = formatDownloadFilename(
          item.model,
          item.mimeType,
          item.createdAt
        )
        const file = await imageSrcToFile(item.src, filename, item.mimeType)
        setMode('edit')
        handleAddReferenceImages([file])
        toast.success(t('Added to reference images for editing'))
        if (typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'smooth' })
        }
      } catch {
        toast.error(
          t(
            'Could not load this image for editing. Please download and upload it manually.'
          )
        )
      }
    },
    [handleAddReferenceImages, t]
  )

  const handleGenerate = async () => {
    const cleanedKey = normalizeApiKey(apiKey)
    if (!cleanedKey) {
      const msg = t('Please select or enter an API key first.')
      setGenerationError(msg)
      toast.error(msg)
      return
    }
    if (!model.trim()) {
      const msg = t('Please select or enter an image model.')
      setGenerationError(msg)
      toast.error(msg)
      return
    }
    if (mode === 'edit' && referenceImages.length === 0) {
      const msg = t('Please upload at least one reference image to edit.')
      setGenerationError(msg)
      toast.error(msg)
      return
    }
    if (!prompt.trim()) {
      const msg = t('Please enter a prompt describing your image.')
      setGenerationError(msg)
      toast.error(msg)
      return
    }
    if (!isValidCustomSize(customSize)) {
      const msg = t('Custom size format is invalid.')
      setGenerationError(msg)
      toast.error(msg)
      return
    }

    generateAbortRef.current?.abort()
    const controller = new AbortController()
    generateAbortRef.current = controller

    setIsGenerating(true)
    setGenerationError(null)
    const startedAt = Date.now()
    const currentMode = mode
    const refCount = referenceImages.length
    const submittedPrompt = prompt

    const generationParams = {
      model,
      prompt: submittedPrompt,
      size,
      customSize,
      quality,
      n: count,
      outputFormat,
      background,
      style,
    }
    const payload = buildImageGenerationPayload(generationParams)
    setPrompt('')

    try {
      const response =
        currentMode === 'edit'
          ? await editImagesWithApiKey(
              cleanedKey,
              buildImageEditFormData(
                generationParams,
                referenceImages.map((item) => item.file),
                maskImage?.file
              ),
              controller.signal
            )
          : await generateImagesWithApiKey(
              cleanedKey,
              payload,
              controller.signal
            )
      if (controller.signal.aborted) return

      const durationMs = Date.now() - startedAt
      const createdAt = Date.now()
      const responseFormat = response.output_format || payload.output_format
      const rawItems = Array.isArray(response.data) ? response.data : []

      const createdImages: GeneratedImageItem[] = []
      for (const rawItem of rawItems) {
        const resolved = resolveImageDataSrc(rawItem, responseFormat)
        if (!resolved) continue
        createdImages.push({
          id: nanoid(),
          mode: currentMode,
          referenceCount: currentMode === 'edit' ? refCount : undefined,
          src: resolved.src,
          mimeType: resolved.mimeType,
          prompt: payload.prompt,
          revisedPrompt: rawItem.revised_prompt,
          model: payload.model,
          size: response.size || payload.size || 'auto',
          quality:
            (response.quality as ImageQualityValue | undefined) ||
            (payload.quality as ImageQualityValue | undefined) ||
            quality,
          outputFormat: responseFormat,
          background: response.background || payload.background,
          style: payload.style,
          durationMs,
          createdAt,
        })
      }

      if (createdImages.length === 0) {
        const emptyMsg = t(
          'The model returned no image data. Please try adjusting your prompt or parameters.'
        )
        setGenerationError(emptyMsg)
        setPrompt((current) => (current === '' ? submittedPrompt : current))
        toast.error(emptyMsg)
        return
      }

      setGallery((prev) => [...createdImages, ...prev])
      toast.success(
        t('Generated {{count}} image(s)', { count: createdImages.length })
      )

      // Persist generated images on server for 24 hours in the background so
      // refreshing the page restores the gallery.
      const persistAuth = { isSignedIn, apiKey: cleanedKey }
      const batchStartedAt = Date.now()
      void Promise.all(
        createdImages.map(async (localItem) => {
          const saved = await saveImageStudioImage(persistAuth, localItem)
          if (!saved) return

          // If the user already deleted or cleared this item while uploading,
          // remove the newly saved server copy instead of re-inserting it.
          if (
            deletedLocalIdsRef.current.has(localItem.id) ||
            clearedAtRef.current >= batchStartedAt
          ) {
            deletedLocalIdsRef.current.delete(localItem.id)
            void deleteImageStudioImage(persistAuth, saved.id)
            return
          }

          setGallery((prev) =>
            prev.map((item) => (item.id === localItem.id ? saved : item))
          )
          setPreviewItem((prev) =>
            prev?.id === localItem.id ? saved : prev
          )
        })
      )
    } catch (err) {
      if (controller.signal.aborted) {
        setPrompt((current) => (current === '' ? submittedPrompt : current))
        toast.info(t('Image generation cancelled'))
        return
      }
      const message =
        err instanceof ImageStudioApiError || err instanceof Error
          ? err.message
          : t('Image generation failed')
      setGenerationError(message)
      setPrompt((current) => (current === '' ? submittedPrompt : current))
      toast.error(message)
    } finally {
      if (!controller.signal.aborted) {
        setIsGenerating(false)
      }
    }
  }

  const handleCancelGenerate = () => {
    generateAbortRef.current?.abort()
    setIsGenerating(false)
  }

  const handleCopyPrompt = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(t('Prompt copied'))
    } catch {
      toast.error(t('Failed to copy prompt'))
    }
  }

  const handleDownloadImage = async (item: GeneratedImageItem) => {
    const filename = formatDownloadFilename(
      item.model,
      item.mimeType,
      item.createdAt
    )
    await downloadImageFile(item.src, filename)
  }

  const handleReuseParams = (item: GeneratedImageItem) => {
    setPrompt(item.prompt)
    setModel(item.model)

    const sizeOptions = getSizeOptionsForModel(item.model)
    const normalizedItemSize = sanitizeSizeInput(item.size)
    if (sizeOptions.some((opt) => opt.value === normalizedItemSize)) {
      setSize(normalizedItemSize)
      setCustomSize('')
    } else if (normalizedItemSize && normalizedItemSize !== 'auto') {
      setCustomSize(normalizedItemSize)
    } else {
      setSize('auto')
      setCustomSize('')
    }

    const reconciled = reconcileParamsForModel(item.model, {
      size: normalizedItemSize || 'auto',
      quality: item.quality,
      n: count,
    })
    setQuality(reconciled.quality)
    setCount(reconciled.n)

    if (
      item.outputFormat === 'png' ||
      item.outputFormat === 'jpeg' ||
      item.outputFormat === 'webp'
    ) {
      setOutputFormat(item.outputFormat)
    } else {
      setOutputFormat('auto')
    }
    if (
      item.background === 'auto' ||
      item.background === 'opaque' ||
      item.background === 'transparent'
    ) {
      setBackground(item.background)
    } else {
      setBackground('auto')
    }
    if (item.style === 'vivid' || item.style === 'natural') {
      setStyle(item.style)
    } else {
      setStyle('auto')
    }

    toast.success(t('Parameters restored to composer'))
  }

  const handleDeleteItem = (id: string) => {
    const target = galleryRef.current.find((item) => item.id === id)
    if (!target?.persisted) {
      deletedLocalIdsRef.current.add(id)
    }
    setGallery((prev) => prev.filter((item) => item.id !== id))
    if (previewItem?.id === id) {
      setPreviewItem(null)
    }
    if (target?.persisted) {
      void deleteImageStudioImage(
        { isSignedIn, apiKey: normalizeApiKey(apiKey) },
        id
      ).then((ok) => {
        if (!ok) {
          toast.error(t('Failed to delete image from server'))
        }
      })
    }
  }

  const handleClearGallery = () => {
    const hadPersisted = galleryRef.current.some((item) => item.persisted)
    clearedAtRef.current = Date.now()
    setGallery([])
    setPreviewItem(null)
    if (hadPersisted || isSignedIn || normalizeApiKey(apiKey).length > 0) {
      void clearImageStudioHistory({
        isSignedIn,
        apiKey: normalizeApiKey(apiKey),
      }).then((ok) => {
        if (!ok && hadPersisted) {
          toast.error(t('Failed to clear gallery on server'))
        }
      })
    }
  }

  const effectiveSize = sanitizeSizeInput(customSize || size) || 'auto'

  const canSubmit =
    normalizeApiKey(apiKey).length > 0 &&
    model.trim().length > 0 &&
    prompt.trim().length > 0 &&
    isValidCustomSize(customSize) &&
    (mode !== 'edit' || referenceImages.length > 0)

  return (
    <PublicLayout showMainContainer={false}>
      <PageTransition className='min-h-full'>
        {/* Centered Apple Hero Stage matching Model Square & Channel Status */}
        <section className='border-b border-black/[0.05] bg-white px-4 pt-10 pb-8 sm:px-6 sm:pt-12 sm:pb-9 dark:border-white/[0.08] dark:bg-black'>
          <div className='mx-auto flex max-w-3xl flex-col items-center text-center'>
            <h1 className='text-foreground text-[clamp(2rem,4vw,2.75rem)] leading-[1.08] font-semibold tracking-[-0.035em]'>
              {t('Image Square')}
            </h1>
            <p className='text-muted-foreground mt-3 max-w-2xl text-[15px] leading-relaxed text-balance sm:text-[16px]'>
              {t(
                'Generate images directly with your own API key. Customize aspect ratio, pixel size, and output quality in one studio.'
              )}
            </p>
          </div>
        </section>

        {/* Centered Studio Canvas + Full-Width Creation Gallery */}
        <main className='mx-auto w-full max-w-6xl space-y-8 px-4 py-8 sm:px-6 sm:py-10'>
          <div className='mx-auto w-full max-w-4xl space-y-4'>
            <PromptComposer
              mode={mode}
              onModeChange={setMode}
              referenceImages={referenceImages}
              maskImage={maskImage}
              onAddReferenceImages={handleAddReferenceImages}
              onRemoveReferenceImage={handleRemoveReferenceImage}
              onClearReferenceImages={handleClearReferenceImages}
              onSetMaskImage={handleSetMaskImage}
              prompt={prompt}
              onPromptChange={setPrompt}
              onSubmit={() => void handleGenerate()}
              onCancel={handleCancelGenerate}
              isGenerating={isGenerating}
              canSubmit={canSubmit}
              headerRight={
                <ApiKeySelector
                  apiKey={apiKey}
                  onApiKeyChange={handleManualApiKeyChange}
                  onVerifyKey={() => void verifyAndLoadModels(apiKey)}
                  isVerifying={isVerifyingKey}
                  verifiedModelCount={verifiedImageModelCount}
                  verifyError={verifyError}
                  isSignedIn={isSignedIn}
                  userKeys={userKeys}
                  isLoadingUserKeys={isLoadingUserKeys}
                  selectedTokenId={selectedTokenId}
                  resolvingTokenId={resolvingTokenId}
                  onSelectUserToken={(id) => void handleSelectUserToken(id)}
                  disabled={isGenerating}
                />
              }
              controlsDock={
                <StudioControls
                  models={models}
                  showAllModels={showAllModels}
                  onShowAllModelsChange={setShowAllModels}
                  model={model}
                  onModelChange={applyModelSelection}
                  size={size}
                  onSizeChange={setSize}
                  customSize={customSize}
                  onCustomSizeChange={setCustomSize}
                  quality={quality}
                  onQualityChange={setQuality}
                  count={count}
                  onCountChange={setCount}
                  outputFormat={outputFormat}
                  onOutputFormatChange={setOutputFormat}
                  background={background}
                  onBackgroundChange={setBackground}
                  style={style}
                  onStyleChange={setStyle}
                  disabled={isGenerating}
                />
              }
            />

            {generationError && (
              <div
                role='alert'
                className='bg-card text-destructive flex items-start justify-between gap-3 rounded-[20px] px-4 py-3.5 text-sm ring-1 ring-red-500/25'
              >
                <div className='flex items-start gap-2.5'>
                  <AlertCircle
                    className='mt-0.5 size-4 shrink-0'
                    aria-hidden='true'
                  />
                  <p className='leading-relaxed break-words'>
                    {generationError}
                  </p>
                </div>
                <Button
                  type='button'
                  variant='ghost'
                  size='icon-sm'
                  onClick={() => setGenerationError(null)}
                  aria-label={t('Dismiss error')}
                  className='text-destructive hover:text-destructive/80 size-7 shrink-0 rounded-full'
                >
                  <X className='size-3.5' aria-hidden='true' />
                </Button>
              </div>
            )}
          </div>

          <ImageGallery
            items={gallery}
            isGenerating={isGenerating}
            pendingCount={count}
            pendingSize={effectiveSize}
            elapsedSeconds={elapsedSeconds}
            onPreview={setPreviewItem}
            onDownload={(item) => void handleDownloadImage(item)}
            onCopyPrompt={(text) => void handleCopyPrompt(text)}
            onReuseParams={handleReuseParams}
            onEditFromResult={(item) => void handleEditFromResult(item)}
            onDeleteItem={handleDeleteItem}
            onClearAll={handleClearGallery}
          />
        </main>

        <ImagePreviewDialog
          item={previewItem}
          onOpenChange={(open) => {
            if (!open) setPreviewItem(null)
          }}
          onDownload={(item) => void handleDownloadImage(item)}
          onCopyPrompt={(text) => void handleCopyPrompt(text)}
          onReuseParams={handleReuseParams}
          onEditFromResult={(item) => void handleEditFromResult(item)}
        />
      </PageTransition>
    </PublicLayout>
  )
}
