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
import { Link } from '@tanstack/react-router'
import {
  AlertTriangle,
  ArrowRight,
  Coins,
  ShieldAlert,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { useMemo, useState } from 'react'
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

import { SectionPageLayout } from '@/components/layout'
import { FadeIn } from '@/components/page-transition'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { getOperationsOverview } from '../api'
import {
  formatCompactCount,
  formatMoney,
  formatPercent,
  formatUSD,
  resolveTimeRange,
} from '../lib/format'
import type { OperationsTimePreset, ProfitStatus } from '../types'
import { OperationsTimeRangeBar } from './time-range-bar'

function profitStatusBadge(
  status: ProfitStatus,
  t: (key: string) => string
): { label: string; variant: 'green' | 'red' | 'amber' | 'neutral' } {
  switch (status) {
    case 'profit':
      return { label: t('Profitable'), variant: 'green' }
    case 'loss':
      return { label: t('Loss'), variant: 'red' }
    case 'unconfigured':
      return { label: t('Cost Unset'), variant: 'amber' }
    case 'internal_only':
      return { label: t('Internal'), variant: 'neutral' }
    default:
      return { label: t('Breakeven'), variant: 'neutral' }
  }
}

function profitTextClass(grossProfit: number | null): string {
  if (grossProfit === null) return 'text-muted-foreground'
  if (grossProfit < 0) return 'text-rose-600 dark:text-rose-400'
  return 'text-emerald-600 dark:text-emerald-400'
}

interface ChartTooltipEntry {
  name?: string
  value?: number | string | null
  color?: string
}

function OverviewChartTooltip(props: {
  active?: boolean
  label?: string
  payload?: ChartTooltipEntry[]
  symbol: string
}) {
  if (!props.active || !props.payload || props.payload.length === 0) {
    return null
  }
  return (
    <div className='bg-popover text-popover-foreground border-border min-w-44 rounded-xl border px-3 py-2.5 text-xs shadow-lg'>
      <div className='text-muted-foreground mb-1.5 font-mono text-[11px]'>
        {props.label}
      </div>
      <div className='space-y-1'>
        {props.payload.map((entry, idx) => (
          <div
            key={`${entry.name ?? idx}`}
            className='flex items-center justify-between gap-4'
          >
            <span className='flex items-center gap-1.5'>
              <span
                className='size-2 rounded-full'
                style={{ backgroundColor: entry.color || '#888' }}
              />
              <span className='text-muted-foreground'>{entry.name}</span>
            </span>
            <span className='font-mono font-medium tabular-nums'>
              {formatMoney(
                entry.value == null ? null : Number(entry.value),
                props.symbol
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function OperationsOverviewPage() {
  const { t } = useTranslation()
  const [preset, setPreset] = useState<OperationsTimePreset>('today')
  const [refreshNonce, setRefreshNonce] = useState(0)

  const range = useMemo(
    () => resolveTimeRange(preset),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [preset, refreshNonce]
  )

  const query = useQuery({
    queryKey: [
      'operations',
      'overview',
      preset,
      range.start_timestamp,
      range.end_timestamp,
    ],
    queryFn: () => getOperationsOverview(range),
    staleTime: 30_000,
  })

  const data = query.data
  const summary = data?.summary
  const sym = summary?.currency_symbol || '¥'

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>
        <div className='flex flex-col gap-0.5'>
          <span>{t('Business Overview')}</span>
          <span className='text-muted-foreground text-xs font-normal'>
            {t('Revenue, estimated costs and profits, and operational health')}
          </span>
        </div>
      </SectionPageLayout.Title>

      <SectionPageLayout.Actions>
        <OperationsTimeRangeBar
          preset={preset}
          onPresetChange={setPreset}
          onRefresh={() => setRefreshNonce((n) => n + 1)}
          isFetching={query.isFetching}
          rootOnly
        />
      </SectionPageLayout.Actions>

      <SectionPageLayout.Content>
        {query.isError && (
          <div
            role='alert'
            className='text-destructive flex items-center gap-2 text-sm'
          >
            {t('Failed to load operations overview')}
            <Button variant='outline' size='sm' onClick={() => query.refetch()}>
              {t('Retry')}
            </Button>
          </div>
        )}
        {!query.isError && (
          <FadeIn>
            <div className='space-y-5'>
              {summary && summary.unconfigured_channel_count > 0 && (
                <div className='flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-200'>
                  <div className='flex items-center gap-2'>
                    <AlertTriangle className='size-4 shrink-0' />
                    <span>
                      {t(
                        '{{count}} active channels have no upstream cost rule yet (cost coverage {{coverage}}). Configure procurement multipliers for accurate gross margin.',
                        {
                          count: summary.unconfigured_channel_count,
                          coverage: formatPercent(summary.cost_coverage_pct),
                        }
                      )}
                    </span>
                  </div>
                  <Button
                    size='sm'
                    variant='outline'
                    className='h-7 gap-1 border-amber-500/40 bg-transparent text-xs'
                    render={<Link to='/operations/profit' />}
                  >
                    {t('Configure Channel Costs')}
                    <ArrowRight className='size-3.5' />
                  </Button>
                </div>
              )}

              {/* Primary Financial KPI Strip */}
              {query.isLoading || !summary ? (
                <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4'>
                  {[1, 2, 3, 4].map((i) => (
                    <Skeleton key={i} className='h-32 rounded-2xl' />
                  ))}
                </div>
              ) : (
                <div className='grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4'>
                  {/* External Revenue */}
                  <div className='bg-card hover:border-border/80 rounded-2xl border p-5 shadow-xs transition-colors'>
                    <div className='text-muted-foreground flex items-center justify-between text-xs font-medium'>
                      <span>{t('External Revenue')}</span>
                      <span className='flex size-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'>
                        <Coins className='size-4' />
                      </span>
                    </div>
                    <div className='mt-2.5 font-mono text-2xl font-semibold tracking-tight tabular-nums'>
                      {formatMoney(summary.revenue_rmb, sym)}
                    </div>
                    <div className='text-muted-foreground mt-2 flex flex-wrap items-center gap-x-2 text-xs tabular-nums'>
                      <span>
                        {t('Billed USD')} {formatUSD(summary.billed_usd)}
                      </span>
                      <span>·</span>
                      <span>
                        {sym}
                        {summary.site_rmb_per_usd}/$1
                      </span>
                    </div>
                  </div>

                  {/* Upstream Cost */}
                  <div className='bg-card hover:border-border/80 rounded-2xl border p-5 shadow-xs transition-colors'>
                    <div className='text-muted-foreground flex items-center justify-between text-xs font-medium'>
                      <span>{t('Upstream Cost')}</span>
                      <span className='bg-muted rounded-full px-2 py-0.5 font-mono text-[11px] tabular-nums'>
                        {t('Coverage')}{' '}
                        {formatPercent(summary.cost_coverage_pct)}
                      </span>
                    </div>
                    <div className='mt-2.5 font-mono text-2xl font-semibold tracking-tight tabular-nums'>
                      {formatMoney(summary.cost_rmb, sym)}
                    </div>
                    <div className='bg-muted mt-2 h-1 w-full overflow-hidden rounded-full'>
                      <div
                        className='h-full rounded-full bg-amber-500 transition-all'
                        style={{
                          width: `${Math.min(100, Math.max(0, summary.cost_coverage_pct ?? 0))}%`,
                        }}
                      />
                    </div>
                    <div className='text-muted-foreground mt-2 flex flex-wrap items-center gap-x-2 text-xs tabular-nums'>
                      <span>
                        {t('Internal Cost')}{' '}
                        {formatMoney(summary.internal_cost_rmb, sym)}
                      </span>
                      <span>·</span>
                      <span>
                        {t('Total')} {formatMoney(summary.total_cost_rmb, sym)}
                      </span>
                    </div>
                  </div>

                  {/* Gross Profit & Margin */}
                  <div className='bg-card hover:border-border/80 rounded-2xl border p-5 shadow-xs transition-colors'>
                    <div className='text-muted-foreground flex items-center justify-between text-xs font-medium'>
                      <span>{t('Gross Profit & Margin')}</span>
                      {summary.gross_profit_rmb !== null &&
                        summary.gross_profit_rmb >= 0 && (
                          <span className='flex size-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'>
                            <TrendingUp className='size-4' />
                          </span>
                        )}
                      {summary.gross_profit_rmb !== null &&
                        summary.gross_profit_rmb < 0 && (
                          <span className='flex size-7 items-center justify-center rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400'>
                            <TrendingDown className='size-4' />
                          </span>
                        )}
                    </div>
                    <div className='mt-2.5 flex items-baseline gap-2'>
                      <span
                        className={cn(
                          'font-mono text-2xl font-semibold tracking-tight tabular-nums',
                          profitTextClass(summary.gross_profit_rmb)
                        )}
                      >
                        {formatMoney(summary.gross_profit_rmb, sym, {
                          signed: true,
                        })}
                      </span>
                      <span
                        className={cn(
                          'rounded-md px-1.5 py-0.5 font-mono text-xs font-medium tabular-nums',
                          summary.gross_profit_rmb !== null &&
                            summary.gross_profit_rmb < 0
                            ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                            : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        )}
                      >
                        {formatPercent(summary.gross_margin_pct)}
                      </span>
                    </div>
                    <div className='text-muted-foreground mt-2 text-xs tabular-nums'>
                      {t('Net after internal use')}:{' '}
                      <span className='font-mono'>
                        {formatMoney(summary.net_profit_rmb, sym, {
                          signed: true,
                        })}
                      </span>
                    </div>
                  </div>

                  {/* Volume, Health & Anomalies */}
                  <div className='bg-card hover:border-border/80 rounded-2xl border p-5 shadow-xs transition-colors'>
                    <div className='text-muted-foreground flex items-center justify-between text-xs font-medium'>
                      <span>{t('Traffic & Health')}</span>
                      <Link
                        to='/operations/anomalies'
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors',
                          summary.anomaly_count > 0
                            ? 'bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 dark:text-rose-400'
                            : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        )}
                      >
                        <ShieldAlert className='size-3' />
                        {t('{{count}} anomalies', {
                          count: summary.anomaly_count,
                        })}
                      </Link>
                    </div>
                    <div className='mt-2.5 flex items-baseline gap-2'>
                      <span className='font-mono text-2xl font-semibold tracking-tight tabular-nums'>
                        {formatCompactCount(summary.total_requests)}
                      </span>
                      <span className='text-muted-foreground text-xs'>
                        {t('requests')}
                      </span>
                    </div>
                    <div className='text-muted-foreground mt-2 flex flex-wrap items-center gap-x-2 text-xs tabular-nums'>
                      <span>
                        {t('Success')} {formatPercent(summary.success_rate_pct)}
                      </span>
                      <span>·</span>
                      <span>
                        {t('Users')} {summary.active_users}
                      </span>
                      <span>·</span>
                      <span>
                        {t('Cache')} {formatPercent(summary.cache_hit_rate_pct)}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* Revenue / Cost / Profit Trend Chart */}
              <div className='bg-card rounded-2xl border p-5 shadow-xs'>
                <div className='mb-4 flex flex-wrap items-center justify-between gap-2'>
                  <div>
                    <h2 className='text-sm font-semibold'>
                      {t('Revenue, Cost & Gross Profit Trend')}
                    </h2>
                    <p className='text-muted-foreground text-xs'>
                      {data?.granularity === 'hour'
                        ? t('Hourly breakdown (local server time)')
                        : t('Daily breakdown (local server time)')}
                    </p>
                  </div>
                  <div className='flex items-center gap-4 text-xs'>
                    <span className='inline-flex items-center gap-1.5'>
                      <span className='size-2 rounded-full bg-emerald-500' />
                      {t('Revenue')}
                    </span>
                    <span className='inline-flex items-center gap-1.5'>
                      <span className='size-2 rounded-full bg-amber-500' />
                      {t('Upstream Cost')}
                    </span>
                    <span className='inline-flex items-center gap-1.5'>
                      <span className='size-2 rounded-full bg-sky-500' />
                      {t('Gross Profit')}
                    </span>
                  </div>
                </div>

                {query.isLoading && (
                  <Skeleton className='h-64 w-full rounded-xl' />
                )}
                {!query.isLoading && (!data || data.series.length === 0) && (
                  <div className='text-muted-foreground flex h-56 items-center justify-center text-sm'>
                    {t('No consumption records in the selected period.')}
                  </div>
                )}
                {!query.isLoading && data && data.series.length > 0 && (
                  <div className='h-64 w-full'>
                    <ResponsiveContainer width='100%' height='100%'>
                      <AreaChart
                        data={data.series}
                        margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient
                            id='opsRevFill'
                            x1='0'
                            y1='0'
                            x2='0'
                            y2='1'
                          >
                            <stop
                              offset='5%'
                              stopColor='#10b981'
                              stopOpacity={0.22}
                            />
                            <stop
                              offset='95%'
                              stopColor='#10b981'
                              stopOpacity={0}
                            />
                          </linearGradient>
                          <linearGradient
                            id='opsProfitFill'
                            x1='0'
                            y1='0'
                            x2='0'
                            y2='1'
                          >
                            <stop
                              offset='5%'
                              stopColor='#0ea5e9'
                              stopOpacity={0.22}
                            />
                            <stop
                              offset='95%'
                              stopColor='#0ea5e9'
                              stopOpacity={0}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray='3 3'
                          className='stroke-border/60'
                        />
                        <XAxis
                          dataKey='bucket_label'
                          tick={{ fontSize: 11 }}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          tick={{ fontSize: 11 }}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(v) => `${sym}${v}`}
                          width={60}
                        />
                        <Tooltip
                          filterNull={false}
                          content={<OverviewChartTooltip symbol={sym} />}
                        />
                        <Area
                          type='monotone'
                          dataKey='revenue_rmb'
                          name={t('Revenue')}
                          stroke='#10b981'
                          strokeWidth={2}
                          fill='url(#opsRevFill)'
                        />
                        <Area
                          type='monotone'
                          dataKey='cost_rmb'
                          name={t('Upstream Cost')}
                          stroke='#f59e0b'
                          strokeWidth={2}
                          fill='none'
                        />
                        <Area
                          type='monotone'
                          dataKey='gross_profit_rmb'
                          name={t('Gross Profit')}
                          stroke='#0ea5e9'
                          strokeWidth={2}
                          fill='url(#opsProfitFill)'
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              {/* Bottom Two-Column Breakdown: Groups & Top Channels */}
              <div className='grid grid-cols-1 gap-5 xl:grid-cols-2'>
                {/* Group Breakdown */}
                <div className='bg-card rounded-2xl border p-5 shadow-xs'>
                  <div className='mb-3 flex items-center justify-between'>
                    <h2 className='text-sm font-semibold'>
                      {t('Group Profit Breakdown')}
                    </h2>
                    <span className='text-muted-foreground text-xs'>
                      {data?.groups.length ?? 0} {t('groups')}
                    </span>
                  </div>
                  <div className='overflow-x-auto'>
                    <table className='w-full text-left text-xs'>
                      <thead>
                        <tr className='text-muted-foreground border-b'>
                          <th className='pb-2 font-medium'>{t('Group')}</th>
                          <th className='pb-2 text-right font-medium'>
                            {t('Requests')}
                          </th>
                          <th className='pb-2 text-right font-medium'>
                            {t('Revenue')}
                          </th>
                          <th className='pb-2 text-right font-medium'>
                            {t('Cost')}
                          </th>
                          <th className='pb-2 text-right font-medium'>
                            {t('Profit')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className='divide-y'>
                        {!data || data.groups.length === 0 ? (
                          <tr>
                            <td
                              colSpan={5}
                              className='text-muted-foreground py-8 text-center'
                            >
                              {t('No data')}
                            </td>
                          </tr>
                        ) : (
                          data.groups.map((g) => (
                            <tr key={g.group} className='hover:bg-muted/30'>
                              <td className='py-2.5 pr-2 font-medium'>
                                <div className='flex items-center gap-1.5'>
                                  <span className='truncate'>{g.group}</span>
                                  {g.is_internal && (
                                    <StatusBadge
                                      label={t('Internal')}
                                      variant='neutral'
                                    />
                                  )}
                                </div>
                              </td>
                              <td className='py-2.5 text-right font-mono tabular-nums'>
                                {g.requests.toLocaleString()}
                              </td>
                              <td className='py-2.5 text-right font-mono tabular-nums'>
                                {formatMoney(g.revenue_rmb, sym)}
                              </td>
                              <td className='py-2.5 text-right font-mono tabular-nums'>
                                {formatMoney(g.cost_rmb, sym)}
                              </td>
                              <td
                                className={cn(
                                  'py-2.5 text-right font-mono font-medium tabular-nums',
                                  profitTextClass(g.gross_profit_rmb)
                                )}
                              >
                                {formatMoney(g.gross_profit_rmb, sym, {
                                  signed: true,
                                })}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Top Channels Snapshot */}
                <div className='bg-card rounded-2xl border p-5 shadow-xs'>
                  <div className='mb-3 flex items-center justify-between'>
                    <h2 className='text-sm font-semibold'>
                      {t('Top Channels by Revenue')}
                    </h2>
                    <Link
                      to='/operations/profit'
                      className='text-primary inline-flex items-center gap-1 text-xs font-medium hover:underline'
                    >
                      {t('View All Channels')}
                      <ArrowRight className='size-3.5' />
                    </Link>
                  </div>
                  <div className='overflow-x-auto'>
                    <table className='w-full text-left text-xs'>
                      <thead>
                        <tr className='text-muted-foreground border-b'>
                          <th className='pb-2 font-medium'>{t('Channel')}</th>
                          <th className='pb-2 font-medium'>{t('Status')}</th>
                          <th className='pb-2 text-right font-medium'>
                            {t('Revenue')}
                          </th>
                          <th className='pb-2 text-right font-medium'>
                            {t('Cost')}
                          </th>
                          <th className='pb-2 text-right font-medium'>
                            {t('Margin')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className='divide-y'>
                        {!data || data.top_channels.length === 0 ? (
                          <tr>
                            <td
                              colSpan={5}
                              className='text-muted-foreground py-8 text-center'
                            >
                              {t('No data')}
                            </td>
                          </tr>
                        ) : (
                          data.top_channels.map((ch) => {
                            const badge = profitStatusBadge(ch.profit_status, t)
                            return (
                              <tr
                                key={ch.channel_id}
                                className='hover:bg-muted/30'
                              >
                                <td className='py-2.5 pr-2 font-medium'>
                                  <span className='text-muted-foreground mr-1 font-mono'>
                                    #{ch.channel_id}
                                  </span>
                                  {ch.channel_name}
                                </td>
                                <td className='py-2.5 pr-2'>
                                  <StatusBadge
                                    label={badge.label}
                                    variant={badge.variant}
                                  />
                                </td>
                                <td className='py-2.5 text-right font-mono tabular-nums'>
                                  {formatMoney(ch.revenue_rmb, sym)}
                                </td>
                                <td className='py-2.5 text-right font-mono tabular-nums'>
                                  {formatMoney(ch.cost_rmb, sym)}
                                </td>
                                <td
                                  className={cn(
                                    'py-2.5 text-right font-mono font-medium tabular-nums',
                                    profitTextClass(ch.gross_margin_pct)
                                  )}
                                >
                                  {formatPercent(ch.gross_margin_pct)}
                                </td>
                              </tr>
                            )
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Top Models Contribution */}
              {data && data.top_models.length > 0 && (
                <div className='bg-card rounded-2xl border p-5 shadow-xs'>
                  <div className='mb-3 flex items-center justify-between'>
                    <h2 className='text-sm font-semibold'>
                      {t('Top Models by Revenue')}
                    </h2>
                    <span className='text-muted-foreground text-xs'>
                      {data.top_models.length}
                    </span>
                  </div>
                  <div className='overflow-x-auto'>
                    <table className='w-full text-left text-xs'>
                      <thead>
                        <tr className='text-muted-foreground border-b'>
                          <th className='pb-2 font-medium'>{t('Model')}</th>
                          <th className='pb-2 text-right font-medium'>
                            {t('Requests')}
                          </th>
                          <th className='pb-2 text-right font-medium'>
                            {t('Billed USD')}
                          </th>
                          <th className='pb-2 text-right font-medium'>
                            {t('Revenue')}
                          </th>
                          <th className='pb-2 text-right font-medium'>
                            {t('Cost')}
                          </th>
                          <th className='pb-2 text-right font-medium'>
                            {t('Gross Profit')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className='divide-y'>
                        {data.top_models.map((m) => (
                          <tr key={m.model_name} className='hover:bg-muted/30'>
                            <td className='py-2 pr-2 font-mono font-medium'>
                              {m.model_name}
                            </td>
                            <td className='py-2 text-right font-mono tabular-nums'>
                              {m.requests.toLocaleString()}
                            </td>
                            <td className='py-2 text-right font-mono tabular-nums'>
                              {formatUSD(m.billed_usd)}
                            </td>
                            <td className='py-2 text-right font-mono tabular-nums'>
                              {formatMoney(m.revenue_rmb, sym)}
                            </td>
                            <td className='py-2 text-right font-mono tabular-nums'>
                              {formatMoney(m.cost_rmb, sym)}
                            </td>
                            <td
                              className={cn(
                                'py-2 text-right font-mono font-medium tabular-nums',
                                profitTextClass(m.gross_profit_rmb)
                              )}
                            >
                              {formatMoney(m.gross_profit_rmb, sym, {
                                signed: true,
                              })}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          </FadeIn>
        )}
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
