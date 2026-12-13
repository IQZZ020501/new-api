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

import { Skeleton } from '@/components/ui/skeleton'
import { formatQuota } from '@/lib/format'

import type { UserWalletData } from '../types'

interface WalletStatsCardProps {
  user: UserWalletData | null
  loading?: boolean
}

export function WalletStatsCard(props: WalletStatsCardProps) {
  const { t } = useTranslation()

  if (props.loading) {
    return (
      <div className='bg-card flex h-full flex-col justify-between gap-6 rounded-[24px] p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] sm:p-7 dark:ring-white/[0.08]'>
        <div>
          <Skeleton className='h-4 w-20' />
          <Skeleton className='mt-3 h-11 w-32' />
          <Skeleton className='mt-2 h-3.5 w-24' />
        </div>
        <div className='grid grid-cols-2 gap-3'>
          <Skeleton className='h-20 rounded-[16px]' />
          <Skeleton className='h-20 rounded-[16px]' />
        </div>
      </div>
    )
  }

  const secondaryStats = [
    {
      key: 'usage',
      label: t('Total Usage'),
      value: formatQuota(props.user?.used_quota ?? 0),
      description: t('Total consumed quota'),
      icon: BarChart3,
    },
    {
      key: 'requests',
      label: t('API Requests'),
      value: (props.user?.request_count ?? 0).toLocaleString(),
      description: t('Total requests made'),
      icon: Activity,
    },
  ]

  return (
    <div className='bg-card flex h-full flex-col justify-between gap-6 rounded-[24px] p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] sm:p-7 dark:ring-white/[0.08]'>
      <div>
        <div className='text-muted-foreground flex items-center gap-2 text-xs font-medium'>
          <WalletCards className='text-primary size-4 shrink-0' />
          <span>{t('Current Balance')}</span>
        </div>
        <div className='text-foreground mt-2.5 text-[clamp(2.25rem,3.6vw,3rem)] leading-[1.05] font-semibold tracking-[-0.035em] break-all tabular-nums'>
          {formatQuota(props.user?.quota ?? 0)}
        </div>
        <p className='text-muted-foreground mt-1.5 text-xs'>
          {t('Remaining quota')}
        </p>
      </div>

      <div className='grid grid-cols-2 gap-3'>
        {secondaryStats.map((item) => {
          const Icon = item.icon
          return (
            <div
              key={item.key}
              className='bg-background/85 flex min-w-0 flex-col justify-between rounded-[16px] p-4 dark:bg-white/[0.04]'
            >
              <div className='text-muted-foreground flex items-center gap-1.5 text-xs font-medium'>
                <Icon className='size-3.5 shrink-0 opacity-80' />
                <span className='truncate'>{item.label}</span>
              </div>
              <div className='text-foreground mt-2 truncate font-mono text-lg font-semibold tracking-tight tabular-nums sm:text-xl'>
                {item.value}
              </div>
              <div className='text-muted-foreground/75 mt-0.5 truncate text-[11px]'>
                {item.description}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
