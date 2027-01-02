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
  getAnnouncementKey,
  getAnnouncementPopupKey,
} from '@/hooks/use-notifications'
import { useStatus } from '@/hooks/use-status'
import {
  ANNOUNCEMENT_PROSE_CLASS_NAME,
  parseAnnouncementContent,
} from '@/lib/announcement'
import { getAnnouncementColorClass } from '@/lib/colors'
import { formatDateTimeObject } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'
import { useNotificationStore } from '@/stores/notification-store'

interface AnnouncementRecord extends Record<string, unknown> {
  id?: number | string
  type?: string
  content?: string
  extra?: string
  publishDate?: string
}

export function AnnouncementPopup() {
  const { t } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
  const { status, loading } = useStatus()
  const dismissedKeys = useNotificationStore(
    (state) => state.dismissedAnnouncementPopupKeys
  )
  const markPopupDismissed = useNotificationStore(
    (state) => state.markAnnouncementPopupDismissed
  )
  const markAnnouncementsRead = useNotificationStore(
    (state) => state.markAnnouncementsRead
  )

  const latestAnnouncement = useMemo(() => {
    if (loading || !user?.id || status?.announcements_enabled !== true) {
      return null
    }
    const list = Array.isArray(status?.announcements)
      ? (status.announcements as AnnouncementRecord[])
      : []
    return (
      list.find(
        (item) =>
          Boolean(item?.content?.trim()) || Boolean(item?.extra?.trim())
      ) ?? null
    )
  }, [loading, status, user?.id])

  const popupKey = useMemo(() => {
    if (!user?.id || !latestAnnouncement) return ''
    return getAnnouncementPopupKey(user.id, latestAnnouncement)
  }, [latestAnnouncement, user?.id])

  const parsedContent = useMemo(
    () => parseAnnouncementContent(latestAnnouncement?.content),
    [latestAnnouncement?.content]
  )

  const isOpen = Boolean(
    latestAnnouncement && popupKey && !dismissedKeys.includes(popupKey)
  )

  if (!latestAnnouncement || !popupKey) {
    return null
  }

  const publishDate = latestAnnouncement.publishDate
    ? new Date(latestAnnouncement.publishDate)
    : null
  const formattedDate =
    publishDate && !Number.isNaN(publishDate.getTime())
      ? `${t('Published:')} ${formatDateTimeObject(publishDate)}`
      : undefined

  const handleDismiss = () => {
    markPopupDismissed(popupKey)
    const announcementKey = getAnnouncementKey(latestAnnouncement)
    if (announcementKey) {
      markAnnouncementsRead([announcementKey])
    }
  }

  const statusDotClass = getAnnouncementColorClass(latestAnnouncement.type)
  const hasHeadline = Boolean(parsedContent.headline)

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          handleDismiss()
        }
      }}
    >
      <DialogContent className='border-border/70 bg-popover/95 flex max-h-[min(82vh,640px)] flex-col gap-0 overflow-hidden rounded-2xl border p-0 shadow-2xl ring-0 backdrop-blur-md sm:max-w-[540px]'>
        <div className='border-border/60 flex-shrink-0 border-b px-6 pt-5 pb-4 pr-12'>
          {hasHeadline ? (
            <>
              <div className='text-muted-foreground flex items-center gap-2 text-xs font-medium'>
                <span
                  className={cn('size-2 shrink-0 rounded-full', statusDotClass)}
                  aria-hidden='true'
                />
                <span>{t('System Notice')}</span>
              </div>
              <DialogTitle className='text-foreground mt-2 text-[19px] leading-snug font-semibold tracking-tight'>
                {parsedContent.headline}
              </DialogTitle>
            </>
          ) : (
            <DialogTitle className='text-foreground flex items-center gap-2.5 text-[18px] leading-snug font-semibold tracking-tight'>
              <span
                className={cn('size-2 shrink-0 rounded-full', statusDotClass)}
                aria-hidden='true'
              />
              <span>{t('System Notice')}</span>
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
            {latestAnnouncement.extra && (
              <div className='border-border/60 text-muted-foreground border-t pt-3.5 text-[13px] leading-relaxed'>
                <RichContent
                  breaks
                  content={latestAnnouncement.extra}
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
            className='h-8 min-w-20 rounded-lg px-4'
            onClick={handleDismiss}
          >
            {t('Confirm')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
