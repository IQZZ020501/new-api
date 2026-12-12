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
import { cacheRateRefreshInterval } from '@/lib/time'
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
    refetchInterval: (query) =>
      cacheRateRefreshInterval(query.state.data?.cache_reset_at),
    refetchOnWindowFocus: 'always',
    staleTime: 0,
    retry: 1,
  })
  const updated = data && new Date(data.updated_at * 1000)
  return (
    <PublicLayout showMainContainer={false}>
      <main className='mx-auto w-full max-w-6xl px-4 pt-20 pb-12 sm:px-6 sm:pt-24'>
        <PageTransition className='space-y-6'>
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <div>
              <div className='flex flex-wrap items-center gap-3'>
                <h1 className='text-2xl font-semibold tracking-tight sm:text-[28px]'>
                  {t('Channel status')}
                </h1>
                {data && (
                  <span className='bg-muted text-muted-foreground rounded-md px-2 py-1 text-xs font-medium'>
                    {t('{{count}} models', { count: data.models.length })}
                  </span>
                )}
              </div>
              <p className='text-muted-foreground mt-2 text-sm'>
                {t('Based on actual requests. Updates every minute.')}
              </p>
            </div>
            <div className='flex items-center gap-3'>
              {updated && (
                <span className='text-muted-foreground text-xs'>
                  {t('Updated')}{' '}
                  <time
                    dateTime={updated.toISOString()}
                    className='tabular-nums'
                  >
                    {updated.toLocaleTimeString(undefined, {
                      hourCycle: 'h23',
                    })}
                  </time>
                </span>
              )}
              <Button
                variant='outline'
                disabled={isFetching}
                onClick={() => void refetch()}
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
          {isLoading && (
            <div
              role='status'
              aria-label={t('Loading...')}
              className='space-y-3'
            >
              <Skeleton className='h-9 w-64 max-w-full' />
              <Skeleton className='h-80 w-full rounded-xl' />
            </div>
          )}
          {isError && (
            <p
              role='alert'
              className='text-destructive rounded-lg border px-4 py-3 text-sm'
            >
              {data
                ? t('Refresh failed. Showing the last successful update.')
                : t('Failed to load channel status')}
            </p>
          )}
          {data && (
            <ModelStatusList
              snapshot={data}
              showMyCacheRate={Boolean(user?.id)}
            />
          )}
        </PageTransition>
      </main>
    </PublicLayout>
  )
}
