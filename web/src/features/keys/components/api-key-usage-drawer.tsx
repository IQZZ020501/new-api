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
import { useNavigate } from '@tanstack/react-router'
import {
  Activity,
  AlertCircle,
  BarChart3,
  Cpu,
  FileText,
  Hash,
  RefreshCw,
  WalletCards,
} from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import {
  sideDrawerContentClassName,
  sideDrawerFooterClassName,
  sideDrawerFormClassName,
  sideDrawerHeaderClassName,
} from '@/components/drawer-layout'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { toIntlLocale } from '@/i18n/languages'
import { formatCompactNumber, formatNumber, formatQuota } from '@/lib/format'
import { cn } from '@/lib/utils'

import { getTokenUsageDetail } from '../api'
import { API_KEY_STATUSES, ERROR_MESSAGES } from '../constants'
import type { ApiKey, TokenUsageDailyPoint } from '../types'
import { TokenUsageDaysSwitcher } from './api-key-usage-controls'
import { useApiKeys } from './api-keys-provider'

type TrendMetric = 'quota' | 'requests' | 'tokens'

const TREND_METRIC_OPTIONS: ReadonlyArray<{
  value: TrendMetric
  labelKey: string
}> = [
  { value: 'quota', labelKey: 'Quota' },
  { value: 'requests', labelKey: 'Requests' },
  { value: 'tokens', labelKey: 'Tokens' },
]

const CHART_METRIC_COLOR: Record<TrendMetric, string> = {
  quota: '#0071E3',
  requests: '#10B981',
  tokens: '#8B5CF6',
}

function getMetricValue(
  point: TokenUsageDailyPoint,
  metric: TrendMetric
): number {
  if (metric === 'requests') return point.request_count
  if (metric === 'tokens') return point.total_tokens
  return point.quota
}

function formatAxisTick(
  value: number,
  metric: TrendMetric,
  locale: Intl.LocalesArgument
): string {
  if (metric === 'quota') return formatQuota(value)
  return formatCompactNumber(value, locale)
}

function formatShortDate(date: string): string {
  const parts = date.split('-')
  if (parts.length === 3) {
    return `${parts[1]}-${parts[2]}`
  }
  return date
}

interface DailyTooltipPayloadItem {
  payload?: TokenUsageDailyPoint
}

function DailyUsageTooltip(props: {
  active?: boolean
  payload?: DailyTooltipPayloadItem[]
  locale: Intl.LocalesArgument
}) {
  const { t } = useTranslation()
  const point = props.payload?.[0]?.payload
  if (!props.active || !point) return null

  return (
    <div className='bg-popover text-popover-foreground border-border min-w-44 rounded-xl border px-3 py-2.5 text-xs shadow-lg'>
      <div className='text-muted-foreground mb-1.5 font-mono text-[11px]'>
        {point.date}
      </div>
      <div className='space-y-1'>
        <div className='flex items-center justify-between gap-4'>
          <span className='text-muted-foreground'>{t('Quota')}</span>
          <span className='font-mono font-medium tabular-nums'>
            {formatQuota(point.quota)}
          </span>
        </div>
        <div className='flex items-center justify-between gap-4'>
          <span className='text-muted-foreground'>{t('Requests')}</span>
          <span className='font-mono font-medium tabular-nums'>
            {formatNumber(point.request_count, props.locale)}
          </span>
        </div>
        <div className='flex items-center justify-between gap-4'>
          <span className='text-muted-foreground'>{t('Tokens')}</span>
          <span className='font-mono font-medium tabular-nums'>
            {formatNumber(point.total_tokens, props.locale)}
          </span>
        </div>
      </div>
    </div>
  )
}

function UsageDrawerSkeleton() {
  return (
    <div className='shrink-0 space-y-5'>
      <div className='bg-card grid grid-cols-3 divide-x rounded-[20px] border'>
        {['quota', 'requests', 'tokens'].map((key) => (
          <div key={key} className='space-y-2 p-4'>
            <Skeleton className='h-3.5 w-16' />
            <Skeleton className='h-6 w-20' />
            <Skeleton className='h-3 w-24' />
          </div>
        ))}
      </div>
      <div className='bg-card space-y-3 rounded-[20px] border p-4'>
        <div className='flex items-center justify-between'>
          <Skeleton className='h-4 w-28' />
          <Skeleton className='h-7 w-44 rounded-full' />
        </div>
        <Skeleton className='h-52 w-full rounded-xl' />
      </div>
      <div className='bg-card space-y-3 rounded-[20px] border p-4'>
        <Skeleton className='h-4 w-32' />
        <Skeleton className='h-12 w-full rounded-xl' />
        <Skeleton className='h-12 w-full rounded-xl' />
      </div>
    </div>
  )
}

type ApiKeyUsageDrawerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  apiKey?: ApiKey | null
}

export function ApiKeyUsageDrawer(props: ApiKeyUsageDrawerProps) {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const { usageDays, setUsageDays } = useApiKeys()
  const [metric, setMetric] = useState<TrendMetric>('quota')
  const gradientId = useId().replaceAll(':', '')
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  const apiKey = props.apiKey
  const tokenId = apiKey?.id

  const detailQuery = useQuery({
    queryKey: ['key-usage-detail', tokenId, usageDays],
    queryFn: async () => {
      if (!tokenId) throw new Error(t(ERROR_MESSAGES.USAGE_LOAD_FAILED))
      const res = await getTokenUsageDetail(tokenId, usageDays)
      if (!res.success || !res.data) {
        throw new Error(res.message || t(ERROR_MESSAGES.USAGE_LOAD_FAILED))
      }
      return res.data
    },
    enabled: props.open && Boolean(tokenId),
    staleTime: 30_000,
  })

  const detail = detailQuery.data
  const chartData = useMemo(() => {
    if (!detail) return []
    return detail.daily.map((point) => ({
      ...point,
      value: getMetricValue(point, metric),
    }))
  }, [detail, metric])

  const statusConfig = apiKey ? API_KEY_STATUSES[apiKey.status] : undefined
  const dateRangeLabel =
    detail && detail.daily.length > 0
      ? `${detail.daily[0].date} ~ ${detail.daily.at(-1)?.date ?? detail.daily[0].date}`
      : null

  const handleViewUsageLogs = () => {
    if (!apiKey) return
    void navigate({
      to: '/usage-logs/$section',
      params: { section: 'common' },
      search: {
        token: apiKey.name,
        ...(detail
          ? {
              startTime: detail.start_timestamp * 1000,
              endTime: detail.end_timestamp * 1000,
            }
          : {}),
      },
    })
    props.onOpenChange(false)
  }

  const metricColor = CHART_METRIC_COLOR[metric]

  return (
    <Sheet open={props.open} onOpenChange={props.onOpenChange}>
      <SheetContent className={sideDrawerContentClassName('sm:max-w-xl')}>
        <SheetHeader className={sideDrawerHeaderClassName('space-y-3')}>
          <div className='flex flex-wrap items-start justify-between gap-2 pr-8'>
            <div className='min-w-0 space-y-1'>
              <div className='flex flex-wrap items-center gap-2'>
                <SheetTitle className='truncate text-base'>
                  {apiKey?.name || t('API Key Usage')}
                </SheetTitle>
                {statusConfig && (
                  <StatusBadge
                    label={t(statusConfig.label)}
                    variant={statusConfig.variant}
                    copyable={false}
                  />
                )}
              </div>
              <SheetDescription className='font-mono text-xs'>
                {apiKey?.key
                  ? `sk-${apiKey.key}`
                  : t('Usage analytics for this API key')}
              </SheetDescription>
            </div>
          </div>

          <div className='flex flex-wrap items-center justify-between gap-2'>
            <TokenUsageDaysSwitcher value={usageDays} onChange={setUsageDays} />
            <Button
              type='button'
              variant='outline'
              size='sm'
              onClick={() => void detailQuery.refetch()}
              disabled={detailQuery.isFetching}
              className='h-7 gap-1.5 rounded-full px-3 text-xs'
            >
              <RefreshCw
                className={cn(
                  'size-3.5',
                  detailQuery.isFetching && 'animate-spin'
                )}
                aria-hidden='true'
              />
              {t('Refresh')}
            </Button>
          </div>
        </SheetHeader>

        <div className={sideDrawerFormClassName('gap-5')}>
          {detailQuery.isLoading && <UsageDrawerSkeleton />}

          {!detailQuery.isLoading && detailQuery.isError && (
            <div
              role='alert'
              className='bg-card border-destructive/30 flex shrink-0 flex-col items-center gap-3 rounded-[20px] border p-6 text-center'
            >
              <AlertCircle
                className='text-destructive size-7'
                aria-hidden='true'
              />
              <div className='space-y-1'>
                <div className='text-sm font-medium'>
                  {t(ERROR_MESSAGES.USAGE_LOAD_FAILED)}
                </div>
                <div className='text-muted-foreground text-xs'>
                  {detailQuery.error instanceof Error
                    ? detailQuery.error.message
                    : t(ERROR_MESSAGES.UNEXPECTED)}
                </div>
              </div>
              <Button
                type='button'
                variant='outline'
                size='sm'
                onClick={() => void detailQuery.refetch()}
              >
                {t('Retry')}
              </Button>
            </div>
          )}

          {!detailQuery.isLoading && !detailQuery.isError && detail && (
            <>
              {/* KPI Strip */}
              <div
                data-testid='key-usage-kpi-strip'
                className='bg-card divide-border/60 grid shrink-0 grid-cols-1 divide-y overflow-hidden rounded-[20px] border sm:grid-cols-3 sm:divide-x sm:divide-y-0'
              >
                <div className='min-w-0 p-4'>
                  <div className='text-muted-foreground flex items-center gap-1.5 text-xs'>
                    <WalletCards className='size-3.5' aria-hidden='true' />
                    <span>{t('Quota Used')}</span>
                  </div>
                  <div className='mt-1.5 truncate font-mono text-lg font-semibold tabular-nums'>
                    {formatQuota(detail.summary.quota)}
                  </div>
                  <div className='text-muted-foreground mt-0.5 text-[11px]'>
                    {t('Last {{days}}d', { days: detail.days })}
                  </div>
                </div>

                <div className='min-w-0 p-4'>
                  <div className='text-muted-foreground flex items-center gap-1.5 text-xs'>
                    <Activity className='size-3.5' aria-hidden='true' />
                    <span>{t('Requests')}</span>
                  </div>
                  <div
                    className='mt-1.5 truncate font-mono text-lg font-semibold tabular-nums'
                    title={formatNumber(detail.summary.request_count, locale)}
                  >
                    {formatNumber(detail.summary.request_count, locale)}
                  </div>
                  <div className='text-muted-foreground mt-0.5 text-[11px]'>
                    {t('Avg {{count}}/day', {
                      count: formatNumber(
                        Math.round(detail.summary.request_count / detail.days),
                        locale
                      ),
                    })}
                  </div>
                </div>

                <div className='min-w-0 p-4'>
                  <div className='text-muted-foreground flex items-center gap-1.5 text-xs'>
                    <Hash className='size-3.5' aria-hidden='true' />
                    <span>{t('Total Tokens')}</span>
                  </div>
                  <div
                    className='mt-1.5 truncate font-mono text-lg font-semibold tabular-nums'
                    title={formatNumber(detail.summary.total_tokens, locale)}
                  >
                    {formatCompactNumber(detail.summary.total_tokens, locale)}
                  </div>
                  <div className='text-muted-foreground mt-0.5 truncate text-[11px] tabular-nums'>
                    {t('In {{input}} · Out {{output}}', {
                      input: formatCompactNumber(
                        detail.summary.prompt_tokens,
                        locale
                      ),
                      output: formatCompactNumber(
                        detail.summary.completion_tokens,
                        locale
                      ),
                    })}
                  </div>
                </div>
              </div>

              {/* Daily Trend Chart */}
              <section className='bg-card shrink-0 overflow-hidden rounded-[20px] border'>
                <div className='border-border/60 flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3'>
                  <div className='flex items-center gap-2'>
                    <BarChart3
                      className='text-muted-foreground size-4'
                      aria-hidden='true'
                    />
                    <h3 className='text-sm font-semibold'>
                      {t('Daily Trend')}
                    </h3>
                  </div>

                  <div
                    role='group'
                    aria-label={t('Trend Metric')}
                    className='bg-foreground/[0.06] inline-flex items-center rounded-full p-0.5'
                  >
                    {TREND_METRIC_OPTIONS.map((option) => {
                      const active = metric === option.value
                      return (
                        <button
                          key={option.value}
                          type='button'
                          aria-pressed={active}
                          onClick={() => setMetric(option.value)}
                          className={cn(
                            'rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors',
                            active
                              ? 'bg-card text-foreground shadow-xs'
                              : 'text-muted-foreground hover:text-foreground'
                          )}
                        >
                          {t(option.labelKey)}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className='p-4'>
                  {detail.summary.request_count === 0 ? (
                    <Empty className='border-none py-6'>
                      <EmptyHeader>
                        <EmptyMedia variant='icon'>
                          <BarChart3 className='size-5' />
                        </EmptyMedia>
                        <EmptyTitle className='text-sm'>
                          {t('No usage data')}
                        </EmptyTitle>
                        <EmptyDescription className='text-xs'>
                          {t(
                            'No API calls recorded for this key in the last {{days}} days.',
                            { days: detail.days }
                          )}
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  ) : (
                    <div className='h-60 min-h-60 w-full'>
                      <ResponsiveContainer width='100%' height='100%'>
                        <AreaChart
                          data={chartData}
                          margin={{ top: 10, right: 12, left: 4, bottom: 4 }}
                        >
                          <defs>
                            <linearGradient
                              id={`tokenUsageArea-${gradientId}`}
                              x1='0'
                              y1='0'
                              x2='0'
                              y2='1'
                            >
                              <stop
                                offset='5%'
                                stopColor={metricColor}
                                stopOpacity={0.28}
                              />
                              <stop
                                offset='95%'
                                stopColor={metricColor}
                                stopOpacity={0.02}
                              />
                            </linearGradient>
                          </defs>
                          <CartesianGrid
                            strokeDasharray='3 3'
                            vertical={false}
                            stroke='currentColor'
                            strokeOpacity={0.12}
                          />
                          <XAxis
                            dataKey='date'
                            height={24}
                            padding={{ left: 6, right: 6 }}
                            tickFormatter={formatShortDate}
                            tick={{ fontSize: 11 }}
                            tickLine={false}
                            axisLine={false}
                            minTickGap={16}
                          />
                          <YAxis
                            width={64}
                            domain={[0, 'auto']}
                            tickFormatter={(val) =>
                              formatAxisTick(Number(val), metric, locale)
                            }
                            tick={{ fontSize: 11 }}
                            tickLine={false}
                            axisLine={false}
                          />
                          <Tooltip
                            content={<DailyUsageTooltip locale={locale} />}
                          />
                          <Area
                            type='monotone'
                            dataKey='value'
                            stroke={metricColor}
                            strokeWidth={2}
                            fill={`url(#tokenUsageArea-${gradientId})`}
                            dot={
                              detail.days <= 15
                                ? { r: 3, fill: metricColor, strokeWidth: 0 }
                                : false
                            }
                            activeDot={{ r: 4 }}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  )}
                </div>
              </section>

              {/* Model Breakdown */}
              <section className='bg-card shrink-0 overflow-hidden rounded-[20px] border'>
                <div className='border-border/60 flex items-center justify-between gap-2 border-b px-4 py-3'>
                  <div className='flex items-center gap-2'>
                    <Cpu
                      className='text-muted-foreground size-4'
                      aria-hidden='true'
                    />
                    <h3 className='text-sm font-semibold'>
                      {t('Model Breakdown')}
                    </h3>
                  </div>
                  <span className='text-muted-foreground font-mono text-xs tabular-nums'>
                    {detail.models.length}
                  </span>
                </div>

                {detail.models.length === 0 ? (
                  <div className='text-muted-foreground px-4 py-6 text-center text-xs'>
                    {t('No model calls in this period')}
                  </div>
                ) : (
                  <div className='divide-border/50 divide-y'>
                    {detail.models.map((item) => {
                      let shareRatio = 0
                      if (detail.summary.quota > 0) {
                        shareRatio = item.quota / detail.summary.quota
                      } else if (detail.summary.request_count > 0) {
                        shareRatio =
                          item.request_count / detail.summary.request_count
                      }
                      const sharePct = Math.min(
                        100,
                        Math.max(0, shareRatio * 100)
                      )

                      return (
                        <div
                          key={item.model_name || '__unknown__'}
                          className='space-y-2 px-4 py-3'
                        >
                          <div className='flex items-baseline justify-between gap-3'>
                            <span
                              className='min-w-0 truncate font-mono text-xs font-medium'
                              title={item.model_name || t('Unknown Model')}
                            >
                              {item.model_name || t('Unknown Model')}
                            </span>
                            <div className='flex shrink-0 items-baseline gap-2 tabular-nums'>
                              <span className='font-mono text-xs font-semibold'>
                                {formatQuota(item.quota)}
                              </span>
                              <span className='text-muted-foreground font-mono text-[11px]'>
                                {sharePct.toFixed(1)}%
                              </span>
                            </div>
                          </div>

                          <div className='bg-muted h-1.5 w-full overflow-hidden rounded-full'>
                            <div
                              className='bg-primary h-full rounded-full transition-all'
                              style={{ width: `${sharePct}%` }}
                            />
                          </div>

                          <div className='text-muted-foreground flex items-center justify-between text-[11px] tabular-nums'>
                            <span>
                              {t('{{requests}} reqs', {
                                requests: formatNumber(
                                  item.request_count,
                                  locale
                                ),
                              })}
                            </span>
                            <span>
                              {t('{{tokens}} tokens', {
                                tokens: formatCompactNumber(
                                  item.total_tokens,
                                  locale
                                ),
                              })}
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            </>
          )}
        </div>

        <SheetFooter
          className={sideDrawerFooterClassName(
            'sm:items-center sm:justify-between'
          )}
        >
          <div className='text-muted-foreground hidden font-mono text-[11px] sm:block'>
            {dateRangeLabel}
          </div>
          <div className='col-span-2 flex items-center justify-end gap-2 sm:col-span-1'>
            <SheetClose render={<Button variant='outline' size='sm' />}>
              {t('Close')}
            </SheetClose>
            <Button
              type='button'
              size='sm'
              onClick={handleViewUsageLogs}
              disabled={!apiKey}
              className='gap-1.5'
            >
              <FileText className='size-3.5' aria-hidden='true' />
              {t('View Usage Logs')}
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
