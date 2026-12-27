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
  Clock,
  Copy,
  Download,
  Expand,
  ImagePlus,
  PencilLine,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

import { resolvePreviewAspectRatio } from '../lib/presets'
import type { GeneratedImageItem } from '../types'

export interface ImageGalleryProps {
  items: GeneratedImageItem[]
  isGenerating: boolean
  pendingCount: number
  pendingSize: string
  elapsedSeconds: number
  onPreview: (item: GeneratedImageItem) => void
  onDownload: (item: GeneratedImageItem) => void
  onCopyPrompt: (prompt: string) => void
  onReuseParams: (item: GeneratedImageItem) => void
  onEditFromResult: (item: GeneratedImageItem) => void
  onDeleteItem: (id: string) => void
  onClearAll: () => void
}

function formatDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return '—'
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`
  return `${(durationMs / 1000).toFixed(1)}s`
}

const PENDING_SLOT_IDS = ['slot-1', 'slot-2', 'slot-3', 'slot-4'] as const

export function ImageGallery(props: ImageGalleryProps) {
  const { t } = useTranslation()
  const pendingAspect = resolvePreviewAspectRatio(props.pendingSize)
  const pendingSlots = PENDING_SLOT_IDS.slice(
    0,
    Math.max(1, Math.min(props.pendingCount, PENDING_SLOT_IDS.length))
  )

  const hasContent = props.items.length > 0 || props.isGenerating

  if (!hasContent) {
    return (
      <section className='py-10 text-center'>
        <div className='bg-card mx-auto flex max-w-lg flex-col items-center rounded-[24px] px-6 py-10 ring-1 ring-black/[0.05] dark:ring-white/[0.07]'>
          <div className='bg-muted text-muted-foreground mb-3 flex size-11 items-center justify-center rounded-2xl'>
            <ImagePlus className='size-5' aria-hidden='true' />
          </div>
          <h2 className='text-foreground text-sm font-semibold'>
            {t('Ready to create your first image')}
          </h2>
          <p className='text-muted-foreground mt-1.5 text-xs leading-relaxed text-balance'>
            {t(
              'Connect your API key above, pick a ratio and quality, then describe what you want to create.'
            )}
          </p>
        </div>
      </section>
    )
  }

  return (
    <section className='space-y-4'>
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <div className='flex flex-wrap items-center gap-2'>
          <h2 className='text-foreground text-base font-semibold tracking-tight'>
            {t('Creation Gallery')}
          </h2>
          {props.items.length > 0 && (
            <span className='bg-muted text-muted-foreground rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums'>
              {props.items.length}
            </span>
          )}
          <span className='text-muted-foreground inline-flex items-center gap-1 text-xs'>
            <Clock className='size-3.5 shrink-0' aria-hidden='true' />
            {t('Saved on server for 24h')}
          </span>
        </div>
        {props.items.length > 0 && (
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={props.onClearAll}
            className='text-muted-foreground hover:text-destructive h-8 gap-1.5 rounded-full px-3 text-xs'
          >
            <Trash2 className='size-3.5' aria-hidden='true' />
            {t('Clear gallery')}
          </Button>
        )}
      </div>

      <div className='grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3'>
        {props.isGenerating &&
          pendingSlots.map((slotId) => (
            <div
              key={slotId}
              className='bg-card overflow-hidden rounded-[24px] p-3 ring-1 ring-black/[0.06] dark:ring-white/[0.08]'
            >
              <div
                style={{ aspectRatio: pendingAspect }}
                className='bg-muted/60 relative flex max-h-[380px] w-full items-center justify-center overflow-hidden rounded-[18px]'
              >
                <Skeleton className='size-full rounded-none' />
                <div className='bg-background/85 text-foreground absolute rounded-full px-3.5 py-1.5 text-xs font-medium backdrop-blur-md'>
                  {t('Generating... {{seconds}}s', {
                    seconds: props.elapsedSeconds,
                  })}
                </div>
              </div>
              <div className='mt-3 space-y-2 px-1'>
                <Skeleton className='h-3.5 w-3/4 rounded-md' />
                <Skeleton className='h-3 w-1/2 rounded-md' />
              </div>
            </div>
          ))}

        {props.items.map((item) => (
          <article
            key={item.id}
            className='bg-card group flex flex-col overflow-hidden rounded-[24px] p-3 shadow-[0_1px_3px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.06] transition-shadow hover:shadow-[0_12px_28px_rgba(0,0,0,0.08)] dark:ring-white/[0.08]'
          >
            <div className='bg-muted/40 relative overflow-hidden rounded-[18px]'>
              <button
                type='button'
                onClick={() => props.onPreview(item)}
                aria-label={t('Preview generated image')}
                className='focus-visible:ring-ring block w-full cursor-zoom-in overflow-hidden focus-visible:ring-2 focus-visible:outline-none'
              >
                <img
                  src={item.src}
                  alt={item.prompt}
                  loading='lazy'
                  className='max-h-[400px] w-full object-contain transition-transform duration-300 group-hover:scale-[1.015]'
                />
              </button>
              <div className='absolute top-2.5 right-2.5 flex items-center gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100'>
                <Button
                  type='button'
                  size='icon-sm'
                  variant='secondary'
                  onClick={() => props.onPreview(item)}
                  aria-label={t('Inspect full size')}
                  className='bg-background/85 hover:bg-background size-7.5 rounded-full shadow-sm backdrop-blur-md'
                >
                  <Expand className='size-3.5' aria-hidden='true' />
                </Button>
                <Button
                  type='button'
                  size='icon-sm'
                  variant='secondary'
                  onClick={() => props.onDownload(item)}
                  aria-label={t('Download image')}
                  className='bg-background/85 hover:bg-background size-7.5 rounded-full shadow-sm backdrop-blur-md'
                >
                  <Download className='size-3.5' aria-hidden='true' />
                </Button>
              </div>
            </div>

            <div className='mt-3 flex flex-1 flex-col justify-between gap-3 px-1'>
              <p className='text-foreground line-clamp-2 text-xs leading-relaxed'>
                {item.prompt}
              </p>

              <div className='space-y-2.5'>
                <div className='flex flex-wrap items-center gap-1.5 text-[11px]'>
                  {item.mode === 'edit' && (
                    <span className='bg-primary/10 text-primary rounded-full px-2 py-0.5 font-medium'>
                      {t('Edited')}
                    </span>
                  )}
                  <span className='bg-muted text-foreground rounded-full px-2 py-0.5 font-mono font-medium'>
                    {item.model}
                  </span>
                  <span className='bg-muted/70 text-muted-foreground rounded-full px-2 py-0.5 tabular-nums'>
                    {item.size}
                  </span>
                  {item.quality !== 'auto' && (
                    <span className='bg-muted/70 text-muted-foreground rounded-full px-2 py-0.5 uppercase'>
                      {item.quality}
                    </span>
                  )}
                  <span className='text-muted-foreground ml-auto tabular-nums'>
                    {formatDuration(item.durationMs)}
                  </span>
                </div>

                <div className='border-border/50 flex items-center justify-between gap-1 border-t pt-2'>
                  <div className='flex flex-wrap items-center gap-1'>
                    <Button
                      type='button'
                      variant='ghost'
                      size='xs'
                      onClick={() => props.onEditFromResult(item)}
                      className='text-primary hover:text-primary/80 h-7 gap-1 rounded-full px-2 text-[11px] font-medium'
                    >
                      <PencilLine className='size-3' aria-hidden='true' />
                      {t('Edit further')}
                    </Button>
                    <Button
                      type='button'
                      variant='ghost'
                      size='xs'
                      onClick={() => props.onCopyPrompt(item.prompt)}
                      className='text-muted-foreground hover:text-foreground h-7 gap-1 rounded-full px-2 text-[11px]'
                    >
                      <Copy className='size-3' aria-hidden='true' />
                      {t('Copy prompt')}
                    </Button>
                    <Button
                      type='button'
                      variant='ghost'
                      size='xs'
                      onClick={() => props.onReuseParams(item)}
                      className='text-muted-foreground hover:text-foreground h-7 gap-1 rounded-full px-2 text-[11px]'
                    >
                      <RotateCcw className='size-3' aria-hidden='true' />
                      {t('Reuse')}
                    </Button>
                  </div>

                  <Button
                    type='button'
                    variant='ghost'
                    size='icon-sm'
                    onClick={() => props.onDeleteItem(item.id)}
                    aria-label={t('Remove from gallery')}
                    className='text-muted-foreground hover:text-destructive size-7 rounded-full'
                  >
                    <Trash2 className='size-3.5' aria-hidden='true' />
                  </Button>
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
