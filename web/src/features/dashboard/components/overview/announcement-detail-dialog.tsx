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
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { RichContent } from '@/components/rich-content'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  ANNOUNCEMENT_PROSE_CLASS_NAME,
  parseAnnouncementContent,
} from '@/lib/announcement'
import { getAnnouncementColorClass } from '@/lib/colors'
import { formatDateTimeObject } from '@/lib/time'
import { cn } from '@/lib/utils'

interface AnnouncementDetailModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  announcement: {
    title?: string
    type?: string
    content?: string
    tag?: string
    publishDate?: string
    extra?: string
  } | null
}

export function AnnouncementDetailModal(props: AnnouncementDetailModalProps) {
  const { t } = useTranslation()
  const announcement = props.announcement

  const parsedContent = useMemo(
    () => parseAnnouncementContent(announcement?.content),
    [announcement?.content]
  )

  const publishDate = announcement?.publishDate
    ? new Date(announcement.publishDate)
    : null
  const formattedDate =
    publishDate && !Number.isNaN(publishDate.getTime())
      ? `${t('Published:')} ${formatDateTimeObject(publishDate)}`
      : undefined

  const statusDotClass = getAnnouncementColorClass(announcement?.type)
  const headline = parsedContent.headline || announcement?.title?.trim() || null

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className='border-border/70 bg-popover/95 flex max-h-[min(82vh,640px)] flex-col gap-0 overflow-hidden rounded-2xl border p-0 shadow-2xl ring-0 backdrop-blur-md sm:max-w-[540px]'>
        <div className='border-border/60 flex-shrink-0 border-b px-6 pt-5 pb-4 pr-12'>
          {headline ? (
            <>
              <div className='text-muted-foreground flex items-center gap-2 text-xs font-medium'>
                <span
                  className={cn('size-2 shrink-0 rounded-full', statusDotClass)}
                  aria-hidden='true'
                />
                <span>{t('Announcement Details')}</span>
              </div>
              <DialogTitle className='text-foreground mt-2 text-[19px] leading-snug font-semibold tracking-tight'>
                {headline}
              </DialogTitle>
            </>
          ) : (
            <DialogTitle className='text-foreground flex items-center gap-2.5 text-[18px] leading-snug font-semibold tracking-tight'>
              <span
                className={cn('size-2 shrink-0 rounded-full', statusDotClass)}
                aria-hidden='true'
              />
              <span>{t('Announcement Details')}</span>
            </DialogTitle>
          )}
          {formattedDate ? (
            <DialogDescription className='sr-only'>
              {formattedDate}
            </DialogDescription>
          ) : null}
        </div>

        <div className='min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 py-5'>
          <div className='space-y-4'>
            {parsedContent.body && (
              <RichContent
                breaks
                content={parsedContent.body}
                className={ANNOUNCEMENT_PROSE_CLASS_NAME}
              />
            )}
            {announcement?.extra && (
              <div className='border-border/60 text-muted-foreground border-t pt-3.5 text-[13px] leading-relaxed'>
                <RichContent
                  breaks
                  content={announcement.extra}
                  className='text-muted-foreground text-[13px] leading-relaxed [&_code]:rounded [&_code]:border [&_code]:border-border/60 [&_code]:bg-muted/60 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-[12px] [&_p]:my-1'
                />
              </div>
            )}
          </div>
        </div>

        <div className='border-border/60 bg-background/50 flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-t px-6 py-3.5'>
          <div className='text-muted-foreground text-xs tabular-nums'>
            {formattedDate ?? ''}
          </div>
          <Button
            type='button'
            size='sm'
            variant='outline'
            className='h-8 min-w-20 rounded-lg px-4'
            onClick={() => props.onOpenChange(false)}
          >
            {t('Close')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
