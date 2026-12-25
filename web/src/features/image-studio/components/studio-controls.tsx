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
  Box,
  Check,
  ChevronDown,
  Layers,
  Maximize2,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { getLobeIcon } from '@/lib/lobe-icon'
import { cn } from '@/lib/utils'

import {
  BACKGROUND_OPTIONS,
  EXTENDED_SIZE_CHIPS,
  IMAGE_COUNT_OPTIONS,
  OUTPUT_FORMAT_OPTIONS,
  STYLE_OPTIONS,
} from '../constants'
import {
  detectImageModelFamily,
  getMaxImageCountForModel,
  getQualityOptionsForModel,
  getSizeOptionsForModel,
  isValidCustomSize,
  sanitizeSizeInput,
  supportsAdvancedGptImageOptions,
  supportsDalle3StyleOption,
} from '../lib/presets'
import type {
  ImageBackgroundValue,
  ImageModelItem,
  ImageOutputFormat,
  ImageQualityValue,
  ImageSizeOption,
  ImageStyleValue,
} from '../types'

export interface StudioControlsProps {
  models: ImageModelItem[]
  showAllModels: boolean
  onShowAllModelsChange: (checked: boolean) => void
  model: string
  onModelChange: (model: string) => void
  size: string
  onSizeChange: (size: string) => void
  customSize: string
  onCustomSizeChange: (size: string) => void
  quality: ImageQualityValue
  onQualityChange: (quality: ImageQualityValue) => void
  count: number
  onCountChange: (count: number) => void
  outputFormat: ImageOutputFormat
  onOutputFormatChange: (format: ImageOutputFormat) => void
  background: ImageBackgroundValue
  onBackgroundChange: (bg: ImageBackgroundValue) => void
  style: ImageStyleValue
  onStyleChange: (style: ImageStyleValue) => void
  disabled?: boolean
}

function RatioPreviewGlyph(props: {
  option: ImageSizeOption
  active: boolean
  compact?: boolean
}) {
  if (props.option.isAuto) {
    return (
      <span
        className={cn(
          'flex items-center justify-center',
          props.compact ? 'size-4' : 'size-5'
        )}
      >
        <Sparkles
          aria-hidden='true'
          className={cn(
            props.compact ? 'size-3.5' : 'size-4',
            props.active ? 'text-primary' : 'text-muted-foreground'
          )}
        />
      </span>
    )
  }

  const parts = props.option.aspectRatio.split('/').map((n) => Number(n.trim()))
  const w = parts[0] || 1
  const h = parts[1] || 1
  const maxDim = props.compact ? 14 : 18
  const boxW = w >= h ? maxDim : Math.max(7, Math.round((w / h) * maxDim))
  const boxH = h >= w ? maxDim : Math.max(7, Math.round((h / w) * maxDim))

  return (
    <span
      className={cn(
        'flex items-center justify-center',
        props.compact ? 'size-4' : 'size-5'
      )}
    >
      <span
        aria-hidden='true'
        style={{ width: `${boxW}px`, height: `${boxH}px` }}
        className={cn(
          'rounded-[3px] border-[1.5px] transition-colors',
          props.active
            ? 'border-primary bg-primary/15'
            : 'border-muted-foreground/55 bg-muted/40'
        )}
      />
    </span>
  )
}

const pillTriggerClass =
  'inline-flex h-8.5 items-center gap-1.5 rounded-full bg-background/90 px-3 text-xs font-medium text-foreground ring-1 ring-black/[0.07] transition-colors hover:bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white/[0.06] dark:ring-white/[0.1] dark:hover:bg-white/[0.12]'

