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
import { Check, Copy, RotateCcw, Search, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { SectionPageLayout } from '@/components/layout'
import { FadeIn } from '@/components/page-transition'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { formatRequestBodySize } from '@/features/usage-logs/lib/format'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { formatTimestampToDate } from '@/lib/format'
import { ROLE } from '@/lib/roles'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import { getOperationsAnomalies } from '../api'
import { ANOMALY_CATEGORIES } from '../constants'
import { formatCompactCount, formatUSD, resolveTimeRange } from '../lib/format'
import type { AnomalyCategory, OperationsTimePreset } from '../types'
import { BatchRefundDialog } from './batch-refund-dialog'
import { OperationsTimeRangeBar } from './time-range-bar'

function categoryBadgeMeta(
  cat: string,
  t: (key: string) => string
): { label: string; variant: 'red' | 'amber' | 'blue' | 'neutral' } {
  switch (cat) {
    case 'zero_quota_consume':
      return { label: t('Zero Charge to Review'), variant: 'red' }
    case 'stream_missing_usage':
      return { label: t('Missing Usage After Disconnect'), variant: 'red' }
    case 'quota_clamped':
      return { label: t('Quota Clamped'), variant: 'red' }
    case 'upstream_error':
      return { label: t('Upstream Error'), variant: 'amber' }
    case 'local_estimated':
      return { label: t('Estimated Billing'), variant: 'amber' }
    case 'stream_disconnect_reported':
      return { label: t('Disconnect Settled'), variant: 'blue' }
    default:
      return { label: cat, variant: 'neutral' }
  }
}

export function OperationsAnomaliesPage() {
  const { t } = useTranslation()
  const { copiedText, copyToClipboard } = useCopyToClipboard({ notify: false })
  const isRoot = useAuthStore((s) => s.auth.user?.role === ROLE.SUPER_ADMIN)

  const [preset, setPreset] = useState<OperationsTimePreset>('7d')
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [category, setCategory] = useState<AnomalyCategory>('all')
  const [channelId, setChannelId] = useState<number | undefined>(undefined)
  const [modelName, setModelName] = useState('')
  const [appliedModel, setAppliedModel] = useState('')
  const [page, setPage] = useState(1)
  const [refundOpen, setRefundOpen] = useState(false)
  const pageSize = 20

  const range = useMemo(
    () => resolveTimeRange(preset),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [preset, refreshNonce]
  )

  const query = useQuery({
    queryKey: [
      'operations',
      'anomalies',
      preset,
      range.start_timestamp,
      range.end_timestamp,
      category,
      channelId ?? 0,
      appliedModel,
      page,
    ],
    queryFn: () =>
      getOperationsAnomalies({
        ...range,
        category,
        channel_id: channelId,
        model_name: appliedModel || undefined,
        page,
        page_size: pageSize,
      }),
    staleTime: 30_000,
  })

  const data = query.data
  const summary = data?.summary
  const totalPages = Math.max(1, Math.ceil((data?.total ?? 0) / pageSize))

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>
        <div className='flex flex-col gap-0.5'>
          <span>{t('Anomaly Audit')}</span>
          <span className='text-muted-foreground text-xs font-normal'>
            {t(
              'Review zero charges, missing usage after disconnects, upstream errors, and billing discrepancies'
            )}
          </span>
        </div>
      </SectionPageLayout.Title>

      <SectionPageLayout.Actions>
        <OperationsTimeRangeBar
          preset={preset}
          onPresetChange={(p) => {
            setPreset(p)
            setPage(1)
          }}
          onRefresh={() => setRefreshNonce((n) => n + 1)}
          isFetching={query.isFetching}
          extraActions={
            isRoot ? (
              <Button
                variant='outline'
                size='sm'
                onClick={() => setRefundOpen(true)}
                className='h-8 gap-1.5 px-2.5 text-xs'
              >
                <RotateCcw className='size-3.5' />
                {t('Batch Rollback Refund')}
              </Button>
            ) : undefined
          }
        />
      </SectionPageLayout.Actions>

      <SectionPageLayout.Content>
        <FadeIn>
          <div className='space-y-4'>
            {/* Summary KPI Cards */}
            {query.isError && (
              <p role='alert' className='text-destructive text-sm'>
                {t('Failed to load anomaly audit report')}
              </p>
            )}
            {!query.isError &&
              (query.isLoading || !summary ? (
                <div className='grid grid-cols-2 gap-3 lg:grid-cols-6'>
                  {[1, 2, 3, 4, 5, 6].map((i) => (
                    <Skeleton key={i} className='h-20 rounded-xl' />
                  ))}
                </div>
              ) : (
                <div className='grid grid-cols-2 gap-3 lg:grid-cols-6'>
                  <div className='bg-card rounded-xl border p-3.5'>
                    <div className='text-muted-foreground text-xs'>
                      {t('Total Anomalies')}
                    </div>
                    <div className='mt-1 font-mono text-lg font-semibold tabular-nums'>
                      {summary.total_anomalies.toLocaleString()}
                    </div>
                  </div>
                  <div className='bg-card rounded-xl border p-3.5'>
                    <div className='text-muted-foreground text-xs'>
                      {t('Zero Charge to Review')}
                    </div>
                    <div
                      className={cn(
                        'mt-1 font-mono text-lg font-semibold tabular-nums',
                        summary.zero_quota_count > 0 &&
                          'text-rose-600 dark:text-rose-400'
                      )}
                    >
                      {summary.zero_quota_count.toLocaleString()}
                    </div>
                    <div className='text-muted-foreground text-[11px] tabular-nums'>
                      {formatCompactCount(summary.zero_quota_tokens)} tokens
                    </div>
                  </div>
                  <div className='bg-card rounded-xl border p-3.5'>
                    <div className='text-muted-foreground text-xs'>
                      {t('Missing Usage After Disconnect')}
                    </div>
                    <div
                      className={cn(
                        'mt-1 font-mono text-lg font-semibold tabular-nums',
                        summary.stream_missing_count > 0 &&
                          'text-rose-600 dark:text-rose-400'
                      )}
                    >
                      {summary.stream_missing_count.toLocaleString()}
                    </div>
                  </div>
                  <div className='bg-card rounded-xl border p-3.5'>
                    <div className='text-muted-foreground text-xs'>
                      {t('Upstream Error')}
                    </div>
                    <div
                      className={cn(
                        'mt-1 font-mono text-lg font-semibold tabular-nums',
                        summary.upstream_error_count > 0 &&
                          'text-amber-600 dark:text-amber-400'
                      )}
                    >
                      {summary.upstream_error_count.toLocaleString()}
                    </div>
                  </div>
                  <div className='bg-card rounded-xl border p-3.5'>
                    <div className='text-muted-foreground text-xs'>
                      {t('Estimated Billing')}
                    </div>
                    <div className='mt-1 font-mono text-lg font-semibold tabular-nums'>
                      {summary.local_estimated_count.toLocaleString()}
                    </div>
                  </div>
                  <div className='bg-card rounded-xl border p-3.5'>
                    <div className='text-muted-foreground text-xs'>
                      {t('Disconnect Settled')}
                    </div>
                    <div className='mt-1 font-mono text-lg font-semibold tabular-nums'>
                      {summary.stream_reported_count.toLocaleString()}
                    </div>
                  </div>
                </div>
              ))}

            {/* Hotspots: Top Channels & Top Models */}
            {data &&
              (channelId ||
                appliedModel ||
                data.by_channel.length > 0 ||
                data.by_model.length > 0) && (
                <div className='grid grid-cols-1 gap-4 lg:grid-cols-2'>
                  <div className='bg-card rounded-xl border p-4'>
                    <div className='mb-2.5 flex items-center justify-between text-xs'>
                      <span className='font-semibold'>
                        {t('Top Anomaly Channels')}
                      </span>
                      {channelId && (
                        <button
                          type='button'
                          onClick={() => {
                            setChannelId(undefined)
                            setPage(1)
                          }}
                          className='text-primary inline-flex items-center gap-0.5 hover:underline'
                        >
                          <X className='size-3' />
                          {t('Clear filter')}
                        </button>
                      )}
                    </div>
                    <div className='flex flex-wrap gap-1.5'>
                      {data.by_channel.map((ch) => (
                        <button
                          key={ch.channel_id}
                          type='button'
                          onClick={() => {
                            setChannelId(
                              channelId === ch.channel_id
                                ? undefined
                                : ch.channel_id
                            )
                            setPage(1)
                          }}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors',
                            channelId === ch.channel_id
                              ? 'border-primary bg-primary/10 text-primary font-medium'
                              : 'hover:bg-muted/50'
                          )}
                        >
                          <span className='font-mono opacity-70'>
                            #{ch.channel_id}
                          </span>
                          <span>{ch.channel_name}</span>
                          <span className='bg-muted rounded px-1 font-mono text-[11px]'>
                            {ch.total}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className='bg-card rounded-xl border p-4'>
                    <div className='mb-2.5 flex items-center justify-between text-xs'>
                      <span className='font-semibold'>
                        {t('Top Anomaly Models')}
                      </span>
                      {appliedModel && (
                        <button
                          type='button'
                          onClick={() => {
                            setModelName('')
                            setAppliedModel('')
                            setPage(1)
                          }}
                          className='text-primary inline-flex items-center gap-0.5 hover:underline'
                        >
                          <X className='size-3' />
                          {t('Clear filter')}
                        </button>
                      )}
                    </div>
                    <div className='flex flex-wrap gap-1.5'>
                      {data.by_model.map((m) => (
                        <button
                          key={m.model_name}
                          type='button'
                          onClick={() => {
                            const next =
                              appliedModel === m.model_name ? '' : m.model_name
                            setModelName(next)
                            setAppliedModel(next)
                            setPage(1)
                          }}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs transition-colors',
                            appliedModel === m.model_name
                              ? 'border-primary bg-primary/10 text-primary font-medium'
                              : 'hover:bg-muted/50'
                          )}
                        >
                          <span>{m.model_name}</span>
                          <span className='bg-muted rounded px-1 text-[11px]'>
                            {m.total}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

            {/* Category Tabs + Model Search */}
            <div className='flex flex-wrap items-center justify-between gap-2.5'>
              <div className='bg-muted/60 inline-flex flex-wrap items-center rounded-lg p-0.5'>
                {ANOMALY_CATEGORIES.map((tab) => (
                  <button
                    key={tab.value}
                    type='button'
                    onClick={() => {
                      setCategory(tab.value)
                      setPage(1)
                    }}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                      category === tab.value
                        ? 'bg-background text-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    )}
                  >
                    {t(tab.labelKey)}
                  </button>
                ))}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  setAppliedModel(modelName.trim())
                  setPage(1)
                }}
                className='flex items-center gap-1.5'
              >
                <div className='relative w-48'>
                  <Search className='text-muted-foreground absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2' />
                  <Input
                    value={modelName}
                    onChange={(e) => setModelName(e.target.value)}
                    aria-label={t('Filter exact model...')}
                    placeholder={t('Filter exact model...')}
                    className='h-8 pl-8 text-xs'
                  />
                </div>
                <Button
                  type='submit'
                  size='sm'
                  variant='outline'
                  className='h-8 text-xs'
                >
                  {t('Search')}
                </Button>
              </form>
            </div>

            {/* Detailed Anomalies Table */}
            <div className='bg-card overflow-hidden rounded-2xl border shadow-xs'>
              <div className='overflow-x-auto'>
                <table className='w-full text-left text-xs'>
                  <thead>
                    <tr className='bg-muted/40 text-muted-foreground border-b'>
                      <th className='px-4 py-3 font-medium'>{t('Time')}</th>
                      <th className='px-3 py-3 font-medium'>
                        {t('Anomaly Type')}
                      </th>
                      <th className='px-3 py-3 font-medium'>
                        {t('Channel / Model')}
                      </th>
                      <th className='px-3 py-3 font-medium'>
                        {t('User / Group')}
                      </th>
                      <th className='px-3 py-3 text-right font-medium'>
                        {t('Tokens / Size')}
                      </th>
                      <th className='px-3 py-3 text-right font-medium'>
                        {t('Billed USD')}
                      </th>
                      <th className='px-4 py-3 font-medium'>
                        {t('Detail & Request ID')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className='divide-y'>
                    {query.isLoading && (
                      <tr>
                        <td colSpan={7} className='p-6'>
                          <Skeleton className='h-24 w-full rounded-lg' />
                        </td>
                      </tr>
                    )}
                    {query.isSuccess && data?.items.length === 0 && (
                      <tr>
                        <td
                          colSpan={7}
                          className='text-muted-foreground py-12 text-center'
                        >
                          {t(
                            'No anomalous records found in the selected window.'
                          )}
                        </td>
                      </tr>
                    )}
                    {!query.isLoading &&
                      data &&
                      data.items.map((item) => {
                        const reqSize = formatRequestBodySize(
                          item.request_body_size
                        )
                        return (
                          <tr
                            key={`${item.log_id}-${item.request_id}`}
                            className='hover:bg-muted/30 align-top'
                          >
                            <td className='px-4 py-3 whitespace-nowrap'>
                              <div className='font-mono text-[11px] tabular-nums'>
                                {formatTimestampToDate(item.created_at)}
                              </div>
                              {item.status_code > 0 && (
                                <div className='mt-1'>
                                  <span className='rounded bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-rose-600 dark:text-rose-400'>
                                    HTTP {item.status_code}
                                  </span>
                                </div>
                              )}
                            </td>
                            <td className='px-3 py-3'>
                              <div className='flex flex-wrap gap-1'>
                                {item.categories.map((cat) => {
                                  const meta = categoryBadgeMeta(cat, t)
                                  return (
                                    <StatusBadge
                                      key={cat}
                                      label={meta.label}
                                      variant={meta.variant}
                                    />
                                  )
                                })}
                              </div>
                              {item.end_reason && (
                                <div className='text-muted-foreground mt-1 font-mono text-[10px]'>
                                  {item.end_reason}
                                  {item.disconnect_usage
                                    ? ` · ${item.disconnect_usage}`
                                    : ''}
                                </div>
                              )}
                            </td>
                            <td className='px-3 py-3'>
                              <div className='font-medium'>
                                {item.channel_id > 0 && (
                                  <span className='text-muted-foreground mr-1 font-mono'>
                                    #{item.channel_id}
                                  </span>
                                )}
                                {item.channel_name}
                              </div>
                              <div className='text-muted-foreground mt-0.5 font-mono text-[11px]'>
                                {item.model_name || '-'}
                              </div>
                            </td>
                            <td className='px-3 py-3'>
                              <div>{item.username || '-'}</div>
                              <div className='text-muted-foreground mt-0.5 text-[11px]'>
                                {item.group || '-'}
                              </div>
                            </td>
                            <td className='px-3 py-3 text-right font-mono tabular-nums'>
                              <div>
                                {item.prompt_tokens.toLocaleString()} /{' '}
                                {item.completion_tokens.toLocaleString()}
                              </div>
                              {reqSize && (
                                <div className='text-muted-foreground text-[11px]'>
                                  {reqSize}
                                </div>
                              )}
                            </td>
                            <td className='px-3 py-3 text-right font-mono tabular-nums'>
                              <div
                                className={cn(
                                  item.categories.includes(
                                    'zero_quota_consume'
                                  ) &&
                                    'text-rose-600 dark:text-rose-400 font-semibold'
                                )}
                              >
                                {formatUSD(item.billed_usd)}
                              </div>
                              {item.use_time > 0 && (
                                <div className='text-muted-foreground text-[11px]'>
                                  {item.use_time}s
                                </div>
                              )}
                            </td>
                            <td className='max-w-xs px-4 py-3'>
                              {item.detail && (
                                <div className='line-clamp-2 text-[11px] break-all'>
                                  {item.detail}
                                </div>
                              )}
                              {item.request_id && (
                                <div className='text-muted-foreground mt-1 flex items-center gap-1 font-mono text-[10px]'>
                                  <span className='truncate'>
                                    {item.request_id}
                                  </span>
                                  <button
                                    type='button'
                                    onClick={() =>
                                      copyToClipboard(item.request_id)
                                    }
                                    className='hover:text-foreground shrink-0'
                                    title={t('Copy Request ID')}
                                  >
                                    {copiedText === item.request_id ? (
                                      <Check className='size-3 text-emerald-500' />
                                    ) : (
                                      <Copy className='size-3' />
                                    )}
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {data && data.total > pageSize && (
                <div className='flex items-center justify-between border-t px-4 py-2.5 text-xs'>
                  <span className='text-muted-foreground tabular-nums'>
                    {t(
                      'Showing page {{page}} of {{totalPages}} ({{total}} items)',
                      {
                        page,
                        totalPages,
                        total: data.total,
                      }
                    )}
                  </span>
                  <div className='flex items-center gap-1.5'>
                    <Button
                      variant='outline'
                      size='sm'
                      className='h-7 px-2.5 text-xs'
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                    >
                      {t('Previous')}
                    </Button>
                    <Button
                      variant='outline'
                      size='sm'
                      className='h-7 px-2.5 text-xs'
                      disabled={page >= totalPages}
                      onClick={() =>
                        setPage((p) => Math.min(totalPages, p + 1))
                      }
                    >
                      {t('Next')}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </FadeIn>

        {isRoot && refundOpen && (
          <BatchRefundDialog
            onOpenChange={setRefundOpen}
            defaults={{
              startTimestamp: range.start_timestamp,
              endTimestamp: range.end_timestamp,
              channelId,
              modelName: appliedModel,
              category,
            }}
          />
        )}
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
