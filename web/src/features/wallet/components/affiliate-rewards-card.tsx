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
import { Share2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { CopyButton } from '@/components/copy-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { formatQuota } from '@/lib/format'

import type { UserWalletData } from '../types'

interface AffiliateRewardsCardProps {
  user: UserWalletData | null
  affiliateLink: string
  onTransfer: () => void
  complianceConfirmed?: boolean
  loading?: boolean
}

export function AffiliateRewardsCard(props: AffiliateRewardsCardProps) {
  const { t } = useTranslation()
  const complianceConfirmed = props.complianceConfirmed ?? true

  if (props.loading) {
    return (
      <section className='bg-card rounded-[24px] p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] dark:ring-white/[0.08]'>
        <div className='grid gap-4 lg:grid-cols-[minmax(220px,1fr)_minmax(220px,0.72fr)_minmax(320px,1.15fr)] lg:items-center'>
          <div>
            <Skeleton className='h-5 w-32' />
            <Skeleton className='mt-2 h-4 w-48' />
          </div>
          <Skeleton className='h-14 rounded-[14px]' />
          <Skeleton className='h-10 rounded-full' />
        </div>
      </section>
    )
  }

  const hasRewards = (props.user?.aff_quota ?? 0) > 0

  return (
    <section className='bg-card rounded-[24px] p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] sm:px-7 sm:py-5 dark:ring-white/[0.08]'>
      <div className='grid gap-4 lg:grid-cols-[minmax(200px,1fr)_minmax(210px,0.75fr)_minmax(280px,1fr)] lg:items-center'>
        <div className='min-w-0'>
          <h3 className='text-foreground flex items-center gap-2 text-[15px] font-semibold tracking-[-0.015em]'>
            <Share2 className='text-primary size-4 shrink-0' />
            <span className='truncate'>{t('Referral Program')}</span>
          </h3>
          <p className='text-muted-foreground mt-1 line-clamp-1 text-xs'>
            {t(
              'Earn rewards when users join through your referral link. Transfer accumulated rewards to your balance anytime.'
            )}
          </p>
        </div>

        <div className='bg-background/85 grid grid-cols-3 gap-2 rounded-[16px] px-3 py-2.5 text-center dark:bg-white/[0.04]'>
          {[
            [t('Pending'), formatQuota(props.user?.aff_quota ?? 0)],
            [
              t('Total Earned'),
              formatQuota(props.user?.aff_history_quota ?? 0),
            ],
            [t('Invites'), String(props.user?.aff_count ?? 0)],
          ].map(([label, value]) => (
            <div key={label} className='min-w-0'>
              <div className='text-muted-foreground truncate text-[11px]'>
                {label}
              </div>
              <div className='text-foreground mt-0.5 truncate font-mono text-sm font-semibold tabular-nums'>
                {value}
              </div>
            </div>
          ))}
        </div>

        <div className='flex items-center gap-2'>
          <Input
            value={props.affiliateLink}
            readOnly
            className='bg-background/90 h-9.5 min-w-0 flex-1 rounded-full border-0 px-4 font-mono text-xs ring-1 ring-black/[0.08] dark:bg-white/[0.05] dark:ring-white/[0.12]'
          />
          <CopyButton
            value={props.affiliateLink}
            variant='ghost'
            className='bg-background/90 hover:bg-muted size-9.5 shrink-0 rounded-full ring-1 ring-black/[0.08] dark:bg-white/[0.06] dark:ring-white/[0.12]'
            iconClassName='size-4'
            tooltip={t('Copy referral link')}
            aria-label={t('Copy referral link')}
          />
          {hasRewards && (
            <Button
              type='button'
              onClick={props.onTransfer}
              disabled={!complianceConfirmed}
              className='h-9.5 shrink-0 rounded-full px-4 text-xs font-medium shadow-none'
              size='sm'
            >
              {t('Transfer to Balance')}
            </Button>
          )}
        </div>
        {!complianceConfirmed ? (
          <p className='text-muted-foreground text-xs lg:col-span-3'>
            {t(
              'Referral reward transfer is disabled until the administrator confirms compliance terms.'
            )}
          </p>
        ) : null}
      </div>
    </section>
  )
}
