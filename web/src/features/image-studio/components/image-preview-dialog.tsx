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
import { Copy, Download, PencilLine, RotateCcw } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

import type { GeneratedImageItem } from '../types'

export interface ImagePreviewDialogProps {
  item: GeneratedImageItem | null
  onOpenChange: (open: boolean) => void
  onDownload: (item: GeneratedImageItem) => void
  onCopyPrompt: (prompt: string) => void
  onReuseParams: (item: GeneratedImageItem) => void
  onEditFromResult: (item: GeneratedImageItem) => void
}

function formatDuration(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return '—'
  if (durationMs < 1000) return `${Math.round(durationMs)}ms`
  return `${(durationMs / 1000).toFixed(1)}s`
}

export function ImagePreviewDialog(props: ImagePreviewDialogProps) {
  const { t } = useTranslation()
  const item = props.item

  return (
    <Dialog open={item !== null} onOpenChange={props.onOpenChange}>
      <DialogContent className='max-h-[92vh] overflow-y-auto rounded-[24px] p-5 sm:max-w-4xl'>
        {item && (
          <>
            <DialogHeader className='pr-8'>
              <DialogTitle className='text-base font-semibold'>
                {t('Image Details')}
              </DialogTitle>
              <DialogDescription className='text-xs'>
                {new Date(item.createdAt).toLocaleString()}
              </DialogDescription>
            </DialogHeader>

            <div className='grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_280px]'>
              <div className='bg-muted/40 flex items-center justify-center overflow-hidden rounded-2xl p-2'>
                <img
                  src={item.src}
                  alt={item.prompt}
                  className='max-h-[68vh] w-full rounded-xl object-contain'
                />
              </div>

              <div className='flex flex-col justify-between gap-4'>
                <div className='space-y-4'>
                  <div className='space-y-1.5'>
                    <p className='text-muted-foreground text-[11px] font-semibold tracking-wide uppercase'>
                      {t('Prompt')}
                    </p>
                    <p className='bg-muted/45 text-foreground max-h-40 overflow-y-auto rounded-xl p-3 text-xs leading-relaxed whitespace-pre-wrap'>
                      {item.prompt}
                    </p>
                  </div>

                  {item.revisedPrompt &&
                    item.revisedPrompt.trim() !== item.prompt.trim() && (
                      <div className='space-y-1.5'>
                        <p className='text-muted-foreground text-[11px] font-semibold tracking-wide uppercase'>
                          {t('Revised Prompt')}
                        </p>
                        <p className='bg-muted/35 text-muted-foreground max-h-36 overflow-y-auto rounded-xl p-3 text-xs leading-relaxed whitespace-pre-wrap'>
                          {item.revisedPrompt}
                        </p>
                      </div>
                    )}

                  <div className='space-y-2'>
                    <p className='text-muted-foreground text-[11px] font-semibold tracking-wide uppercase'>
                      {t('Parameters')}
                    </p>
                    <dl className='bg-muted/35 divide-border/50 divide-y rounded-xl text-xs'>
                      <div className='flex items-center justify-between gap-3 px-3 py-2'>
                        <dt className='text-muted-foreground'>{t('Mode')}</dt>
                        <dd className='text-foreground font-medium'>
                          {item.mode === 'edit'
                            ? t('Image Edit')
                            : t('Text to Image')}
                        </dd>
                      </div>
                      <div className='flex items-center justify-between gap-3 px-3 py-2'>
                        <dt className='text-muted-foreground'>{t('Model')}</dt>
                        <dd className='text-foreground truncate font-mono font-medium'>
                          {item.model}
                        </dd>
                      </div>
                      <div className='flex items-center justify-between gap-3 px-3 py-2'>
                        <dt className='text-muted-foreground'>{t('Size')}</dt>
                        <dd className='text-foreground font-medium tabular-nums'>
                          {item.size}
                        </dd>
                      </div>
                      <div className='flex items-center justify-between gap-3 px-3 py-2'>
                        <dt className='text-muted-foreground'>
                          {t('Quality')}
                        </dt>
                        <dd className='text-foreground font-medium uppercase'>
                          {item.quality}
                        </dd>
                      </div>
                      {item.outputFormat && item.outputFormat !== 'auto' && (
                        <div className='flex items-center justify-between gap-3 px-3 py-2'>
                          <dt className='text-muted-foreground'>
                            {t('Format')}
                          </dt>
                          <dd className='text-foreground font-medium uppercase'>
                            {item.outputFormat}
                          </dd>
                        </div>
                      )}
                      {item.background && item.background !== 'auto' && (
                        <div className='flex items-center justify-between gap-3 px-3 py-2'>
                          <dt className='text-muted-foreground'>
                            {t('Background')}
                          </dt>
                          <dd className='text-foreground font-medium capitalize'>
                            {item.background}
                          </dd>
                        </div>
                      )}
                      {item.style && item.style !== 'auto' && (
                        <div className='flex items-center justify-between gap-3 px-3 py-2'>
                          <dt className='text-muted-foreground'>
                            {t('Style')}
                          </dt>
                          <dd className='text-foreground font-medium capitalize'>
                            {item.style}
                          </dd>
                        </div>
                      )}
                      <div className='flex items-center justify-between gap-3 px-3 py-2'>
                        <dt className='text-muted-foreground'>
                          {t('Duration')}
                        </dt>
                        <dd className='text-foreground font-medium tabular-nums'>
                          {formatDuration(item.durationMs)}
                        </dd>
                      </div>
                      {item.expiresAt && (
                        <div className='flex items-center justify-between gap-3 px-3 py-2'>
                          <dt className='text-muted-foreground'>
                            {t('Expires at')}
                          </dt>
                          <dd className='text-foreground font-medium tabular-nums'>
                            {new Date(item.expiresAt).toLocaleString()}
                          </dd>
                        </div>
                      )}
                    </dl>
                  </div>
                </div>

                <div className='flex flex-col gap-2 pt-2'>
                  <Button
                    type='button'
                    onClick={() => props.onDownload(item)}
                    className='h-9.5 w-full gap-2 rounded-full text-xs font-semibold'
                  >
                    <Download className='size-3.5' aria-hidden='true' />
                    {t('Download Original')}
                  </Button>
                  <Button
                    type='button'
                    variant='secondary'
                    onClick={() => {
                      props.onEditFromResult(item)
                      props.onOpenChange(false)
                    }}
                    className='h-9 w-full gap-2 rounded-full text-xs font-medium'
                  >
                    <PencilLine className='size-3.5' aria-hidden='true' />
                    {t('Use as Reference to Edit')}
                  </Button>
                  <div className='grid grid-cols-2 gap-2'>
                    <Button
                      type='button'
                      variant='outline'
                      onClick={() => props.onCopyPrompt(item.prompt)}
                      className='h-9 gap-1.5 rounded-full text-xs'
                    >
                      <Copy className='size-3.5' aria-hidden='true' />
                      {t('Copy prompt')}
                    </Button>
                    <Button
                      type='button'
                      variant='outline'
                      onClick={() => {
                        props.onReuseParams(item)
                        props.onOpenChange(false)
                      }}
                      className='h-9 gap-1.5 rounded-full text-xs'
                    >
                      <RotateCcw className='size-3.5' aria-hidden='true' />
                      {t('Reuse')}
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
