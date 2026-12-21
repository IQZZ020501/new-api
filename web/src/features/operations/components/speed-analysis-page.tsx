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
import { ArrowRight, Gauge, Zap } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout'
import { FadeIn } from '@/components/page-transition'
import { StatusBadge } from '@/components/status-badge'
import { Skeleton } from '@/components/ui/skeleton'
import { formatTimestampToDate } from '@/lib/format'
import { cn } from '@/lib/utils'

import { getOperationsSpeedAnalysis } from '../api'
import {
  formatLatencyMs,
  formatPercent,
  formatServiceTierName,
  formatTps,
  resolveTimeRange,
} from '../lib/format'
import type {
  OperationsTimePreset,
  SpeedChannelTierRow,
  SpeedTierFilter,
  SpeedVerdict,
} from '../types'
import { OperationsTimeRangeBar } from './time-range-bar'

type ViewTab = 'channel' | 'model' | 'samples'

function verdictMeta(
  verdict: SpeedVerdict,
  t: (k: string) => string
): { label: string; variant: 'green' | 'amber' | 'red' | 'neutral' } {
  switch (verdict) {
    case 'verified':
      return { label: t('Verified'), variant: 'green' }
    case 'partial':
      return { label: t('Partial'), variant: 'amber' }
    case 'unconfirmed':
      return { label: t('Unconfirmed'), variant: 'amber' }
    case 'not_forwarded':
      return { label: t('Not Forwarded'), variant: 'neutral' }
    default:
      return { label: t('Ineffective'), variant: 'red' }
  }
}

function outcomeMeta(
  outcome: string,
  t: (k: string) => string
): { label: string; variant: 'green' | 'red' | 'neutral' } {
  if (outcome === 'confirmed') {
    return { label: t('Confirmed'), variant: 'green' }
  }
  if (outcome === 'unconfirmed') {
    return { label: t('Unconfirmed'), variant: 'neutral' }
  }
  if (outcome === 'not_forwarded') {
    return { label: t('Not Forwarded'), variant: 'neutral' }
  }
  return { label: t('Downgraded'), variant: 'red' }
}

function effectiveRateBarClass(rate: number): string {
  if (rate >= 80) return 'bg-emerald-500'
  if (rate > 0) return 'bg-amber-500'
  return 'bg-rose-500'
}

function SpeedSummaryTable(props: {
  rows: SpeedChannelTierRow[]
  showModel?: boolean
  isLoading?: boolean
}) {
  const { t } = useTranslation()
  const colSpan = props.showModel ? 9 : 8

  let tableBody: React.ReactNode
  if (props.isLoading) {
    tableBody = (
      <tr>
        <td colSpan={colSpan} className='p-6'>
          <Skeleton className='h-24 w-full rounded-lg' />
        </td>
      </tr>
    )
  } else if (props.rows.length === 0) {
    tableBody = (
      <tr>
        <td
          colSpan={colSpan}
          className='text-muted-foreground py-12 text-center'
        >
          {t('No Fast or Ultrafast requests in the selected window.')}
        </td>
      </tr>
    )
  } else {
    tableBody = props.rows.map((row) => {
      const vMeta = verdictMeta(row.verdict, t)
      return (
        <tr
          key={`${row.channel_id}-${row.model_name ?? ''}-${row.tier}`}
          className='hover:bg-muted/30'
        >
          <td className='px-4 py-3 font-medium'>
            <span className='text-muted-foreground mr-1 font-mono'>
              #{row.channel_id}
            </span>
            {row.channel_name}
          </td>
          {props.showModel && (
            <td className='px-3 py-3 font-mono'>{row.model_name || '-'}</td>
          )}
          <td className='px-3 py-3'>
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[11px] font-medium',
                row.tier === 'ultrafast'
                  ? 'bg-violet-500/10 text-violet-600 dark:text-violet-400'
                  : 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
              )}
            >
              <Zap className='size-3' />
              {formatServiceTierName(row.tier)}
            </span>
          </td>
          <td className='px-3 py-3'>
            <StatusBadge label={vMeta.label} variant={vMeta.variant} />
          </td>
          <td className='min-w-32 px-3 py-3'>
            <div className='flex items-center gap-2'>
              <div className='bg-muted h-1.5 flex-1 overflow-hidden rounded-full'>
                <div
                  className={cn(
                    'h-full rounded-full transition-all',
                    effectiveRateBarClass(row.effective_rate_pct)
                  )}
                  style={{
                    width: `${Math.min(100, Math.max(0, row.effective_rate_pct))}%`,
                  }}
                />
              </div>
              <span className='w-11 text-right font-mono tabular-nums'>
                {formatPercent(row.effective_rate_pct)}
              </span>
            </div>
          </td>
          <td className='px-3 py-3 text-right font-mono tabular-nums'>
            {row.requested} / {row.forwarded} /{' '}
            <span className='font-semibold'>{row.confirmed}</span>
          </td>
          <td className='px-3 py-3 text-right font-mono tabular-nums'>
            {row.billed_accelerated}
          </td>
          <td className='px-3 py-3 text-right font-mono tabular-nums'>
            <span>{formatLatencyMs(row.avg_ttft_confirmed_ms)}</span>
            <span className='text-muted-foreground mx-1'>/</span>
            <span className='text-muted-foreground'>
              {formatLatencyMs(row.avg_ttft_downgraded_ms)}
            </span>
          </td>
          <td className='px-4 py-3 text-right font-mono tabular-nums'>
            <span>{formatTps(row.avg_tps_confirmed)}</span>
            <span className='text-muted-foreground mx-1'>/</span>
            <span className='text-muted-foreground'>
              {formatTps(row.avg_tps_downgraded)}
            </span>
          </td>
        </tr>
      )
    })
  }

  return (
    <div className='bg-card overflow-hidden rounded-2xl border shadow-xs'>
      <div className='overflow-x-auto'>
        <table className='w-full text-left text-xs'>
          <thead>
            <tr className='bg-muted/40 text-muted-foreground border-b'>
              <th className='px-4 py-3 font-medium'>{t('Channel')}</th>
              {props.showModel && (
                <th className='px-3 py-3 font-medium'>{t('Model')}</th>
              )}
              <th className='px-3 py-3 font-medium'>{t('Tier')}</th>
              <th className='px-3 py-3 font-medium'>{t('Verdict')}</th>
              <th className='px-3 py-3 font-medium'>{t('Effective Rate')}</th>
              <th className='px-3 py-3 text-right font-medium'>
                {t('Req / Fwd / Conf')}
              </th>
              <th className='px-3 py-3 text-right font-medium'>
                {t('Billed Accel')}
              </th>
              <th className='px-3 py-3 text-right font-medium'>
                {t('TTFT (Conf vs Down)')}
              </th>
              <th className='px-4 py-3 text-right font-medium'>
                {t('TPS (Conf vs Down)')}
              </th>
            </tr>
          </thead>
          <tbody className='divide-y'>{tableBody}</tbody>
        </table>
      </div>
    </div>
  )
}

