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
import { Activity, BarChart3, WalletCards } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { StatusBadge } from '@/components/status-badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { getUserAvatarFallback, getUserAvatarStyle } from '@/lib/avatar'
import { formatCompactNumber, formatQuota } from '@/lib/format'
import { getRoleLabel } from '@/lib/roles'

import { getDisplayName } from '../lib'
import type { UserProfile } from '../types'

// ============================================================================
// Profile Header Component
// ============================================================================

interface ProfileHeaderProps {
  profile: UserProfile | null
  loading: boolean
}

export function ProfileHeader({ profile, loading }: ProfileHeaderProps) {
  const { t } = useTranslation()

  if (loading) {
    return (
      <Card
        data-card-hover='false'
        className='gap-0 overflow-hidden rounded-[26px] py-0 shadow-[0_2px_20px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.045] dark:ring-white/[0.08]'
      >
        <CardContent className='space-y-5 p-5 sm:p-6'>
          <div className='flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left'>
            <Skeleton className='size-16 rounded-full' />
            <div className='space-y-2.5'>
              <div className='flex flex-col items-center gap-2 sm:flex-row sm:justify-start'>
                <Skeleton className='h-7 w-44 rounded-lg' />
                <Skeleton className='h-5 w-16 rounded-full' />
              </div>
              <div className='flex flex-col items-center gap-1 sm:flex-row sm:justify-start sm:gap-3'>
                <Skeleton className='h-4 w-24' />
                <Skeleton className='h-4 w-36' />
              </div>
            </div>
          </div>
          <div className='grid grid-cols-1 gap-3 sm:grid-cols-3'>
            {['balance', 'usage', 'requests'].map((key) => (
              <div
                key={key}
                className='bg-background/80 rounded-[18px] px-4 py-3.5 dark:bg-white/[0.04]'
              >
                <Skeleton className='h-3.5 w-20' />
                <Skeleton className='mt-2.5 h-7 w-24' />
                <Skeleton className='mt-1.5 h-3.5 w-28' />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    )
  }

  if (!profile) return null

  const displayName = getDisplayName(profile)
  const avatarName = profile.username || displayName
  const avatarFallback = getUserAvatarFallback(avatarName)
  const avatarFallbackStyle = getUserAvatarStyle(avatarName)
  const roleLabel = getRoleLabel(profile.role)
  const stats = [
    {
      label: t('Current Balance'),
      value: formatQuota(profile.quota),
      description: t('Remaining quota'),
      icon: WalletCards,
      iconColor: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      label: t('Total Usage'),
      value: formatQuota(profile.used_quota),
      description: t('Total consumed quota'),
      icon: BarChart3,
      iconColor: 'text-primary',
    },
    {
      label: t('API Requests'),
      value: formatCompactNumber(profile.request_count),
      description: t('Total requests made'),
      icon: Activity,
      iconColor: 'text-violet-500 dark:text-violet-400',
    },
  ]

  return (
    <Card
      data-card-hover='false'
      className='gap-0 overflow-hidden rounded-[26px] py-0 shadow-[0_2px_20px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.045] dark:ring-white/[0.08]'
    >
      <CardContent className='space-y-5 p-5 sm:p-6'>
        <div className='flex items-center gap-4 text-left'>
          <Avatar className='ring-background size-14 rounded-full text-base ring-2 sm:size-18 sm:text-xl sm:ring-4'>
            <AvatarFallback
              className='rounded-full font-semibold text-white'
              style={avatarFallbackStyle}
            >
              {avatarFallback}
            </AvatarFallback>
          </Avatar>

          <div className='min-w-0 flex-1 space-y-1.5'>
            <div className='flex min-w-0 flex-wrap items-center gap-2'>
              <h1 className='truncate text-xl font-semibold tracking-[-0.025em] sm:text-2xl'>
                {displayName}
              </h1>
              <StatusBadge
                label={roleLabel}
                variant='neutral'
                copyable={false}
              />
              <StatusBadge
                label={`${t('User ID')} ${profile.id}`}
                variant='info'
                copyText={String(profile.id)}
              />
            </div>

            <div className='text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:gap-x-3 sm:text-sm'>
              <span className='truncate'>@{profile.username}</span>
              {profile.email && (
                <>
                  <span className='opacity-40'>·</span>
                  <span className='truncate'>{profile.email}</span>
                </>
              )}
              {profile.group && (
                <>
                  <span className='opacity-40'>·</span>
                  <span className='truncate'>{profile.group}</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className='grid grid-cols-1 gap-3 sm:grid-cols-3'>
          {stats.map((item) => (
            <div
              key={item.label}
              className='bg-background/85 min-w-0 rounded-[18px] px-4 py-3.5 ring-1 ring-black/[0.045] dark:bg-white/[0.04] dark:ring-white/[0.06]'
            >
              <div className='flex items-center gap-2'>
                <item.icon
                  className={`size-3.5 shrink-0 ${item.iconColor}`}
                  aria-hidden='true'
                />
                <div className='text-muted-foreground truncate text-xs font-medium'>
                  {item.label}
                </div>
              </div>

              <div className='text-foreground mt-2 truncate text-xl font-semibold tracking-[-0.02em] tabular-nums sm:text-2xl'>
                {item.value}
              </div>
              <div className='text-muted-foreground/70 mt-0.5 truncate text-xs'>
                {item.description}
              </div>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
