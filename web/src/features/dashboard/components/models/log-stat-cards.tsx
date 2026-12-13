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
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { getDailyCacheRate, getUserQuotaDates } from '@/features/dashboard/api'
import { useModelStatCardsConfig } from '@/features/dashboard/hooks/use-dashboard-config'
import {
  buildQueryParams,
  calculateDashboardStats,
  getDefaultDays,
} from '@/features/dashboard/lib'
import type {
  QuotaDataItem,
  DashboardFilters,
} from '@/features/dashboard/types'
import { formatUptimePct } from '@/features/performance-metrics/lib/format'
import { toIntlLocale } from '@/i18n/languages'
import { formatCompactNumber, formatNumber, formatQuota } from '@/lib/format'
import { cacheRateRefreshInterval, computeTimeRange } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

interface LogStatCardsProps {
  filters?: DashboardFilters
  onDataUpdate?: (data: QuotaDataItem[], loading: boolean) => void
}

const MAX_INLINE_STAT_CHARS = 9

function formatStatValue(
  key: string,
  value: number | undefined,
  locale: Intl.LocalesArgument
) {
  if (value == null) return { displayValue: '—', fullValue: '—' }
  if (key === 'quota' || key === 'cacheRate') {
    const text = key === 'quota' ? formatQuota(value) : formatUptimePct(value)
    return { displayValue: text, fullValue: text }
  }
  const fullValue = formatNumber(value, locale)
  const displayValue =
    fullValue.length > MAX_INLINE_STAT_CHARS
      ? formatCompactNumber(value, locale)
      : fullValue

  return {
    displayValue,
    fullValue,
  }
}

export function LogStatCards(props: LogStatCardsProps) {
  const { t, i18n } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
  const isAdmin = !!(user?.role && user.role >= 10)
  const selectedUsername = isAdmin
    ? props.filters?.username || undefined
    : undefined
  const statCardsConfig = useModelStatCardsConfig(selectedUsername)
  const daily = useQuery({
    queryKey: ['daily-cache-rate', user?.id, selectedUsername],
    queryFn: () => getDailyCacheRate(selectedUsername),
    enabled: Boolean(user?.id),
    refetchInterval: (query) =>
      cacheRateRefreshInterval(query.state.data?.cache_reset_at),
    refetchOnWindowFocus: 'always',
    staleTime: 0,
    retry: 1,
  })
  const [stats, setStats] = useState<{
    totalQuota: number
    totalCount: number
    totalTokens: number
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const [timeRangeMinutes, setTimeRangeMinutes] = useState(0)

  const { filters, onDataUpdate } = props

  useEffect(() => {
    const abortController = new AbortController()
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true)

    setError(false)
    onDataUpdate?.([], true)

    const timeRange = computeTimeRange(
      getDefaultDays(filters?.time_granularity),
      filters?.start_timestamp,
      filters?.end_timestamp
    )
    const timeDiff = (timeRange.end_timestamp - timeRange.start_timestamp) / 60
    setTimeRangeMinutes(timeDiff)

    const params = buildQueryParams(timeRange, filters)
    void getUserQuotaDates(params, isAdmin)
      .then((res) => {
        if (abortController.signal.aborted) return
        const data = res?.data || []
        setStats(calculateDashboardStats(data))
        onDataUpdate?.(data, false)
      })
      .catch(() => {
        if (abortController.signal.aborted) return
        setStats(null)
        setError(true)
        onDataUpdate?.([], false)
      })
      .finally(() => {
        if (!abortController.signal.aborted) {
          setLoading(false)
        }
      })

    return () => {
      abortController.abort()
    }
  }, [filters, isAdmin, onDataUpdate, user?.id])

  const adaptedStats = {
    rpm: stats?.totalCount ?? 0,
    quota: stats?.totalQuota ?? 0,
    tpm: stats?.totalTokens ?? 0,
    cacheRate: daily.data?.cache_rate,
  }

  const items = statCardsConfig.map((config) => {
    const isCacheRate = config.key === 'cacheRate'
    const noRequests = isCacheRate && daily.data?.no_requests
    const rawValue = config.getValue(adaptedStats, timeRangeMinutes)
    const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
    const formatted = formatStatValue(config.key, rawValue, locale)
    let desc = config.description
    if (noRequests) {
      desc = t('No requests yet')
      if (selectedUsername) desc += ` · ${selectedUsername}`
    }

    return {
      key: config.key,
      title: config.title,
      value: noRequests ? '0%' : formatted.displayValue,
      fullValue: noRequests ? '0%' : formatted.fullValue,
      rawValue,
      desc,
      noRequests,
      loading: isCacheRate ? daily.isLoading : loading,
      error: isCacheRate ? daily.isError : error,
      icon: config.icon,
      iconTone: config.iconTone,
    }
  })

  return (
    <div className='bg-card @container/stats overflow-hidden rounded-[24px] shadow-[0_2px_20px_rgba(0,0,0,0.04)] dark:ring-1 dark:ring-white/[0.08]'>
      <div className='divide-border/50 grid min-w-0 grid-cols-2 divide-x divide-y @lg/stats:grid-cols-3 @4xl/stats:grid-cols-6 @4xl/stats:divide-y-0'>
        {items.map((it) => {
          const Icon = it.icon
          const highlightCache =
            it.key === 'cacheRate' &&
            !it.noRequests &&
            typeof it.rawValue === 'number' &&
            it.rawValue > 0
          let valueContent
          if (it.loading) {
            valueContent = (
              <div className='mt-1.5 flex flex-col gap-1 sm:mt-2 sm:gap-1.5'>
                <Skeleton className='h-5 w-16 sm:h-6 sm:w-20' />
                <Skeleton className='hidden h-3 w-24 max-w-full md:block' />
              </div>
            )
          } else if (it.error) {
            valueContent = (
              <>
                <div className='text-muted-foreground mt-1.5 font-mono text-base leading-tight font-medium tracking-tight tabular-nums sm:mt-2 sm:text-xl'>
                  --
                </div>
                <div className='text-muted-foreground/50 mt-1 hidden truncate text-[11px] md:block'>
                  {it.desc}
                </div>
              </>
            )
          } else {
            valueContent = (
              <>
                <div
                  className={cn(
                    'mt-1.5 max-w-full truncate font-mono text-base leading-tight font-medium tracking-[-0.02em] tabular-nums sm:mt-2 sm:text-xl',
                    highlightCache ? 'text-success' : 'text-foreground'
                  )}
                  title={it.fullValue}
                >
                  {it.value}
                </div>
                <div
                  className={cn(
                    'mt-1 truncate text-[11px]',
                    it.noRequests
                      ? 'text-muted-foreground'
                      : 'text-muted-foreground/65 hidden md:block'
                  )}
                  title={it.desc}
                >
                  {it.desc}
                </div>
              </>
            )
          }

          return (
            <div
              key={it.title}
              className='hover:bg-muted/20 min-w-0 px-3.5 py-3 transition-colors sm:px-5 sm:py-4 @4xl/stats:px-4 @5xl/stats:px-5'
            >
              <div className='text-muted-foreground flex min-w-0 items-center gap-1.5'>
                <Icon
                  className='size-3.5 shrink-0 opacity-70'
                  aria-hidden='true'
                />
                <div
                  className='truncate text-xs leading-4 font-medium'
                  title={it.title}
                >
                  {it.title}
                </div>
              </div>

              {valueContent}
            </div>
          )
        })}
      </div>
    </div>
  )
}