export function StudioControls(props: StudioControlsProps) {
  const { t } = useTranslation()
  const [modelOpen, setModelOpen] = useState(false)
  const [sizeOpen, setSizeOpen] = useState(false)
  const [qualityOpen, setQualityOpen] = useState(false)
  const [countOpen, setCountOpen] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)

  const visibleModels = props.showAllModels
    ? props.models
    : props.models.filter((item) => item.isImageModel)

  const selectedModelMeta = props.models.find((item) => item.id === props.model)
  const sizeOptions = getSizeOptionsForModel(props.model)
  const qualityOptions = getQualityOptionsForModel(props.model)
  const maxCount = getMaxImageCountForModel(props.model)
  const showGptAdvanced = supportsAdvancedGptImageOptions(props.model)
  const showDalleStyle = supportsDalle3StyleOption(props.model)
  const modelFamily = detectImageModelFamily(props.model)
  const customSizeInvalid = !isValidCustomSize(props.customSize)
  const hasCustomSize = props.customSize.trim().length > 0

  const activeSizeOption = sizeOptions.find((opt) => opt.value === props.size)
  let sizeTriggerLabel = props.size
  if (hasCustomSize) {
    sizeTriggerLabel = sanitizeSizeInput(props.customSize)
  } else if (activeSizeOption) {
    sizeTriggerLabel = activeSizeOption.ratioLabelKey
      ? t(activeSizeOption.ratioLabelKey)
      : activeSizeOption.ratioLabel
  }

  const activeQualityOption = qualityOptions.find(
    (opt) => opt.value === props.quality
  )
  const hasAdvancedOverride =
    (showGptAdvanced &&
      (props.outputFormat !== 'auto' || props.background !== 'auto')) ||
    (showDalleStyle && props.style !== 'auto')

  const showAdvancedButton = showGptAdvanced || showDalleStyle

  return (
    <div className='flex flex-wrap items-center gap-2'>
      {/* Model Pill */}
      <Popover open={modelOpen} onOpenChange={setModelOpen}>
        <PopoverTrigger
          render={
            <button
              type='button'
              disabled={props.disabled}
              aria-label={t('Select image model')}
              className={cn(pillTriggerClass, 'max-w-[220px]')}
            />
          }
        >
          {selectedModelMeta?.vendorIcon ? (
            <span className='shrink-0' aria-hidden='true'>
              {getLobeIcon(selectedModelMeta.vendorIcon, 15)}
            </span>
          ) : (
            <Box
              className='text-muted-foreground size-3.5 shrink-0'
              aria-hidden='true'
            />
          )}
          <span className='truncate'>
            {props.model || t('Choose an image model')}
          </span>
          <ChevronDown
            className='text-muted-foreground size-3.5 shrink-0'
            aria-hidden='true'
          />
        </PopoverTrigger>

        <PopoverContent
          align='start'
          sideOffset={8}
          className='w-[310px] max-w-[calc(100vw-2rem)] space-y-3 rounded-2xl p-3.5 shadow-xl'
        >
          <div className='flex items-center justify-between gap-2'>
            <span className='text-foreground text-xs font-semibold'>
              {t('Image Model')}
            </span>
            {props.models.length > 0 && (
              <label className='text-muted-foreground flex cursor-pointer items-center gap-1.5 text-[11px]'>
                <span>{t('Show all models')}</span>
                <Switch
                  checked={props.showAllModels}
                  onCheckedChange={props.onShowAllModelsChange}
                  disabled={props.disabled}
                  aria-label={t('Show all models')}
                  className='scale-75'
                />
              </label>
            )}
          </div>

          {visibleModels.length > 0 && (
            <div className='max-h-56 space-y-1 overflow-y-auto pr-0.5'>
              {visibleModels.map((item) => {
                const isSelected = item.id === props.model
                return (
                  <button
                    key={item.id}
                    type='button'
                    onClick={() => {
                      props.onModelChange(item.id)
                      setModelOpen(false)
                    }}
                    className={cn(
                      'flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors',
                      isSelected
                        ? 'bg-primary/10 text-foreground font-semibold'
                        : 'text-foreground/85 hover:bg-muted'
                    )}
                  >
                    {item.vendorIcon && (
                      <span className='shrink-0' aria-hidden='true'>
                        {getLobeIcon(item.vendorIcon, 16)}
                      </span>
                    )}
                    <span className='min-w-0 flex-1 truncate font-mono text-[12px]'>
                      {item.id}
                    </span>
                    {item.priceLabel && (
                      <span className='text-muted-foreground shrink-0 text-[11px] tabular-nums'>
                        {item.priceLabel}
                      </span>
                    )}
                    {isSelected && (
                      <Check
                        className='text-primary size-3.5 shrink-0'
                        aria-hidden='true'
                      />
                    )}
                  </button>
                )
              })}
            </div>
          )}

          <div className='border-border/60 space-y-1.5 border-t pt-2.5'>
            <Label
              htmlFor='image-studio-model-input'
              className='text-muted-foreground text-[11px]'
            >
              {t('Or type a model ID (e.g. gpt-image-1)')}
            </Label>
            <Input
              id='image-studio-model-input'
              value={props.model}
              onChange={(event) => props.onModelChange(event.target.value)}
              placeholder='gpt-image-2'
              disabled={props.disabled}
              className='h-8.5 rounded-xl font-mono text-xs'
            />
          </div>
        </PopoverContent>
      </Popover>

      {/* Aspect Ratio & Size Pill */}
      <Popover open={sizeOpen} onOpenChange={setSizeOpen}>
        <PopoverTrigger
          render={
            <button
              type='button'
              disabled={props.disabled}
              aria-label={t('Aspect Ratio & Size')}
              className={pillTriggerClass}
            />
          }
        >
          {activeSizeOption && !hasCustomSize ? (
            <RatioPreviewGlyph option={activeSizeOption} active compact />
          ) : (
            <Maximize2
              className='text-primary size-3.5 shrink-0'
              aria-hidden='true'
            />
          )}
          <span className='tabular-nums'>{sizeTriggerLabel}</span>
          <ChevronDown
            className='text-muted-foreground size-3.5 shrink-0'
            aria-hidden='true'
          />
        </PopoverTrigger>

        <PopoverContent
          align='start'
          sideOffset={8}
          className='w-[336px] max-w-[calc(100vw-2rem)] space-y-3 rounded-2xl p-3.5 shadow-xl'
        >
          <div className='flex items-center justify-between gap-2'>
            <span
              id='image-studio-size-label'
              className='text-foreground text-xs font-semibold'
            >
              {t('Aspect Ratio & Size')}
            </span>
            {hasCustomSize && (
              <span className='bg-primary/10 text-primary rounded-full px-2 py-0.5 text-[10px] font-medium'>
                {t('Custom active')}
              </span>
            )}
          </div>

          <div
            role='radiogroup'
            aria-labelledby='image-studio-size-label'
            className={cn(
              'grid gap-1.5',
              sizeOptions.length <= 3 ? 'grid-cols-3' : 'grid-cols-4'
            )}
          >
            {sizeOptions.map((option) => {
              const isSelected = !hasCustomSize && props.size === option.value
              const ratioText = option.ratioLabelKey
                ? t(option.ratioLabelKey)
                : option.ratioLabel
              const sizeText = option.sizeLabelKey
                ? t(option.sizeLabelKey)
                : option.sizeLabel

              return (
                <button
                  key={option.value}
                  type='button'
                  role='radio'
                  aria-checked={isSelected}
                  disabled={props.disabled}
                  onClick={() => {
                    props.onCustomSizeChange('')
                    props.onSizeChange(option.value)
                    setSizeOpen(false)
                  }}
                  className={cn(
                    'flex flex-col items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-center transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    isSelected
                      ? 'bg-primary/[0.09] text-foreground ring-primary/60 ring-[1.5px] dark:bg-primary/[0.16]'
                      : 'bg-muted/45 text-foreground/85 hover:bg-muted/85 ring-1 ring-black/[0.05] dark:ring-white/[0.06]'
                  )}
                >
                  <RatioPreviewGlyph option={option} active={isSelected} />
                  <span className='text-[11px] leading-tight font-semibold'>
                    {ratioText}
                  </span>
                  <span className='text-muted-foreground text-[9.5px] leading-tight tabular-nums'>
                    {sizeText}
                  </span>
                </button>
              )
            })}
          </div>

          {modelFamily !== 'dall-e-2' && modelFamily !== 'dall-e-3' && (
            <div className='border-border/60 space-y-2 border-t pt-2.5'>
              <Label
                htmlFor='image-studio-custom-size'
                className='text-muted-foreground text-[11px]'
              >
                {t('Custom Size Override')}
              </Label>
              <Input
                id='image-studio-custom-size'
                value={props.customSize}
                onChange={(event) =>
                  props.onCustomSizeChange(event.target.value)
                }
                placeholder={t('e.g. 1792x1024 or 16:9')}
                disabled={props.disabled}
                aria-invalid={customSizeInvalid}
                className='h-8.5 rounded-xl font-mono text-xs'
              />
              {modelFamily === 'gpt-image' && (
                <div className='flex flex-wrap gap-1'>
                  {EXTENDED_SIZE_CHIPS.map((chip) => (
                    <button
                      key={chip.value}
                      type='button'
                      disabled={props.disabled}
                      onClick={() => {
                        props.onCustomSizeChange(chip.value)
                        setSizeOpen(false)
                      }}
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors',
                        props.customSize === chip.value
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-muted text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {chip.ratioLabel} ({chip.sizeLabel})
                    </button>
                  ))}
                </div>
              )}
              {customSizeInvalid && (
                <p role='alert' className='text-destructive text-[11px]'>
                  {t('Use WxH (e.g. 1024x1024) or ratio (e.g. 16:9)')}
                </p>
              )}
            </div>
          )}
        </PopoverContent>
      </Popover>

      {/* Quality Pill */}
      {qualityOptions.length > 0 ? (
        <Popover open={qualityOpen} onOpenChange={setQualityOpen}>
          <PopoverTrigger
            render={
              <button
                type='button'
                disabled={props.disabled}
                aria-label={t('Image Quality')}
                className={pillTriggerClass}
              />
            }
          >
            <Sparkles
              className='text-primary size-3.5 shrink-0'
              aria-hidden='true'
            />
            <span>
              {activeQualityOption
                ? t(activeQualityOption.labelKey)
                : t('Quality')}
            </span>
            <ChevronDown
              className='text-muted-foreground size-3.5 shrink-0'
              aria-hidden='true'
            />
          </PopoverTrigger>

          <PopoverContent
            align='start'
            sideOffset={8}
            className='w-[260px] space-y-1.5 rounded-2xl p-2.5 shadow-xl'
          >
            <p
              id='image-studio-quality-label'
              className='text-muted-foreground px-2 pt-0.5 pb-1 text-[11px] font-semibold'
            >
              {t('Image Quality')}
            </p>
            <div
              role='radiogroup'
              aria-labelledby='image-studio-quality-label'
              className='space-y-1'
            >
              {qualityOptions.map((option) => {
                const isSelected = props.quality === option.value
                return (
                  <button
                    key={option.value}
                    type='button'
                    role='radio'
                    aria-checked={isSelected}
                    disabled={props.disabled}
                    onClick={() => {
                      props.onQualityChange(option.value)
                      setQualityOpen(false)
                    }}
                    className={cn(
                      'flex w-full items-start justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition-colors',
                      isSelected
                        ? 'bg-primary/10 text-foreground'
                        : 'hover:bg-muted text-foreground/85'
                    )}
                  >
                    <div className='min-w-0'>
                      <p className='text-xs font-semibold'>
                        {t(option.labelKey)}
                      </p>
                      <p className='text-muted-foreground mt-0.5 text-[11px] leading-snug'>
                        {t(option.descriptionKey)}
                      </p>
                    </div>
                    {isSelected && (
                      <Check
                        className='text-primary mt-0.5 size-3.5 shrink-0'
                        aria-hidden='true'
                      />
                    )}
                  </button>
                )
              })}
            </div>
          </PopoverContent>
        </Popover>
      ) : (
        <span className='bg-muted/60 text-muted-foreground inline-flex h-8.5 items-center gap-1.5 rounded-full px-3 text-xs'>
          <Sparkles className='size-3.5' aria-hidden='true' />
          {t('Standard')}
        </span>
      )}

      {/* Count Pill */}
      <Popover open={countOpen} onOpenChange={setCountOpen}>
        <PopoverTrigger
          render={
            <button
              type='button'
              disabled={props.disabled || maxCount === 1}
              aria-label={t('Number of Images')}
              title={
                maxCount === 1 ? t('Fixed to 1 for this model') : undefined
              }
              className={pillTriggerClass}
            />
          }
        >
          <Layers
            className='text-muted-foreground size-3.5 shrink-0'
            aria-hidden='true'
          />
          <span className='tabular-nums'>
            {t('{{count}} image(s)', { count: props.count })}
          </span>
          {maxCount > 1 && (
            <ChevronDown
              className='text-muted-foreground size-3.5 shrink-0'
              aria-hidden='true'
            />
          )}
        </PopoverTrigger>

        <PopoverContent
          align='start'
          sideOffset={8}
          className='w-[210px] space-y-2 rounded-2xl p-3 shadow-xl'
        >
          <p
            id='image-studio-count-label'
            className='text-foreground text-xs font-semibold'
          >
            {t('Number of Images')}
          </p>
          <div
            role='radiogroup'
            aria-labelledby='image-studio-count-label'
            className='bg-muted/60 grid grid-cols-4 gap-1 rounded-xl p-1'
          >
            {IMAGE_COUNT_OPTIONS.map((num) => {
              const isSelected = props.count === num
              const isLocked = num > maxCount
              return (
                <button
                  key={num}
                  type='button'
                  role='radio'
                  aria-checked={isSelected}
                  disabled={props.disabled || isLocked}
                  onClick={() => {
                    props.onCountChange(num)
                    setCountOpen(false)
                  }}
                  className={cn(
                    'rounded-lg py-1.5 text-xs font-medium tabular-nums transition-colors disabled:opacity-40',
                    isSelected
                      ? 'bg-card text-foreground shadow-xs dark:bg-white/[0.14]'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {num}
                </button>
              )
            })}
          </div>
        </PopoverContent>
      </Popover>

      {/* Advanced Parameters Pill (only when model supports extra options) */}
      {showAdvancedButton && (
        <Popover open={advancedOpen} onOpenChange={setAdvancedOpen}>
          <PopoverTrigger
            render={
              <button
                type='button'
                disabled={props.disabled}
                aria-label={t('Advanced Parameters')}
                className={cn(
                  pillTriggerClass,
                  hasAdvancedOverride &&
                    'bg-primary/10 text-primary ring-primary/30'
                )}
              />
            }
          >
            <SlidersHorizontal className='size-3.5' aria-hidden='true' />
            <span className='hidden sm:inline'>{t('Advanced Parameters')}</span>
          </PopoverTrigger>

          <PopoverContent
            align='start'
            sideOffset={8}
            className='w-[270px] space-y-3.5 rounded-2xl p-3.5 shadow-xl'
          >
            {showGptAdvanced && (
              <>
                <div className='space-y-1.5'>
                  <span className='text-muted-foreground text-[11px] font-medium'>
                    {t('Output Format')}
                  </span>
                  <div className='bg-muted/60 grid grid-cols-4 gap-1 rounded-xl p-1'>
                    {OUTPUT_FORMAT_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type='button'
                        disabled={props.disabled}
                        onClick={() => props.onOutputFormatChange(opt.value)}
                        className={cn(
                          'rounded-lg py-1 text-[11px] font-medium transition-colors',
                          props.outputFormat === opt.value
                            ? 'bg-card text-foreground shadow-xs dark:bg-white/[0.14]'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {t(opt.labelKey)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className='space-y-1.5'>
                  <span className='text-muted-foreground text-[11px] font-medium'>
                    {t('Background')}
                  </span>
                  <div className='bg-muted/60 grid grid-cols-3 gap-1 rounded-xl p-1'>
                    {BACKGROUND_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type='button'
                        disabled={props.disabled}
                        onClick={() => props.onBackgroundChange(opt.value)}
                        className={cn(
                          'rounded-lg py-1 text-[11px] font-medium transition-colors',
                          props.background === opt.value
                            ? 'bg-card text-foreground shadow-xs dark:bg-white/[0.14]'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {t(opt.labelKey)}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {showDalleStyle && (
              <div className='space-y-1.5'>
                <span className='text-muted-foreground text-[11px] font-medium'>
                  {t('Style')}
                </span>
                <div className='bg-muted/60 grid grid-cols-3 gap-1 rounded-xl p-1'>
                  {STYLE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type='button'
                      disabled={props.disabled}
                      onClick={() => props.onStyleChange(opt.value)}
                      className={cn(
                        'rounded-lg py-1 text-[11px] font-medium transition-colors',
                        props.style === opt.value
                          ? 'bg-card text-foreground shadow-xs dark:bg-white/[0.14]'
                          : 'text-muted-foreground hover:text-foreground'
                      )}
                    >
                      {t(opt.labelKey)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </PopoverContent>
        </Popover>
      )}
    </div>
  )
}
