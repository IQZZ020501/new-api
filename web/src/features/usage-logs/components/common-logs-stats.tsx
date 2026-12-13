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
import { getRouteApi } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { formatCompactNumber, formatLogQuota, formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import { getLogStats, getUserLogStats } from '../api'
import { buildApiParams } from '../lib/utils'
import type { LogStatistics } from '../types'
import { useLogsViewScope, useUsageLogsContext } from './usage-logs-provider'

const route = getRouteApi('/_authenticated/usage-logs/$section')

function StatBadge(props: {
  label: string
  value: string | number
  accent: string
}) {
  return (
    <span className='border-border/60 bg-muted/35 inline-flex h-7 items-center gap-2 rounded-md border px-2.5 text-xs'>
      <span className={cn('size-1.5 rounded-full', props.accent)} />
      <span className='text-muted-foreground font-medium'>{props.label}</span>
      <span className='text-foreground font-mono font-medium tabular-nums'>
        {props.value}
      </span>
    </span>
  )
}

const TOKEN_DOT_COLORS = [
  'bg-primary/80',
  'bg-sky-500/80',
  'bg-emerald-500/80',
  'bg-amber-500/80',
  'bg-violet-500/80',
] as const

export function LogUsageSummary(props: {
  stats: LogStatistics
  sensitiveVisible: boolean
}) {
  const { t } = useTranslation()
  const { stats } = props
  const idle = stats.total_requests === 0
  let rate = '—'
  if (idle) {
    rate = '0%'
  } else if (stats.cache_rate != null) {
    rate = `${stats.cache_rate.toFixed(1)}%`
  }

  const items = [
    {
      label: t('Total requests made'),
      value: formatNumber(stats.total_requests, 'en-US'),
    },
    {
      label: t('Cost'),
      value: props.sensitiveVisible ? formatLogQuota(stats.quota) : '••••',
    },
    {
      label: t('Cache rate'),
      value: rate,
      note: idle ? t('No requests yet') : undefined,
      highlightSuccess:
        !idle && stats.cache_rate != null && stats.cache_rate > 0,
    },
    { label: t('Tokens'), tokens: stats.total_tokens },
    { label: t('Overall TPS'), value: stats.tps?.toFixed(1) ?? '—' },
    { label: t('Input'), tokens: stats.input_tokens },
    { label: t('Output'), tokens: stats.output_tokens },
    { label: t('Cache reads'), tokens: stats.cache_read_tokens },
    { label: t('Cache writes'), tokens: stats.cache_write_tokens },
    { label: t('Thinking'), tokens: stats.reasoning_tokens },
  ]

  const primaryItems = items.slice(0, 5)
  const tokenItems = items.slice(5)

  return (
    <div className='bg-background/85 @container/usage order-last mt-2.5 w-full min-w-0 overflow-hidden rounded-2xl dark:bg-white/[0.04]'>
      <dl aria-label={t('Usage summary')}>
        <div className='divide-border/50 grid grid-cols-2 divide-x divide-y @min-[38rem]/usage:grid-cols-5 @min-[38rem]/usage:divide-y-0'>
          {primaryItems.map((item) => {
            const displayValue =
              item.value ??
              (item.tokens == null
                ? '—'
                : formatCompactNumber(item.tokens, 'en-US'))

            return (
              <div
                key={item.label}
                className='hover:bg-muted/20 min-w-0 px-4 py-2 transition-colors sm:px-6'
              >
                <dt className='text-muted-foreground truncate text-[11px] font-medium'>
                  {item.label}
                </dt>
                <dd
                  className={cn(
                    'mt-0.5 truncate font-mono text-sm font-medium tracking-[-0.015em] tabular-nums',
                    item.highlightSuccess ? 'text-success' : 'text-foreground'
                  )}
                  title={
                    item.tokens != null
                      ? formatNumber(item.tokens, 'en-US')
                      : undefined
                  }
                >
                  {displayValue}
                  {item.note && (
                    <span className='text-muted-foreground ms-1.5 font-sans text-[11px] font-normal'>
                      {item.note}
                    </span>
                  )}
                </dd>
              </div>
            )
          })}
        </div>
        <div className='border-border/45 flex flex-wrap items-center gap-x-5 gap-y-1 border-t px-4 py-1.5 text-[11px] sm:px-6'>
          {tokenItems.map((item, idx) => {
            const displayValue =
              item.value ??
              (item.tokens == null
                ? '—'
                : formatCompactNumber(item.tokens, 'en-US'))
            return (
              <div
                key={item.label}
                className='flex min-w-0 items-center gap-1.5'
              >
                <span
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    TOKEN_DOT_COLORS[idx] ?? 'bg-muted-foreground'
                  )}
                  aria-hidden='true'
                />
                <dt className='text-muted-foreground'>{item.label}</dt>
                <dd
                  className='text-foreground font-mono font-medium tabular-nums'
                  title={
                    item.tokens != null
                      ? formatNumber(item.tokens, 'en-US')
                      : undefined
                  }
                >
                  {displayValue}
                </dd>
              </div>
            )
          })}
        </div>
      </dl>
    </div>
  )
}

export function CommonLogsStats() {
  const { t } = useTranslation()
  const { isAdminView: isAdmin } = useLogsViewScope()
  const userId = useAuthStore((s) => s.auth.user?.id)
  const searchParams = route.useSearch()
  const { sensitiveVisible } = useUsageLogsContext()
  const params = buildApiParams({ searchParams, isAdmin })
  const {
    data: stats,
    isLoading,
    isError,
  } = useQuery({
    queryKey: ['usage-logs-stats', userId, isAdmin, params],
    queryFn: async () => {
      const getStats = isAdmin ? getLogStats : getUserLogStats
      const result = await getStats(params)
      if (!result.success || result.data?.total_requests == null) {
        throw new Error(result.message)
      }
      return result.data
    },
    refetchInterval: () =>
      (params.end_timestamp ?? 0) * 1000 >= Date.now() ? 60_000 : false,
    refetchOnWindowFocus: true,
    retry: 1,
  })

  if (isLoading) {
    return <Skeleton className='order-last h-12 w-full rounded-md' />
  }
  if (isError || !stats) {
    return (
      <span role='alert' className='text-muted-foreground text-xs'>
        {t('Failed to load usage summary')}
      </span>
    )
  }
  return (
    <>
      <div className='flex flex-wrap items-center gap-2'>
        <StatBadge label={t('RPM')} value={stats.rpm} accent='bg-rose-500/65' />
        <StatBadge
          label={t('TPM')}
          value={stats.tpm}
          accent='bg-slate-400/70'
        />
      </div>
      <LogUsageSummary stats={stats} sensitiveVisible={sensitiveVisible} />
    </>
  )
}
