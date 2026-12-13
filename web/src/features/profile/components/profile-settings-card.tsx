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
import { Link2, Settings } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { TitledCard } from '@/components/ui/titled-card'

import type { UserProfile } from '../types'
import { AccountBindingsTab } from './tabs/account-bindings-tab'
import { NotificationTab } from './tabs/notification-tab'

// ============================================================================
// Profile Settings Card Component
// ============================================================================

interface ProfileSettingsCardProps {
  profile: UserProfile | null
  loading: boolean
  onProfileUpdate: () => void
}

export function ProfileSettingsCard({
  profile,
  loading,
  onProfileUpdate,
}: ProfileSettingsCardProps) {
  const { t } = useTranslation()
  const [activeTab, setActiveTab] = useState('bindings')

  if (loading) {
    return (
      <Card
        data-card-hover='false'
        className='gap-0 overflow-hidden rounded-[24px] py-0 shadow-[0_2px_20px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.045] dark:ring-white/[0.08]'
      >
        <CardHeader className='border-border/50 border-b px-5 py-4 !pb-4 sm:px-6 sm:py-5 sm:!pb-5'>
          <Skeleton className='h-6 w-32' />
          <Skeleton className='mt-2 h-4 w-48' />
        </CardHeader>
        <CardContent className='space-y-4 p-5 sm:p-6'>
          <Skeleton className='h-10 w-full rounded-full' />
          {['bindings', 'preferences', 'notifications'].map((key) => (
            <Skeleton key={key} className='h-16 w-full rounded-2xl' />
          ))}
        </CardContent>
      </Card>
    )
  }

  return (
    <TitledCard
      title={t('Settings')}
      description={t('Configure your account preferences and integrations')}
      disableHoverEffect
    >
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className='bg-foreground/[0.06] grid w-full grid-cols-2 items-stretch gap-1 rounded-full p-1 group-data-horizontal/tabs:h-10 dark:bg-white/[0.08]'>
          <TabsTrigger
            value='bindings'
            className='data-active:bg-card h-full gap-2 rounded-full px-3 py-0 text-[13px] leading-none font-medium data-active:shadow-xs'
          >
            <Link2 className='size-3.5' />
            <span className='hidden sm:inline'>{t('Account Bindings')}</span>
            <span className='sm:hidden'>{t('Bindings')}</span>
          </TabsTrigger>
          <TabsTrigger
            value='settings'
            className='data-active:bg-card h-full gap-2 rounded-full px-3 py-0 text-[13px] leading-none font-medium data-active:shadow-xs'
          >
            <Settings className='size-3.5' />
            <span className='hidden sm:inline'>
              {t('Settings & Preferences')}
            </span>
            <span className='sm:hidden'>{t('Settings')}</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value='bindings' className='mt-4 sm:mt-5'>
          <AccountBindingsTab profile={profile} onUpdate={onProfileUpdate} />
        </TabsContent>

        <TabsContent value='settings' className='mt-4 sm:mt-5'>
          <NotificationTab profile={profile} onUpdate={onProfileUpdate} />
        </TabsContent>
      </Tabs>
    </TitledCard>
  )
}