export function OperationsSpeedAnalysisPage() {
  const { t } = useTranslation()
  const [preset, setPreset] = useState<OperationsTimePreset>('7d')
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [tierFilter, setTierFilter] = useState<SpeedTierFilter>('all')
  const [viewTab, setViewTab] = useState<ViewTab>('channel')

  const range = useMemo(
    () => resolveTimeRange(preset),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [preset, refreshNonce]
  )

  const query = useQuery({
    queryKey: [
      'operations',
      'speed-analysis',
      preset,
      range.start_timestamp,
      range.end_timestamp,
      tierFilter,
    ],
    queryFn: () =>
      getOperationsSpeedAnalysis({
        ...range,
        tier: tierFilter,
      }),
    staleTime: 30_000,
  })

  const data = query.data
  const summary = data?.summary

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>
        <div className='flex flex-col gap-0.5'>
          <span>{t('Speed Analysis')}</span>
          <span className='text-muted-foreground text-xs font-normal'>
            {t(
              'Verify which upstream channels genuinely confirm Fast and Ultrafast service tiers'
            )}
          </span>
        </div>
      </SectionPageLayout.Title>

      <SectionPageLayout.Actions>
        <OperationsTimeRangeBar
          preset={preset}
          onPresetChange={setPreset}
          onRefresh={() => setRefreshNonce((n) => n + 1)}
          isFetching={query.isFetching}
        />
      </SectionPageLayout.Actions>

      <SectionPageLayout.Content>
        <FadeIn>
          <div className='space-y-4'>
            {/* Summary KPI Cards */}
            {query.isError && (
              <p role='alert' className='text-destructive text-sm'>
                {t('Failed to load speed analysis report')}
              </p>
            )}
            {!query.isError &&
              (query.isLoading || !summary ? (
                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4'>
                  {[1, 2, 3, 4].map((i) => (
                    <Skeleton key={i} className='h-24 rounded-xl' />
                  ))}
                </div>
              ) : (
                <div className='grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4'>
                  <div className='bg-card rounded-2xl border p-4 shadow-xs'>
                    <div className='text-muted-foreground flex items-center justify-between text-xs'>
                      <span>{t('Fast (priority) Effective Rate')}</span>
                      <span className='flex size-7 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400'>
                        <Zap className='size-4' />
                      </span>
                    </div>
                    <div className='mt-2 font-mono text-2xl font-semibold tabular-nums'>
                      {formatPercent(summary.fast_effective_rate_pct)}
                    </div>
                    <div className='bg-muted mt-2 h-1.5 w-full overflow-hidden rounded-full'>
                      <div
                        className='h-full rounded-full bg-sky-500 transition-all'
                        style={{
                          width: `${Math.min(100, Math.max(0, summary.fast_effective_rate_pct ?? 0))}%`,
                        }}
                      />
                    </div>
                    <div className='text-muted-foreground mt-1.5 font-mono text-xs tabular-nums'>
                      {summary.fast_confirmed} / {summary.fast_requested}{' '}
                      {t('confirmed')}
                    </div>
                  </div>

                  <div className='bg-card rounded-2xl border p-4 shadow-xs'>
                    <div className='text-muted-foreground flex items-center justify-between text-xs'>
                      <span>{t('Ultrafast Effective Rate')}</span>
                      <span className='flex size-7 items-center justify-center rounded-lg bg-violet-500/10 text-violet-600 dark:text-violet-400'>
                        <Zap className='size-4' />
                      </span>
                    </div>
                    <div className='mt-2 font-mono text-2xl font-semibold tabular-nums'>
                      {formatPercent(summary.ultrafast_effective_rate_pct)}
                    </div>
                    <div className='bg-muted mt-2 h-1.5 w-full overflow-hidden rounded-full'>
                      <div
                        className='h-full rounded-full bg-violet-500 transition-all'
                        style={{
                          width: `${Math.min(100, Math.max(0, summary.ultrafast_effective_rate_pct ?? 0))}%`,
                        }}
                      />
                    </div>
                    <div className='text-muted-foreground mt-1.5 font-mono text-xs tabular-nums'>
                      {summary.ultrafast_confirmed} /{' '}
                      {summary.ultrafast_requested} {t('confirmed')}
                    </div>
                  </div>

                  <div className='bg-card rounded-2xl border p-4 shadow-xs'>
                    <div className='text-muted-foreground flex items-center justify-between text-xs'>
                      <span>{t('Downgraded / Not Forwarded')}</span>
                      <span className='bg-muted rounded-full px-2 py-0.5 font-mono text-[11px] tabular-nums'>
                        {t('Billed Accel')} {summary.billed_accelerated_count}
                      </span>
                    </div>
                    <div className='mt-2 font-mono text-2xl font-semibold tabular-nums'>
                      {summary.downgraded_count}
                      <span className='text-muted-foreground mx-1.5 text-sm font-normal'>
                        /
                      </span>
                      <span className='text-muted-foreground text-lg font-medium'>
                        {summary.not_forwarded_count}
                      </span>
                    </div>
                    <div className='text-muted-foreground mt-2 text-xs'>
                      {t('Unconfirmed')} {summary.unconfirmed_count} ·{' '}
                      {t('Total accelerated requests')}:{' '}
                      <span className='font-mono'>
                        {summary.total_speed_requests}
                      </span>
                    </div>
                  </div>

                  <div className='bg-card rounded-2xl border p-4 shadow-xs'>
                    <div className='text-muted-foreground flex items-center justify-between text-xs'>
                      <span>{t('Measured Speed (Conf vs Down)')}</span>
                      <span className='flex size-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'>
                        <Gauge className='size-4' />
                      </span>
                    </div>
                    <div className='mt-2 flex flex-wrap items-baseline gap-1.5 font-mono text-sm font-semibold tabular-nums'>
                      <span>
                        TTFT {formatLatencyMs(summary.avg_ttft_confirmed_ms)}
                      </span>
                      <span className='text-muted-foreground font-normal'>
                        vs {formatLatencyMs(summary.avg_ttft_downgraded_ms)}
                      </span>
                      {summary.avg_ttft_confirmed_ms > 0 &&
                        summary.avg_ttft_downgraded_ms > 0 && (
                          <span
                            className={cn(
                              'rounded px-1.5 py-0.5 text-[10px] font-medium',
                              summary.avg_ttft_confirmed_ms <
                                summary.avg_ttft_downgraded_ms
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : 'bg-amber-500/10 text-amber-600 dark:text-amber-400'
                            )}
                          >
                            {Math.round(
                              ((summary.avg_ttft_confirmed_ms -
                                summary.avg_ttft_downgraded_ms) /
                                summary.avg_ttft_downgraded_ms) *
                                100
                            )}
                            %
                          </span>
                        )}
                    </div>
                    <div className='text-muted-foreground mt-2 font-mono text-xs tabular-nums'>
                      TPS {formatTps(summary.avg_tps_confirmed)} vs{' '}
                      {formatTps(summary.avg_tps_downgraded)}
                    </div>
                  </div>
                </div>
              ))}

            {/* Controls: View Tabs + Tier Filter */}
            <div className='flex flex-wrap items-center justify-between gap-2.5'>
              <div className='bg-muted/60 inline-flex items-center rounded-lg p-0.5'>
                {(
                  [
                    ['channel', 'By Channel'],
                    ['model', 'By Channel × Model'],
                    ['samples', 'Recent Samples'],
                  ] as Array<[ViewTab, string]>
                ).map(([val, labelKey]) => (
                  <button
                    key={val}
                    type='button'
                    onClick={() => setViewTab(val)}
                    className={cn(
                      'rounded-md px-3 py-1 text-xs font-medium transition-colors',
                      viewTab === val
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {t(labelKey)}
                  </button>
                ))}
              </div>

              <div className='bg-muted/60 inline-flex items-center rounded-lg p-0.5'>
                {(
                  [
                    ['all', t('All Tiers')],
                    ['priority', 'Fast'],
                    ['ultrafast', 'Ultrafast'],
                  ] as Array<[SpeedTierFilter, string]>
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type='button'
                    onClick={() => setTierFilter(val)}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                      tierFilter === val
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {!query.isError && viewTab === 'channel' && (
              <SpeedSummaryTable
                rows={data?.by_channel ?? []}
                isLoading={query.isLoading}
              />
            )}

            {!query.isError && viewTab === 'model' && (
              <SpeedSummaryTable
                rows={data?.by_model ?? []}
                showModel
                isLoading={query.isLoading}
              />
            )}

            {!query.isError && viewTab === 'samples' && (
              <div className='bg-card overflow-hidden rounded-2xl border shadow-xs'>
                <div className='overflow-x-auto'>
                  <table className='w-full text-left text-xs'>
                    <thead>
                      <tr className='bg-muted/40 text-muted-foreground border-b'>
                        <th className='px-4 py-3 font-medium'>{t('Time')}</th>
                        <th className='px-3 py-3 font-medium'>
                          {t('Channel / Model')}
                        </th>
                        <th className='px-3 py-3 font-medium'>
                          {t('Tier Trace (Req → Fwd → Up → Billed)')}
                        </th>
                        <th className='px-3 py-3 font-medium'>
                          {t('Outcome')}
                        </th>
                        <th className='px-3 py-3 text-right font-medium'>
                          {t('TTFT')}
                        </th>
                        <th className='px-4 py-3 text-right font-medium'>
                          {t('TPS')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className='divide-y'>
                      {!data || data.recent_samples.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            className='text-muted-foreground py-12 text-center'
                          >
                            {t(
                              'No Fast or Ultrafast requests in the selected window.'
                            )}
                          </td>
                        </tr>
                      ) : (
                        data.recent_samples.map((s) => {
                          const oMeta = outcomeMeta(s.outcome, t)
                          return (
                            <tr
                              key={`${s.log_id}-${s.request_id}`}
                              className='hover:bg-muted/30'
                            >
                              <td className='px-4 py-2.5 font-mono text-[11px] whitespace-nowrap tabular-nums'>
                                {formatTimestampToDate(s.created_at)}
                              </td>
                              <td className='px-3 py-2.5'>
                                <div className='font-medium'>
                                  <span className='text-muted-foreground mr-1 font-mono'>
                                    #{s.channel_id}
                                  </span>
                                  {s.channel_name}
                                </div>
                                <div className='text-muted-foreground font-mono text-[11px]'>
                                  {s.model_name}
                                </div>
                              </td>
                              <td className='px-3 py-2.5 font-mono text-[11px]'>
                                <div className='flex flex-wrap items-center gap-1'>
                                  <span>
                                    {formatServiceTierName(s.requested_tier)}
                                  </span>
                                  <ArrowRight className='text-muted-foreground size-3' />
                                  <span>
                                    {formatServiceTierName(s.forwarded_tier)}
                                  </span>
                                  <ArrowRight className='text-muted-foreground size-3' />
                                  <span className='font-semibold'>
                                    {formatServiceTierName(s.upstream_tier)}
                                  </span>
                                  <ArrowRight className='text-muted-foreground size-3' />
                                  <span>
                                    {formatServiceTierName(s.billed_tier)}
                                  </span>
                                </div>
                              </td>
                              <td className='px-3 py-2.5'>
                                <StatusBadge
                                  label={oMeta.label}
                                  variant={oMeta.variant}
                                />
                              </td>
                              <td className='px-3 py-2.5 text-right font-mono tabular-nums'>
                                {formatLatencyMs(s.frt_ms)}
                              </td>
                              <td className='px-4 py-2.5 text-right font-mono tabular-nums'>
                                {formatTps(s.tps)}
                              </td>
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </FadeIn>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
