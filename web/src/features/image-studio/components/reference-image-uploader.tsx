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
import { ImagePlus, Layers2, Plus, Trash2, Upload, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { MAX_EDIT_REFERENCE_IMAGES } from '../constants'
import { formatFileSize } from '../lib/presets'
import type { ReferenceImageFile } from '../types'

export interface ReferenceImageUploaderProps {
  images: ReferenceImageFile[]
  maskImage: ReferenceImageFile | null
  onAddImages: (files: File[]) => void
  onRemoveImage: (id: string) => void
  onClearImages: () => void
  onSetMaskImage: (file: File | null) => void
  disabled?: boolean
}

export function ReferenceImageUploader(props: ReferenceImageUploaderProps) {
  const { t } = useTranslation()
  const [isDragging, setIsDragging] = useState(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const maskInputRef = useRef<HTMLInputElement | null>(null)

  const canAddMore = props.images.length < MAX_EDIT_REFERENCE_IMAGES

  const handleFilesSelected = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return
    props.onAddImages([...fileList])
  }

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!props.disabled && canAddMore) {
      setIsDragging(true)
    }
  }

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
  }

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    if (props.disabled || !canAddMore) return
    handleFilesSelected(event.dataTransfer.files)
  }

  return (
    <div className='space-y-3'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
        <div className='flex items-center gap-2'>
          <span className='text-foreground flex items-center gap-1.5 text-xs font-semibold'>
            <ImagePlus className='text-primary size-3.5' aria-hidden='true' />
            {t('Reference Images')}
          </span>
          <span className='bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums'>
            {props.images.length} / {MAX_EDIT_REFERENCE_IMAGES}
          </span>
        </div>

        <div className='flex items-center gap-2'>
          {props.images.length > 0 && !props.disabled && (
            <Button
              type='button'
              variant='ghost'
              size='xs'
              onClick={props.onClearImages}
              className='text-muted-foreground hover:text-destructive h-6 gap-1 rounded-full px-2 text-[11px]'
            >
              <Trash2 className='size-3' aria-hidden='true' />
              {t('Clear images')}
            </Button>
          )}
        </div>
      </div>

      <input
        ref={fileInputRef}
        type='file'
        accept='image/png,image/jpeg,image/webp'
        multiple
        disabled={props.disabled || !canAddMore}
        onChange={(event) => {
          handleFilesSelected(event.target.files)
          event.target.value = ''
        }}
        className='hidden'
        aria-label={t('Upload reference images')}
      />

      <input
        ref={maskInputRef}
        type='file'
        accept='image/png'
        disabled={props.disabled}
        onChange={(event) => {
          const picked = event.target.files?.[0] ?? null
          if (picked) props.onSetMaskImage(picked)
          event.target.value = ''
        }}
        className='hidden'
        aria-label={t('Upload optional mask image')}
      />

      {props.images.length === 0 ? (
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={cn(
            'flex flex-col items-center justify-center rounded-2xl border border-dashed px-4 py-6 text-center transition-colors',
            isDragging
              ? 'border-primary bg-primary/[0.06]'
              : 'border-black/[0.12] bg-muted/30 hover:bg-muted/45 dark:border-white/[0.14]'
          )}
        >
          <div className='bg-background text-muted-foreground mb-2.5 flex size-10 items-center justify-center rounded-xl shadow-xs ring-1 ring-black/[0.06] dark:ring-white/[0.08]'>
            <Upload className='size-4' aria-hidden='true' />
          </div>
          <p className='text-foreground text-xs font-medium'>
            {t('Drop, paste, or upload reference images to edit')}
          </p>
          <p className='text-muted-foreground mt-1 text-[11px]'>
            {t('PNG, JPEG, or WebP · up to 10 images (10 MB each)')}
          </p>
          <Button
            type='button'
            variant='outline'
            size='sm'
            disabled={props.disabled}
            onClick={() => fileInputRef.current?.click()}
            className='mt-3 h-8 gap-1.5 rounded-full px-4 text-xs'
          >
            <Plus className='size-3.5' aria-hidden='true' />
            {t('Choose Images')}
          </Button>
        </div>
      ) : (
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={cn(
            'rounded-2xl border border-dashed p-3 transition-colors',
            isDragging
              ? 'border-primary bg-primary/[0.06]'
              : 'border-black/[0.1] bg-muted/25 dark:border-white/[0.12]'
          )}
        >
          <div className='flex flex-wrap items-center gap-2.5'>
            {props.images.map((item, index) => (
              <div
                key={item.id}
                className='bg-card group relative size-20 overflow-hidden rounded-xl ring-1 ring-black/[0.08] dark:ring-white/[0.1]'
              >
                <img
                  src={item.previewUrl}
                  alt={item.name}
                  className='size-full object-cover'
                />
                <span className='absolute bottom-1 left-1 rounded-full bg-black/65 px-1.5 py-0.5 text-[10px] leading-none font-medium text-white tabular-nums'>
                  #{index + 1}
                </span>
                <button
                  type='button'
                  disabled={props.disabled}
                  onClick={() => props.onRemoveImage(item.id)}
                  aria-label={t('Remove reference image {{name}}', {
                    name: item.name,
                  })}
                  title={`${item.name} (${formatFileSize(item.sizeBytes)})`}
                  className='hover:bg-destructive absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-black/70 text-white transition-colors disabled:opacity-50'
                >
                  <X className='size-3' aria-hidden='true' />
                </button>
              </div>
            ))}

            {canAddMore && (
              <button
                type='button'
                disabled={props.disabled}
                onClick={() => fileInputRef.current?.click()}
                aria-label={t('Add more reference images')}
                className='text-muted-foreground hover:border-primary/50 hover:text-foreground flex size-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-black/[0.14] text-[11px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/[0.16]'
              >
                <Plus className='size-4' aria-hidden='true' />
                <span>{t('Add')}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Optional Mask upload strip */}
      <div className='bg-muted/30 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs'>
        <div className='flex min-w-0 items-center gap-2'>
          <Layers2
            className='text-muted-foreground size-3.5 shrink-0'
            aria-hidden='true'
          />
          {props.maskImage ? (
            <div className='flex min-w-0 items-center gap-2'>
              <img
                src={props.maskImage.previewUrl}
                alt={props.maskImage.name}
                className='size-6 shrink-0 rounded-md object-cover ring-1 ring-black/[0.08]'
              />
              <span className='text-foreground truncate font-medium'>
                {props.maskImage.name}
              </span>
              <span className='text-muted-foreground shrink-0 text-[11px] tabular-nums'>
                {formatFileSize(props.maskImage.sizeBytes)}
              </span>
            </div>
          ) : (
            <span className='text-muted-foreground text-[11px]'>
              {t('Optional PNG mask: transparent areas mark regions to edit')}
            </span>
          )}
        </div>

        <div className='flex items-center gap-1'>
          {props.maskImage ? (
            <Button
              type='button'
              variant='ghost'
              size='xs'
              disabled={props.disabled}
              onClick={() => props.onSetMaskImage(null)}
              className='text-muted-foreground hover:text-destructive h-6 gap-1 rounded-full px-2 text-[11px]'
            >
              <X className='size-3' aria-hidden='true' />
              {t('Remove mask')}
            </Button>
          ) : (
            <Button
              type='button'
              variant='ghost'
              size='xs'
              disabled={props.disabled}
              onClick={() => maskInputRef.current?.click()}
              className='text-primary hover:text-primary/80 h-6 gap-1 rounded-full px-2 text-[11px] font-medium'
            >
              <Plus className='size-3' aria-hidden='true' />
              {t('Add Mask')}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
