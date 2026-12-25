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
import { ImagePlus, Loader2, Sparkles, Square, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import { EDIT_PROMPT_INSPIRATIONS, PROMPT_INSPIRATIONS } from '../constants'
import type { ImageStudioMode, ReferenceImageFile } from '../types'
import { ReferenceImageUploader } from './reference-image-uploader'

export interface PromptComposerProps {
  mode: ImageStudioMode
  onModeChange: (mode: ImageStudioMode) => void
  referenceImages: ReferenceImageFile[]
  maskImage: ReferenceImageFile | null
  onAddReferenceImages: (files: File[]) => void
  onRemoveReferenceImage: (id: string) => void
  onClearReferenceImages: () => void
  onSetMaskImage: (file: File | null) => void
  prompt: string
  onPromptChange: (value: string) => void
  onSubmit: () => void
  onCancel: () => void
  isGenerating: boolean
  canSubmit: boolean
  headerRight?: React.ReactNode
  controlsDock?: React.ReactNode
}

export function PromptComposer(props: PromptComposerProps) {
  const { t } = useTranslation()
  const isEditMode = props.mode === 'edit'
  const inspirations = isEditMode
    ? EDIT_PROMPT_INSPIRATIONS
    : PROMPT_INSPIRATIONS

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
      event.preventDefault()
      if (props.canSubmit && !props.isGenerating) {
        props.onSubmit()
      }
    }
  }

  const handlePaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!isEditMode || props.isGenerating) return
    const items = event.clipboardData?.items
    if (!items) return
    const pastedFiles: File[] = []
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile()
        if (file) pastedFiles.push(file)
      }
    }
    if (pastedFiles.length > 0) {
      event.preventDefault()
      props.onAddReferenceImages(pastedFiles)
    }
  }

  return (
    <section className='bg-card focus-within:ring-primary/35 overflow-hidden rounded-[28px] shadow-[0_12px_40px_-24px_rgba(0,0,0,0.18)] ring-1 ring-black/[0.07] transition-shadow dark:ring-white/[0.1]'>
      {/* Top Bar: Mode Switcher + API Key Pill */}
      <div className='border-border/60 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3 sm:px-5'>
        <div
          role='tablist'
          aria-label={t('Creation mode')}
          className='bg-muted/70 inline-flex rounded-full p-0.5 ring-1 ring-black/[0.04] dark:ring-white/[0.06]'
        >
          <button
            type='button'
            role='tab'
            aria-selected={!isEditMode}
            disabled={props.isGenerating}
            onClick={() => props.onModeChange('generate')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
              !isEditMode
                ? 'bg-card text-foreground shadow-[0_1px_3px_rgba(0,0,0,0.08)] ring-1 ring-black/[0.06] dark:bg-white/[0.14] dark:ring-white/[0.1]'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <Sparkles className='size-3.5' aria-hidden='true' />
            {t('Text to Image')}
          </button>
          <button
            type='button'
            role='tab'
            aria-selected={isEditMode}
            disabled={props.isGenerating}
            onClick={() => props.onModeChange('edit')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
              isEditMode
                ? 'bg-card text-foreground shadow-[0_1px_3px_rgba(0,0,0,0.08)] ring-1 ring-black/[0.06] dark:bg-white/[0.14] dark:ring-white/[0.1]'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <ImagePlus className='size-3.5' aria-hidden='true' />
            {t('Image Edit')}
            {props.referenceImages.length > 0 && (
              <span className='bg-primary/15 text-primary rounded-full px-1.5 py-0.5 text-[10px] leading-none font-semibold tabular-nums'>
                {props.referenceImages.length}
              </span>
            )}
          </button>
        </div>

        <div className='flex items-center gap-2'>{props.headerRight}</div>
      </div>

      {/* Reference Image Uploader (Edit mode only) */}
      {isEditMode && (
        <div className='border-border/50 border-b px-4 py-3.5 sm:px-5'>
          <ReferenceImageUploader
            images={props.referenceImages}
            maskImage={props.maskImage}
            onAddImages={props.onAddReferenceImages}
            onRemoveImage={props.onRemoveReferenceImage}
            onClearImages={props.onClearReferenceImages}
            onSetMaskImage={props.onSetMaskImage}
            disabled={props.isGenerating}
          />
        </div>
      )}

      {/* Main Prompt Input Canvas */}
      <div className='px-4 pt-3.5 pb-3 sm:px-5'>
        <div className='relative'>
          <label htmlFor='image-studio-prompt' className='sr-only'>
            {isEditMode
              ? t('Describe how to edit the image')
              : t('Describe your image')}
          </label>
          <Textarea
            id='image-studio-prompt'
            value={props.prompt}
            onChange={(event) => props.onPromptChange(event.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            disabled={props.isGenerating}
            rows={3}
            placeholder={
              isEditMode
                ? t(
                    'Describe the changes you want, e.g. keep the subject and replace the background with snowy mountains... (You can also paste images here)'
                  )
                : t(
                    'Describe subject, lighting, camera angle, materials, and mood...'
                  )
            }
            className='min-h-[88px] resize-none border-0 bg-transparent px-0 py-1 pr-8 text-[15px] leading-relaxed shadow-none focus-visible:ring-0 dark:bg-transparent'
          />
          {props.prompt.trim().length > 0 && !props.isGenerating && (
            <Button
              type='button'
              variant='ghost'
              size='icon-xs'
              onClick={() => props.onPromptChange('')}
              aria-label={t('Clear')}
              className='text-muted-foreground hover:text-foreground absolute top-0.5 right-0 rounded-full'
            >
              <X className='size-3.5' aria-hidden='true' />
            </Button>
          )}
        </div>

        {/* Subtle inspiration chips */}
        <div className='mt-2 flex flex-wrap items-center gap-1.5'>
          <span className='text-muted-foreground mr-0.5 text-[11px]'>
            {t('Try an idea')}:
          </span>
          {inspirations.map((item) => (
            <button
              key={item.id}
              type='button'
              disabled={props.isGenerating}
              onClick={() => props.onPromptChange(t(item.promptKey))}
              className='bg-muted/55 text-muted-foreground hover:bg-muted hover:text-foreground rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors disabled:opacity-50'
            >
              {t(item.titleKey)}
            </button>
          ))}
        </div>
      </div>

      {/* Bottom Studio Control Dock */}
      <div className='border-border/60 bg-muted/25 flex flex-col gap-3 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5 dark:bg-white/[0.02]'>
        <div className='min-w-0 flex-1'>{props.controlsDock}</div>

        <div className='flex shrink-0 items-center justify-end gap-2.5'>
          {props.isGenerating ? (
            <div className='flex items-center gap-2.5'>
              <span
                role='status'
                aria-live='polite'
                className='text-muted-foreground flex items-center gap-1.5 text-xs'
              >
                <Loader2
                  className='text-primary size-3.5 animate-spin'
                  aria-hidden='true'
                />
                <span className='hidden sm:inline'>
                  {isEditMode
                    ? t('Editing your image with your API key...')
                    : t('Creating your artwork with your API key...')}
                </span>
              </span>
              <Button
                type='button'
                variant='outline'
                onClick={props.onCancel}
                className='h-9 gap-1.5 rounded-full px-4 text-xs font-semibold'
              >
                <Square className='size-3 fill-current' aria-hidden='true' />
                {t('Stop')}
              </Button>
            </div>
          ) : (
            <Button
              type='button'
              onClick={props.onSubmit}
              disabled={!props.canSubmit}
              className='h-9 gap-1.5 rounded-full px-5 text-xs font-semibold shadow-xs'
            >
              <Sparkles className='size-3.5' aria-hidden='true' />
              {isEditMode ? t('Edit Image') : t('Generate Image')}
            </Button>
          )}
        </div>
      </div>
    </section>
  )
}
