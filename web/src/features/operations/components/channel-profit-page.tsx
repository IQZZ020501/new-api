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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import { Search, Settings2, SlidersHorizontal, Trash2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { SectionPageLayout } from '@/components/layout'
import { FadeIn } from '@/components/page-transition'
import { StatusBadge } from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import {
  getOperationsChannelProfit,
  getOperationsCostConfig,
  updateOperationsCostConfig,
} from '../api'
import {
  formatMoney,
  formatPercent,
  formatUSD,
  resolveTimeRange,
} from '../lib/format'
import type {
  BillingBasis,
  ChannelCostRule,
  ChannelProfitRow,
  OperationsCostConfig,
  OperationsTimePreset,
  ProfitStatus,
} from '../types'
import { OperationsTimeRangeBar } from './time-range-bar'

const configKey = ['operations', 'cost-config'] as const

function compareProfit(a: number | null, b: number | null, ascending = false) {
  if (a === null) return b === null ? 0 : 1
  if (b === null) return -1
  return ascending ? a - b : b - a
}

function profitTextClass(value: number | null) {
  if (value === null) return 'text-muted-foreground'
  if (value < 0) return 'text-rose-600 dark:text-rose-400'
  return 'text-emerald-600 dark:text-emerald-400'
}

type StatusFilter = 'all' | ProfitStatus
type SortKey = 'revenue' | 'profit_desc' | 'profit_asc' | 'margin' | 'requests'

function statusMeta(
  status: ProfitStatus,
  t: (k: string) => string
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

export function OperationsProfitPage() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const [preset, setPreset] = useState<OperationsTimePreset>('7d')
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [sortKey, setSortKey] = useState<SortKey>('revenue')
  const [hideIdle, setHideIdle] = useState(false)

  // Pin the revision the editor opened with, even if the query refetches.
  const [editingConfig, setEditingConfig] =
    useState<OperationsCostConfig | null>(null)
  const [siteRateInput, setSiteRateInput] = useState('0.25')
  const [currencyInput, setCurrencyInput] = useState('¥')
  const [internalGroupsInput, setInternalGroupsInput] = useState('')
  const [applyToHistory, setApplyToHistory] = useState(false)

  // Per-channel cost dialog state
  const [editingChannel, setEditingChannel] = useState<ChannelProfitRow | null>(
    null
  )
  const [chUpstreamRate, setChUpstreamRate] = useState('1.0')
  const [chMultiplier, setChMultiplier] = useState('1.0')
  const [chBasis, setChBasis] = useState<BillingBasis>('base_usd')
  const [chNote, setChNote] = useState('')

  const range = useMemo(
    () => resolveTimeRange(preset),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [preset, refreshNonce]
  )

  const query = useQuery({
    queryKey: [
      'operations',
      'channel-profit',
      preset,
      range.start_timestamp,
      range.end_timestamp,
    ],
    queryFn: () => getOperationsChannelProfit(range),
    staleTime: 30_000,
  })

  const configQuery = useQuery({
    queryKey: configKey,
    queryFn: getOperationsCostConfig,
    retry: false,
  })

  const closeEditor = () => {
    setEditingConfig(null)
    setEditingChannel(null)
  }

  const saveConfigMutation = useMutation({
    mutationFn: updateOperationsCostConfig,
    onSuccess: async (saved) => {
      await queryClient.cancelQueries({ queryKey: configKey })
      queryClient.setQueryData(configKey, saved)
      toast.success(t('Cost configuration saved'))
      closeEditor()
      void queryClient.invalidateQueries({
        queryKey: ['operations', 'channel-profit'],
      })
      void queryClient.invalidateQueries({
        queryKey: ['operations', 'overview'],
      })
    },
    onError: (err: Error) => {
      if (isAxiosError(err) && err.response?.status === 409) {
        closeEditor()
        toast.error(
          t('Cost configuration changed. Reopen the editor after reloading.')
        )
        void configQuery.refetch()
        void query.refetch()
        return
      }
      toast.error(t('Failed to save cost configuration'))
    },
  })

  const data = query.data
  const config = configQuery.data
  const canEdit =
    configQuery.isSuccess &&
    !configQuery.isFetching &&
    !saveConfigMutation.isPending
  const canSave = canEdit && editingConfig !== null
  const summary = data?.summary
  const sym = summary?.currency_symbol || '¥'

  const openGlobalDialog = () => {
    if (!canEdit || !config) return
    setSiteRateInput(String(config.site_rmb_per_usd))
    setCurrencyInput(config.currency_symbol)
    setInternalGroupsInput(config.internal_groups.join(', '))
    setApplyToHistory(false)
    setEditingConfig(config)
  }

  const openChannelDialog = (row: ChannelProfitRow) => {
    if (!canEdit || !config) return
    setEditingConfig(config)
    setEditingChannel(row)
    const existing = config.channel_costs[row.channel_id]
    setChUpstreamRate(String(existing?.upstream_rmb_per_usd ?? 1.0))
    setChMultiplier(String(existing?.upstream_multiplier ?? 1.0))
    setChBasis(existing?.billing_basis ?? 'base_usd')
    setChNote(existing?.note ?? '')
    setApplyToHistory(false)
  }

  const handleSaveGlobal = () => {
    if (!canSave) return
    const rate = Number(siteRateInput)
    if (!siteRateInput.trim() || !Number.isFinite(rate) || rate < 0) {
      toast.error(t('Please enter a valid non-negative rate'))
      return
    }
    const groups = internalGroupsInput
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
    saveConfigMutation.mutate({
      ...editingConfig,
      site_rmb_per_usd: rate,
      currency_symbol: currencyInput.trim() || '¥',
      internal_groups: groups,
      apply_to_history: applyToHistory,
    })
  }

  const handleSaveChannelRule = () => {
    if (!canSave || !editingChannel) return
    const rate = Number(chUpstreamRate)
    const mult = Number(chMultiplier)
    if (
      !chUpstreamRate.trim() ||
      !chMultiplier.trim() ||
      !Number.isFinite(rate) ||
      rate < 0 ||
      !Number.isFinite(mult) ||
      mult < 0
    ) {
      toast.error(t('Please enter valid non-negative numbers'))
      return
    }
    const nextChannelCosts: Record<string, ChannelCostRule> = {
      ...editingConfig.channel_costs,
      [String(editingChannel.channel_id)]: {
        upstream_rmb_per_usd: rate,
        upstream_multiplier: mult,
        billing_basis: chBasis,
        note: chNote.trim(),
      },
    }
    saveConfigMutation.mutate({
      ...editingConfig,
      channel_only: true,
      apply_to_history: applyToHistory,
      channel_costs: nextChannelCosts,
    })
  }

  const handleRemoveChannelRule = () => {
    if (!canSave || !editingChannel) return
    const nextChannelCosts: Record<string, ChannelCostRule> = {
      ...editingConfig.channel_costs,
    }
    delete nextChannelCosts[String(editingChannel.channel_id)]
    saveConfigMutation.mutate({
      ...editingConfig,
      channel_only: true,
      apply_to_history: applyToHistory,
      channel_costs: nextChannelCosts,
    })
  }

  const lossCount = useMemo(
    () =>
      (data?.channels ?? []).filter((c) => c.profit_status === 'loss').length,
    [data]
  )

  const filteredChannels = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = (data?.channels ?? []).filter((ch) => {
      if (
        hideIdle &&
        ch.requests === 0 &&
        ch.error_requests === 0 &&
        ch.billed_usd === 0 &&
        ch.internal_billed_usd === 0
      ) {
        return false
      }
      if (statusFilter !== 'all' && ch.profit_status !== statusFilter) {
        return false
      }
      if (!q) return true
      return (
        ch.channel_name.toLowerCase().includes(q) ||
        String(ch.channel_id).includes(q) ||
        ch.group.toLowerCase().includes(q) ||
        ch.tag.toLowerCase().includes(q)
      )
    })

    const sorted = [...list]
    sorted.sort((a, b) => {
      switch (sortKey) {
        case 'profit_desc':
          return compareProfit(a.gross_profit_rmb, b.gross_profit_rmb)
        case 'profit_asc':
          return compareProfit(a.gross_profit_rmb, b.gross_profit_rmb, true)
        case 'margin':
          return compareProfit(a.gross_margin_pct, b.gross_margin_pct)
        case 'requests':
          return b.requests - a.requests
        default:
          return b.revenue_rmb - a.revenue_rmb || b.requests - a.requests
      }
    })
    return sorted
  }, [data, hideIdle, search, sortKey, statusFilter])

  return (
    <SectionPageLayout>
      <SectionPageLayout.Title>
        <div className='flex flex-col gap-0.5'>
          <span>{t('Channel Profit')}</span>
          <span className='text-muted-foreground text-xs font-normal'>
            {t(
              'Compare channel revenue, estimated costs and profits, and loss alerts'
            )}
          </span>
        </div>
      </SectionPageLayout.Title>

      <SectionPageLayout.Actions>
        <OperationsTimeRangeBar
          preset={preset}
          onPresetChange={setPreset}
          onRefresh={() => {
            setRefreshNonce((n) => n + 1)
            void configQuery.refetch()
          }}
          isFetching={query.isFetching}
          rootOnly
          extraActions={
            <Button
              variant='outline'
              size='sm'
              onClick={openGlobalDialog}
              disabled={!canEdit}
              className='h-8 gap-1.5 px-2.5 text-xs'
            >
              <Settings2 className='size-3.5' />
              {t('Site Rate & Internal Groups')}
            </Button>
          }
        />
      </SectionPageLayout.Actions>

      <SectionPageLayout.Content>
        {configQuery.isError && (
          <div
            role='alert'
            className='text-destructive flex items-center gap-2 text-sm'
          >
            {t('Failed to load cost configuration')}
            <Button
              variant='outline'
              size='sm'
              onClick={() => configQuery.refetch()}
            >
              {t('Retry')}
            </Button>
          </div>
        )}
        {query.isError && (
          <div
            role='alert'
            className='text-destructive flex items-center gap-2 text-sm'
          >
            {t('Failed to load channel profit report')}
            <Button variant='outline' size='sm' onClick={() => query.refetch()}>
              {t('Retry')}
            </Button>
          </div>
        )}
        {!query.isError && (
          <FadeIn>
            <div className='space-y-4'>
              {/* Compact Summary Row */}
              {query.isLoading || !summary ? (
                <div className='grid grid-cols-2 gap-3 lg:grid-cols-5'>
                  {[1, 2, 3, 4, 5].map((i) => (
                    <Skeleton key={i} className='h-20 rounded-xl' />
                  ))}
                </div>
              ) : (
                <div className='grid grid-cols-2 gap-3 lg:grid-cols-5'>
                  <div className='bg-card rounded-xl border p-3.5'>
                    <div className='text-muted-foreground text-xs'>
                      {t('External Revenue')}
                    </div>
                    <div className='mt-1 font-mono text-lg font-semibold tabular-nums'>
                      {formatMoney(summary.revenue_rmb, sym)}
                    </div>
                  </div>
                  <div className='bg-card rounded-xl border p-3.5'>
                    <div className='text-muted-foreground text-xs'>
                      {t('Upstream Cost')}
                    </div>
                    <div className='mt-1 font-mono text-lg font-semibold tabular-nums'>
                      {formatMoney(summary.cost_rmb, sym)}
                    </div>
                  </div>
                  <div className='bg-card rounded-xl border p-3.5'>
                    <div className='text-muted-foreground text-xs'>
                      {t('Gross Profit')}
                    </div>
                    <div
                      className={cn(
                        'mt-1 font-mono text-lg font-semibold tabular-nums',
                        profitTextClass(summary.gross_profit_rmb)
                      )}
                    >
                      {formatMoney(summary.gross_profit_rmb, sym, {
                        signed: true,
                      })}
                    </div>
                  </div>
                  <div className='bg-card rounded-xl border p-3.5'>
                    <div className='text-muted-foreground text-xs'>
                      {t('Gross Margin')} / {t('Coverage')}
                    </div>
                    <div className='mt-1 font-mono text-lg font-semibold tabular-nums'>
                      {formatPercent(summary.gross_margin_pct)}{' '}
                      <span className='text-muted-foreground text-xs font-normal'>
                        ({formatPercent(summary.cost_coverage_pct)})
                      </span>
                    </div>
                  </div>
                  <div className='bg-card rounded-xl border p-3.5'>
                    <div className='text-muted-foreground text-xs'>
                      {t('Loss Channels')}
                    </div>
                    <div
                      className={cn(
                        'mt-1 font-mono text-lg font-semibold tabular-nums',
                        lossCount > 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      )}
                    >
                      {lossCount}
                    </div>
                  </div>
                </div>
              )}

              {/* Filters */}
              <div className='flex flex-wrap items-center justify-between gap-2.5'>
                <div className='flex flex-wrap items-center gap-2'>
                  <div className='relative w-56'>
                    <Search className='text-muted-foreground absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2' />
                    <Input
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={t('Search channel, group, tag...')}
                      className='h-8 pl-8 text-xs'
                    />
                  </div>
                  <div className='bg-muted/60 inline-flex flex-wrap items-center rounded-lg p-0.5'>
                    {(
                      [
                        ['all', 'All'],
                        ['profit', 'Profitable'],
                        ['loss', 'Loss'],
                        ['unconfigured', 'Cost Unset'],
                        ['internal_only', 'Internal'],
                      ] as Array<[StatusFilter, string]>
                    ).map(([val, labelKey]) => (
                      <button
                        key={val}
                        type='button'
                        onClick={() => setStatusFilter(val)}
                        className={cn(
                          'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                          statusFilter === val
                            ? 'bg-background text-foreground shadow-xs'
                            : 'text-muted-foreground hover:text-foreground'
                        )}
                      >
                        {t(labelKey)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className='flex items-center gap-2'>
                  <label className='text-muted-foreground flex cursor-pointer items-center gap-1.5 text-xs select-none'>
                    <input
                      type='checkbox'
                      checked={hideIdle}
                      onChange={(e) => setHideIdle(e.target.checked)}
                      className='rounded'
                    />
                    {t('Hide idle channels')}
                  </label>
                  <select
                    value={sortKey}
                    onChange={(e) => setSortKey(e.target.value as SortKey)}
                    className='bg-background border-input h-8 rounded-md border px-2 text-xs'
                  >
                    <option value='revenue'>{t('Sort: Revenue')}</option>
                    <option value='profit_desc'>
                      {t('Sort: Highest Profit')}
                    </option>
                    <option value='profit_asc'>
                      {t('Sort: Biggest Loss')}
                    </option>
                    <option value='margin'>{t('Sort: Margin %')}</option>
                    <option value='requests'>{t('Sort: Requests')}</option>
                  </select>
                </div>
              </div>

              {/* Channel Profit Table */}
              <div className='bg-card overflow-hidden rounded-2xl border shadow-xs'>
                <div className='overflow-x-auto'>
                  <table className='w-full text-left text-xs'>
                    <thead>
                      <tr className='bg-muted/40 text-muted-foreground border-b'>
                        <th className='px-4 py-3 font-medium'>
                          {t('Channel')}
                        </th>
                        <th className='px-3 py-3 font-medium'>{t('Status')}</th>
                        <th className='px-3 py-3 text-right font-medium'>
                          {t('Requests')}
                        </th>
                        <th className='px-3 py-3 text-right font-medium'>
                          {t('Billed / Base USD')}
                        </th>
                        <th className='px-3 py-3 text-right font-medium'>
                          {t('Revenue')}
                        </th>
                        <th className='px-3 py-3 text-right font-medium'>
                          {t('Upstream Cost')}
                        </th>
                        <th className='px-3 py-3 text-right font-medium'>
                          {t('Gross Profit')}
                        </th>
                        <th className='px-3 py-3 font-medium'>
                          {t('Cost Rule')}
                        </th>
                        <th className='px-4 py-3 text-right font-medium'>
                          {t('Action')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className='divide-y'>
                      {query.isLoading && (
                        <tr>
                          <td colSpan={9} className='p-6'>
                            <Skeleton className='h-24 w-full rounded-lg' />
                          </td>
                        </tr>
                      )}
                      {!query.isLoading && filteredChannels.length === 0 && (
                        <tr>
                          <td
                            colSpan={9}
                            className='text-muted-foreground py-12 text-center'
                          >
                            {t('No channels match the current filter.')}
                          </td>
                        </tr>
                      )}
                      {!query.isLoading &&
                        filteredChannels.map((ch) => {
                          const meta = statusMeta(ch.profit_status, t)
                          const rule = config
                            ? config.channel_costs[ch.channel_id]
                            : ch.cost_rule
                          return (
                            <tr
                              key={ch.channel_id}
                              className='hover:bg-muted/30 align-top'
                            >
                              <td className='px-4 py-3'>
                                <div className='flex items-center gap-1.5 font-medium'>
                                  <span
                                    className={cn(
                                      'size-1.5 shrink-0 rounded-full',
                                      ch.status === 1
                                        ? 'bg-emerald-500'
                                        : 'bg-muted-foreground/40'
                                    )}
                                  />
                                  <span className='text-muted-foreground font-mono'>
                                    #{ch.channel_id}
                                  </span>
                                  <span>{ch.channel_name}</span>
                                  {ch.tag && (
                                    <span className='bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-[10px]'>
                                      {ch.tag}
                                    </span>
                                  )}
                                </div>
                                <div className='text-muted-foreground mt-0.5 text-[11px]'>
                                  {ch.group || '-'}
                                </div>
                                {ch.top_models && ch.top_models.length > 0 && (
                                  <div className='mt-1 flex flex-wrap gap-1'>
                                    {ch.top_models.map((m) => (
                                      <span
                                        key={m.model_name}
                                        className='bg-muted/60 text-muted-foreground rounded px-1.5 py-0.5 font-mono text-[10px]'
                                      >
                                        {m.model_name}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </td>
                              <td className='px-3 py-3'>
                                <StatusBadge
                                  label={meta.label}
                                  variant={meta.variant}
                                />
                              </td>
                              <td className='px-3 py-3 text-right font-mono tabular-nums'>
                                <div>{ch.requests.toLocaleString()}</div>
                                <div className='text-muted-foreground text-[11px]'>
                                  {ch.requests + ch.error_requests > 0
                                    ? formatPercent(ch.success_rate_pct)
                                    : '—'}
                                </div>
                              </td>
                              <td className='px-3 py-3 text-right font-mono tabular-nums'>
                                <div>{formatUSD(ch.billed_usd)}</div>
                                <div className='text-muted-foreground text-[11px]'>
                                  {t('Base')} {formatUSD(ch.base_usd)}
                                </div>
                              </td>
                              <td className='px-3 py-3 text-right font-mono tabular-nums'>
                                <div>{formatMoney(ch.revenue_rmb, sym)}</div>
                                {ch.internal_billed_usd !== 0 && (
                                  <div className='text-muted-foreground text-[11px]'>
                                    {t('Internal')}{' '}
                                    {formatUSD(ch.internal_billed_usd)}
                                  </div>
                                )}
                              </td>
                              <td className='px-3 py-3 text-right font-mono tabular-nums'>
                                <div>{formatMoney(ch.cost_rmb, sym)}</div>
                                {ch.internal_billed_usd !== 0 && (
                                  <div className='text-muted-foreground text-[11px]'>
                                    {t('Internal')}{' '}
                                    {formatMoney(ch.internal_cost_rmb, sym)}
                                  </div>
                                )}
                              </td>
                              <td className='px-3 py-3 text-right font-mono tabular-nums'>
                                <div
                                  className={cn(
                                    'font-semibold',
                                    profitTextClass(ch.gross_profit_rmb)
                                  )}
                                >
                                  {formatMoney(ch.gross_profit_rmb, sym, {
                                    signed: true,
                                  })}
                                </div>
                                <div className='text-muted-foreground text-[11px]'>
                                  {formatPercent(ch.gross_margin_pct)}
                                </div>
                              </td>
                              <td className='px-3 py-3'>
                                {rule ? (
                                  <div className='space-y-0.5'>
                                    <div className='flex flex-wrap items-center gap-1.5 font-mono text-[11px]'>
                                      <span>
                                        ×{rule.upstream_multiplier} · {sym}
                                        {rule.upstream_rmb_per_usd}/$
                                      </span>
                                      <span className='bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-[10px]'>
                                        ≈{' '}
                                        {formatMoney(
                                          rule.upstream_multiplier *
                                            rule.upstream_rmb_per_usd,
                                          sym,
                                          { decimals: 4 }
                                        )}
                                        /$1
                                      </span>
                                    </div>
                                    <div className='text-muted-foreground text-[10px]'>
                                      {rule.billing_basis === 'billed_usd'
                                        ? t('On billed USD')
                                        : t('On base USD')}
                                      {rule.note ? ` · ${rule.note}` : ''}
                                    </div>
                                  </div>
                                ) : (
                                  <span className='text-muted-foreground text-[11px]'>
                                    {t('Not configured')}
                                  </span>
                                )}
                              </td>
                              <td className='px-4 py-3 text-right'>
                                <Button
                                  variant='outline'
                                  size='sm'
                                  onClick={() => openChannelDialog(ch)}
                                  disabled={!canEdit}
                                  className='h-7 gap-1 px-2 text-xs'
                                >
                                  <SlidersHorizontal className='size-3' />
                                  {rule ? t('Edit Cost') : t('Set Cost')}
                                </Button>
                              </td>
                            </tr>
                          )
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </FadeIn>
        )}

        {/* Global Site Rate & Internal Groups Dialog */}
        <Dialog
          open={Boolean(editingConfig && !editingChannel)}
          onOpenChange={(open) => {
            if (!open) closeEditor()
          }}
          title={t('Site Rate & Internal Groups')}
          description={t(
            'Define how billed site USD converts to actual revenue and which groups are excluded from external revenue.'
          )}
          footer={
            <div className='flex justify-end gap-2'>
              <Button variant='outline' size='sm' onClick={closeEditor}>
                {t('Cancel')}
              </Button>
              <Button size='sm' onClick={handleSaveGlobal} disabled={!canSave}>
                {t('Save')}
              </Button>
            </div>
          }
        >
          <div className='space-y-4 py-1'>
            <div className='grid grid-cols-3 gap-3'>
              <div className='col-span-2 space-y-1.5'>
                <Label className='text-xs'>
                  {t('Site Revenue per $1 Quota')}
                </Label>
                <Input
                  type='number'
                  step='0.01'
                  min='0'
                  value={siteRateInput}
                  onChange={(e) => setSiteRateInput(e.target.value)}
                  placeholder='0.25'
                />
                <p className='text-muted-foreground text-[11px]'>
                  {t('Example: 30 RMB for $120 quota = 0.25')}
                </p>
              </div>
              <div className='space-y-1.5'>
                <Label className='text-xs'>{t('Currency symbol')}</Label>
                <Input
                  value={currencyInput}
                  onChange={(e) => setCurrencyInput(e.target.value)}
                  placeholder='¥'
                />
              </div>
            </div>
            <div className='space-y-1.5'>
              <Label className='text-xs'>
                {t('Internal / Self-Use Groups (comma-separated)')}
              </Label>
              <Input
                value={internalGroupsInput}
                onChange={(e) => setInternalGroupsInput(e.target.value)}
                placeholder='oai-自用'
              />
              <p className='text-muted-foreground text-[11px]'>
                {t(
                  'Usage in these groups counts as 0 external revenue while still tracking internal upstream cost. API keys created by Root accounts are automatically recorded as internal cost.'
                )}
              </p>
            </div>
            <label className='flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-xs select-none'>
              <input
                type='checkbox'
                checked={applyToHistory}
                onChange={(e) => setApplyToHistory(e.target.checked)}
                className='mt-0.5 rounded'
              />
              <span>
                <span className='block font-medium'>
                  {t('Also recalculate historical statistics')}
                </span>
                <span className='text-muted-foreground text-[11px]'>
                  {t(
                    'Overwrite prior saved revisions with this configuration to correct past reports.'
                  )}
                </span>
              </span>
            </label>
          </div>
        </Dialog>

        {/* Per-Channel Cost Rule Dialog */}
        <Dialog
          open={Boolean(editingChannel)}
          onOpenChange={(open) => {
            if (!open) closeEditor()
          }}
          title={
            editingChannel
              ? `${t('Channel Cost Rule')}: #${editingChannel.channel_id} ${editingChannel.channel_name}`
              : t('Channel Cost Rule')
          }
          description={t(
            'Configure the upstream multiplier and purchase rate per $1 to estimate channel gross profit.'
          )}
          footer={
            <div className='flex w-full items-center justify-between gap-2'>
              <div>
                {editingChannel &&
                  editingConfig?.channel_costs[editingChannel.channel_id] && (
                    <Button
                      variant='ghost'
                      size='sm'
                      className='text-rose-600 hover:text-rose-700'
                      onClick={handleRemoveChannelRule}
                      disabled={!canSave}
                    >
                      <Trash2 className='mr-1 size-3.5' />
                      {t('Clear Rule')}
                    </Button>
                  )}
              </div>
              <div className='flex gap-2'>
                <Button variant='outline' size='sm' onClick={closeEditor}>
                  {t('Cancel')}
                </Button>
                <Button
                  size='sm'
                  onClick={handleSaveChannelRule}
                  disabled={!canSave}
                >
                  {t('Save')}
                </Button>
              </div>
            </div>
          }
        >
          <div className='space-y-4 py-1'>
            <div className='grid grid-cols-2 gap-3'>
              <div className='space-y-1.5'>
                <Label className='text-xs'>{t('Upstream Multiplier')}</Label>
                <Input
                  type='number'
                  step='0.01'
                  min='0'
                  value={chMultiplier}
                  onChange={(e) => setChMultiplier(e.target.value)}
                  placeholder='0.10'
                />
                <p className='text-muted-foreground text-[11px]'>
                  {t('Example: 0.10 for 0.1x, 0.24 for 0.24x')}
                </p>
              </div>
              <div className='space-y-1.5'>
                <Label className='text-xs'>
                  {t('Upstream Cost per $1 ({{symbol}})', { symbol: sym })}
                </Label>
                <Input
                  type='number'
                  step='0.01'
                  min='0'
                  value={chUpstreamRate}
                  onChange={(e) => setChUpstreamRate(e.target.value)}
                  placeholder='0.40'
                />
                <p className='text-muted-foreground text-[11px]'>
                  {t('Example: 0.40 RMB/$ or 1.00 RMB/$')}
                </p>
              </div>
            </div>

            <div className='space-y-1.5'>
              <Label className='text-xs'>{t('Calculation Basis')}</Label>
              <select
                value={chBasis}
                onChange={(e) => setChBasis(e.target.value as BillingBasis)}
                className='bg-background border-input h-9 w-full rounded-md border px-2.5 text-xs'
              >
                <option value='base_usd'>
                  {t(
                    'Base USD (removes site group multiplier first — recommended)'
                  )}
                </option>
                <option value='billed_usd'>
                  {t('Billed USD (directly uses site billed quota)')}
                </option>
              </select>
            </div>

            <div className='space-y-1.5'>
              <Label className='text-xs'>{t('Note')}</Label>
              <Input
                value={chNote}
                onChange={(e) => setChNote(e.target.value)}
                placeholder={t('Optional procurement note')}
              />
            </div>

            <label className='flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-xs select-none'>
              <input
                type='checkbox'
                checked={applyToHistory}
                onChange={(e) => setApplyToHistory(e.target.checked)}
                className='mt-0.5 rounded'
              />
              <span>
                <span className='block font-medium'>
                  {t('Also recalculate historical statistics')}
                </span>
                <span className='text-muted-foreground text-[11px]'>
                  {t(
                    'Overwrite prior saved revisions with this configuration to correct past reports.'
                  )}
                </span>
              </span>
            </label>
          </div>
        </Dialog>
      </SectionPageLayout.Content>
    </SectionPageLayout>
  )
}
