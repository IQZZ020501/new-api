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
import { Megaphone } from 'lucide-react'
import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Dialog } from '@/components/dialog'
import { RichContent } from '@/components/rich-content'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  getAnnouncementKey,
  getAnnouncementPopupKey,
} from '@/hooks/use-notifications'
import { useStatus } from '@/hooks/use-status'
import { formatDateTimeObject } from '@/lib/time'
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

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open) {
          handleDismiss()
        }
      }}
      title={
        <span className='inline-flex items-center gap-2'>
          <span className='bg-primary/10 text-primary inline-flex size-7 items-center justify-center rounded-full'>
            <Megaphone className='size-3.5' aria-hidden='true' />
          </span>
          <span>{t('System Notice')}</span>
        </span>
      }
      description={formattedDate}
      contentClassName='sm:max-w-lg'
      contentHeight='auto'
      bodyClassName='space-y-4'
      footer={
        <Button type='button' onClick={handleDismiss}>
          {t('Confirm')}
        </Button>
      }
    >
      <ScrollArea className='max-h-[min(58vh,480px)] pr-3'>
        <div className='space-y-4'>
          {latestAnnouncement.content && (
            <RichContent breaks content={latestAnnouncement.content} />
          )}
          {latestAnnouncement.extra && (
            <div className='bg-muted/50 text-muted-foreground rounded-xl px-3.5 py-2.5 text-sm'>
              <RichContent breaks content={latestAnnouncement.extra} />
            </div>
          )}
        </div>
      </ScrollArea>
    </Dialog>
  )
}
