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
import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { PublicLayout } from '@/components/layout'
import { PageTransition } from '@/components/page-transition'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import { getChannelStatus } from './api'
import { ModelStatusList } from './components/model-status-list'

export function ChannelStatus() {
  const { t } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
  const { data, isFetching, isLoading, isError, refetch } = useQuery({
    queryKey: ['channel-status', user?.id, user?.role, user?.group],
    queryFn: getChannelStatus,
    refetchInterval: 30 * 60_000,
    refetchOnWindowFocus: true,
    staleTime: 30_000,
    retry: 1,
  })
  const updated = data && new Date(data.updated_at * 1000)
  return (
    <PublicLayout showMainContainer={false}>
      <PageTransition className='min-h-full'>
        {/* Apple System Status White/Black Hero Stage */}
        <section className='border-b border-black/[0.05] bg-white px-4 pt-10 pb-9 sm:px-6 sm:pt-14 sm:pb-11 dark:border-white/[0.08] dark:bg-black'>
          <div className='mx-auto flex max-w-3xl flex-col items-center text-center'>
            <h1 className='text-foreground text-[clamp(2rem,4vw,2.9rem)] leading-[1.08] font-semibold tracking-[-0.035em]'>
              {t('Channel status')}
            </h1>
            <p className='text-muted-foreground mt-3 max-w-xl text-[15px] leading-relaxed sm:text-[17px]'>
              {t(
                'Based on actual requests over the last 24 hours. Updates every 30 minutes.'
              )}
            </p>
            <div className='mt-6 flex flex-wrap items-center justify-center gap-3'>
              {updated && (
                <span className='text-muted-foreground text-xs'>
                  {t('Updated')}{' '}
                  <time
                    dateTime={updated.toISOString()}
                    className='text-foreground/80 font-medium tabular-nums'
                  >
                    {updated.toLocaleTimeString(undefined, {
                      hourCycle: 'h23',
                    })}
                  </time>
                </span>
              )}
              <Button
                type='button'
                variant='ghost'
                size='sm'
                disabled={isFetching}
                onClick={() => void refetch()}
                className='bg-background text-foreground hover:bg-muted h-8.5 gap-1.5 rounded-full px-4 text-xs font-medium shadow-none dark:bg-white/[0.08] dark:hover:bg-white/[0.14]'
              >
                <RefreshCw
                  aria-hidden
                  className={cn(
                    'size-3.5',
                    isFetching && 'motion-safe:animate-spin'
                  )}
                />
                {isError ? t('Retry') : t('Refresh')}
              </Button>
            </div>
          </div>
        </section>

        {/* Telemetry Showcase Canvas */}
        <main className='mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10'>
          <div className='space-y-6'>
            {isLoading && (
              <div
                role='status'
                aria-label={t('Loading...')}
                className='space-y-5'
              >
                <Skeleton className='h-36 w-full rounded-[28px]' />
                <div className='grid grid-cols-1 gap-4 lg:grid-cols-2'>
                  <Skeleton className='h-44 w-full rounded-[24px]' />
                  <Skeleton className='h-44 w-full rounded-[24px]' />
                  <Skeleton className='h-44 w-full rounded-[24px]' />
                  <Skeleton className='h-44 w-full rounded-[24px]' />
                </div>
              </div>
            )}
            {isError && (
              <p
                role='alert'
                className='bg-card text-destructive rounded-[20px] px-5 py-4 text-sm ring-1 ring-red-500/20'
              >
                {data
                  ? t('Refresh failed. Showing the last successful update.')
                  : t('Failed to load channel status')}
              </p>
            )}
            {data && <ModelStatusList snapshot={data} />}
          </div>
        </main>
      </PageTransition>
    </PublicLayout>
  )
}
