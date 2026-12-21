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
import { AlertTriangle, History, RotateCcw, Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Dialog } from '@/components/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatTimestampToDate } from '@/lib/format'
import { cn } from '@/lib/utils'

import {
  executeOperationsBatchRefund,
  listOperationsRefundHistory,
  previewOperationsBatchRefund,
} from '../api'
import { ANOMALY_CATEGORIES } from '../constants'
import { formatPercent } from '../lib/format'
import type {
  AnomalyCategory,
  OperationsRefundExecuteRequest,
  OperationsRefundRequest,
} from '../types'

const MAX_REFUND_RANGE_SECONDS = 30 * 24 * 3600

const refundAmount = new Intl.NumberFormat(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 6,
})

function formatRefundUSD(amount: number): string {
  if (!Number.isFinite(amount)) return '—'
  if (amount > 0 && amount < 0.000001) {
    return `<$${refundAmount.format(0.000001)}`
  }
  return `$${refundAmount.format(amount)}`
}

function toDateTimeLocal(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function parseDateTimeLocal(value: string): number {
  const ms = new Date(value).getTime()
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : 0
}

type BatchRefundDefaults = {
  startTimestamp: number
  endTimestamp: number
  channelId?: number
  modelName?: string
  category: AnomalyCategory
}

type BatchRefundDialogProps = {
  onOpenChange: (open: boolean) => void
  defaults: BatchRefundDefaults
}

export function BatchRefundDialog(props: BatchRefundDialogProps) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  const [tab, setTab] = useState<'create' | 'history'>('create')
  const [startInput, setStartInput] = useState(() =>
    toDateTimeLocal(new Date(props.defaults.startTimestamp * 1000))
  )
  const [endInput, setEndInput] = useState(() =>
    toDateTimeLocal(new Date(props.defaults.endTimestamp * 1000))
  )
  const [channelIdInput, setChannelIdInput] = useState(
    props.defaults.channelId?.toString() ?? ''
  )
  const [modelInput, setModelInput] = useState(props.defaults.modelName ?? '')
  const [groupInput, setGroupInput] = useState('')
  const [usernameInput, setUsernameInput] = useState('')
  const [ratioPctInput, setRatioPctInput] = useState('100')
  const [excludeRoot, setExcludeRoot] = useState(true)
  const [categoryInput, setCategoryInput] = useState<AnomalyCategory>(
    props.defaults.category
  )
  const [reason, setReason] = useState('')
  const historyQuery = useQuery({
    queryKey: ['operations', 'refund-history'],
    queryFn: listOperationsRefundHistory,
    enabled: tab === 'history',
    retry: false,
  })

  const previewMutation = useMutation({
    mutationFn: previewOperationsBatchRefund,
  })
  const preview = previewMutation.data
  // Detach from any in-flight request when its filters stop matching.
  const invalidatePreview = previewMutation.reset

  const handlePreview = () => {
    const startTs = parseDateTimeLocal(startInput)
    const endTs = parseDateTimeLocal(endInput)
    if (startTs <= 0 || endTs <= 0 || endTs <= startTs) {
      toast.error(t('End time must be after start time'))
      return
    }
    if (endTs - startTs > MAX_REFUND_RANGE_SECONDS) {
      toast.error(t('Refund time window cannot exceed 30 days'))
      return
    }
    const pct = Number(ratioPctInput)
    if (!Number.isInteger(pct) || pct < 1 || pct > 100) {
      toast.error(t('Enter a whole percentage from 1 to 100'))
      return
    }
    const chId = channelIdInput.trim() ? Number(channelIdInput.trim()) : 0
    if (channelIdInput.trim() && (!Number.isSafeInteger(chId) || chId <= 0)) {
      toast.error(t('Channel ID must be a positive integer'))
      return
    }
    const payload: OperationsRefundRequest = {
      start_timestamp: startTs,
      end_timestamp: endTs,
      channel_id: chId > 0 ? chId : undefined,
      model_name: modelInput.trim() || undefined,
      group: groupInput.trim() || undefined,
      username: usernameInput.trim() || undefined,
      category: categoryInput,
      refund_ratio: pct / 100,
      exclude_root: excludeRoot,
    }
    previewMutation.mutate(payload, {
      onError: () => toast.error(t('Failed to preview batch refund')),
    })
  }

  const executeMutation = useMutation({
    mutationFn: executeOperationsBatchRefund,
    onSuccess: (res) => {
      const details = {
        batchId: res.batch_id,
        amount: formatRefundUSD(res.total_refund_usd),
        users: res.affected_users,
      }
      if (res.logs_pending) {
        toast.warning(
          t(
            'Refund batch {{batchId}} credited {{amount}} to {{users}} wallets. Usage logs are pending synchronization. Do not refund again.',
            details
          )
        )
      } else {
        toast.success(
          t(
            'Refund batch {{batchId}} completed: refunded {{amount}} to {{users}} users',
            details
          )
        )
      }
      invalidatePreview()
      setReason('')
      void queryClient.invalidateQueries({ queryKey: ['operations'] })
      setTab('history')
    },
    onError: (err: Error) => {
      const status = isAxiosError(err) ? err.response?.status : undefined
      if (status === 409 || status === 422) {
        invalidatePreview()
        toast.error(
          status === 422
            ? t(
                'No refunds were issued. Check the status and quotas of the affected users and API keys, then preview again.'
              )
            : t('Preview expired. Please preview again before executing.')
        )
        return
      }
      toast.error(t('Failed to execute batch refund'))
    },
  })

  const applyQuickWindow = (mode: '1h' | '6h' | 'today_01' | 'today_00') => {
    const now = new Date()
    const start = new Date(now)
    if (mode === '1h') {
      start.setTime(now.getTime() - 3600_000)
    } else if (mode === '6h') {
      start.setTime(now.getTime() - 6 * 3600_000)
    } else if (mode === 'today_01') {
      start.setHours(1, 0, 0, 0)
    } else {
      start.setHours(0, 0, 0, 0)
    }
    setStartInput(toDateTimeLocal(start))
    setEndInput(toDateTimeLocal(now))
    invalidatePreview()
  }

  const handleExecute = () => {
    if (!reason.trim()) {
      toast.error(t('Please enter a refund reason before executing'))
      return
    }
    if (!previewMutation.isSuccess || !preview?.preview_token) return
    const payload: OperationsRefundExecuteRequest = {
      ...previewMutation.variables,
      reason: reason.trim(),
      preview_token: preview.preview_token,
    }
    executeMutation.mutate(payload)
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!executeMutation.isPending) props.onOpenChange(open)
      }}
      showCloseButton={!executeMutation.isPending}
      title={t('Batch Rollback Refund')}
      description={t(
        'Only anomalous wallet charges are eligible. Each charge can be refunded once, even for a partial refund.'
      )}
      contentClassName={tab === 'history' ? 'sm:max-w-4xl' : 'sm:max-w-2xl'}
      footer={
        tab === 'create' ? (
          <div className='flex w-full flex-wrap items-center justify-between gap-2'>
            <Button
              variant='outline'
              size='sm'
              onClick={handlePreview}
              disabled={previewMutation.isPending || executeMutation.isPending}
              className='gap-1.5'
            >
              <Search className='size-3.5' />
              {previewMutation.isPending
                ? t('Scanning...')
                : t('Preview Refund')}
            </Button>
            <div className='flex items-center gap-2'>
              <Button
                variant='outline'
                size='sm'
                disabled={executeMutation.isPending}
                onClick={() => props.onOpenChange(false)}
              >
                {t('Cancel')}
              </Button>
              <Button
                size='sm'
                variant='destructive'
                onClick={handleExecute}
                disabled={
                  !preview?.preview_token ||
                  preview.matched_logs === 0 ||
                  preview.truncated ||
                  !reason.trim() ||
                  executeMutation.isPending ||
                  previewMutation.isPending
                }
                className='gap-1.5'
              >
                <RotateCcw className='size-3.5' />
                {executeMutation.isPending
                  ? t('Refunding...')
                  : t('Confirm & Refund')}
              </Button>
            </div>
          </div>
        ) : (
          <div className='flex justify-end'>
            <Button
              variant='outline'
              size='sm'
              disabled={executeMutation.isPending}
              onClick={() => props.onOpenChange(false)}
            >
              {t('Close')}
            </Button>
          </div>
        )
      }
    >
      <div className='space-y-4 py-1'>
        {/* Mode Tabs */}
        <div className='bg-muted/60 inline-flex items-center rounded-lg p-0.5'>
          <button
            type='button'
            aria-pressed={tab === 'create'}
            onClick={() => setTab('create')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors',
              tab === 'create'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <RotateCcw className='size-3.5' />
            {t('New Batch Refund')}
          </button>
          <button
            type='button'
            disabled={executeMutation.isPending}
            aria-pressed={tab === 'history'}
            onClick={() => setTab('history')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors',
              tab === 'history'
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <History className='size-3.5' />
            {t('Refund History')}
          </button>
        </div>

        {tab === 'create' ? (
          <fieldset
            className='min-w-0 space-y-3.5'
            disabled={executeMutation.isPending}
          >
            {/* Quick Window Buttons */}
            <div className='flex flex-wrap items-center gap-1.5 text-xs'>
              <span className='text-muted-foreground mr-1'>
                {t('Quick window')}:
              </span>
              {(
                [
                  ['1h', 'Last 1 Hour'],
                  ['6h', 'Last 6 Hours'],
                  ['today_01', 'Since Today 01:00'],
                  ['today_00', 'Since Today 00:00'],
                ] as const
              ).map(([mode, labelKey]) => (
                <button
                  key={mode}
                  type='button'
                  onClick={() => applyQuickWindow(mode)}
                  className='hover:bg-muted rounded-md border px-2 py-0.5 text-[11px] transition-colors'
                >
                  {t(labelKey)}
                </button>
              ))}
            </div>

            {/* Time Range */}
            <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
              <div className='space-y-1'>
                <Label htmlFor='refund-start' className='text-xs'>
                  {t('Start Time')}
                </Label>
                <Input
                  id='refund-start'
                  type='datetime-local'
                  step='1'
                  value={startInput}
                  onChange={(e) => {
                    setStartInput(e.target.value)
                    invalidatePreview()
                  }}
                  className='h-8 text-xs'
                />
              </div>
              <div className='space-y-1'>
                <Label htmlFor='refund-end' className='text-xs'>
                  {t('End Time')}
                </Label>
                <Input
                  id='refund-end'
                  type='datetime-local'
                  step='1'
                  value={endInput}
                  onChange={(e) => {
                    setEndInput(e.target.value)
                    invalidatePreview()
                  }}
                  className='h-8 text-xs'
                />
              </div>
            </div>

            {/* Scope Filters */}
            <div className='grid grid-cols-2 gap-2.5 sm:grid-cols-4'>
              <div className='col-span-full space-y-1'>
                <Label htmlFor='refund-category' className='text-xs'>
                  {t('Anomaly Type')}
                </Label>
                <select
                  id='refund-category'
                  value={categoryInput}
                  onChange={(e) => {
                    setCategoryInput(e.target.value as AnomalyCategory)
                    invalidatePreview()
                  }}
                  className='bg-background border-input h-8 w-full rounded-md border px-2 text-xs'
                >
                  {ANOMALY_CATEGORIES.map((option) => (
                    <option key={option.value} value={option.value}>
                      {t(option.labelKey)}
                    </option>
                  ))}
                </select>
              </div>
              <div className='space-y-1'>
                <Label htmlFor='refund-channel' className='text-xs'>
                  {t('Channel ID')}
                </Label>
                <Input
                  id='refund-channel'
                  inputMode='numeric'
                  value={channelIdInput}
                  onChange={(e) => {
                    setChannelIdInput(e.target.value)
                    invalidatePreview()
                  }}
                  placeholder={t('All')}
                  className='h-8 text-xs'
                />
              </div>
              <div className='space-y-1'>
                <Label htmlFor='refund-model' className='text-xs'>
                  {t('Model')}
                </Label>
                <Input
                  id='refund-model'
                  maxLength={128}
                  value={modelInput}
                  onChange={(e) => {
                    setModelInput(e.target.value)
                    invalidatePreview()
                  }}
                  placeholder={t('All')}
                  className='h-8 text-xs'
                />
              </div>
              <div className='space-y-1'>
                <Label htmlFor='refund-group' className='text-xs'>
                  {t('Group')}
                </Label>
                <Input
                  id='refund-group'
                  maxLength={64}
                  value={groupInput}
                  onChange={(e) => {
                    setGroupInput(e.target.value)
                    invalidatePreview()
                  }}
                  placeholder={t('All')}
                  className='h-8 text-xs'
                />
              </div>
              <div className='space-y-1'>
                <Label htmlFor='refund-user' className='text-xs'>
                  {t('Username')}
                </Label>
                <Input
                  id='refund-user'
                  maxLength={128}
                  value={usernameInput}
                  onChange={(e) => {
                    setUsernameInput(e.target.value)
                    invalidatePreview()
                  }}
                  placeholder={t('All')}
                  className='h-8 text-xs'
                />
              </div>
            </div>

            {/* Refund Ratio & Root Toggle */}
            <div className='grid grid-cols-1 gap-3 sm:grid-cols-2'>
              <div className='space-y-1'>
                <Label htmlFor='refund-ratio' className='text-xs'>
                  {t('Refund Percentage (%)')}
                </Label>
                <div className='flex items-center gap-1.5'>
                  <Input
                    id='refund-ratio'
                    type='number'
                    min='1'
                    max='100'
                    step='1'
                    value={ratioPctInput}
                    onChange={(e) => {
                      setRatioPctInput(e.target.value)
                      invalidatePreview()
                    }}
                    className='h-8 text-xs'
                  />
                  {[100, 50, 25].map((v) => (
                    <button
                      key={v}
                      type='button'
                      onClick={() => {
                        setRatioPctInput(String(v))
                        invalidatePreview()
                      }}
                      className={cn(
                        'rounded-md border px-2 py-1 font-mono text-[11px]',
                        ratioPctInput === String(v)
                          ? 'border-primary bg-primary/10 text-primary font-medium'
                          : 'hover:bg-muted'
                      )}
                    >
                      {v}%
                    </button>
                  ))}
                </div>
              </div>
              <div className='flex items-end pb-1'>
                <label className='flex cursor-pointer items-center gap-2 text-xs select-none'>
                  <input
                    type='checkbox'
                    checked={excludeRoot}
                    onChange={(e) => {
                      setExcludeRoot(e.target.checked)
                      invalidatePreview()
                    }}
                    className='rounded'
                  />
                  <span>{t('Exclude Root account usage')}</span>
                </label>
              </div>
            </div>

            {/* Preview Result */}
            {preview && (
              <div className='bg-muted/30 space-y-3 rounded-xl border p-3.5'>
                <div className='grid grid-cols-2 gap-2 text-xs sm:grid-cols-3'>
                  <div>
                    <div className='text-muted-foreground'>
                      {t('Matched Logs')}
                    </div>
                    <div className='mt-0.5 font-mono text-base font-semibold tabular-nums'>
                      {preview.matched_logs.toLocaleString()}
                    </div>
                  </div>
                  <div>
                    <div className='text-muted-foreground'>
                      {t('Affected Users')}
                    </div>
                    <div className='mt-0.5 font-mono text-base font-semibold tabular-nums'>
                      {preview.affected_users.toLocaleString()}
                    </div>
                  </div>
                  <div className='col-span-full wrap-anywhere sm:col-span-1'>
                    <div className='text-muted-foreground'>
                      {t('Total Refund')}
                    </div>
                    <div className='mt-0.5 font-mono text-base font-semibold text-emerald-600 tabular-nums dark:text-emerald-400'>
                      {formatRefundUSD(preview.total_refund_usd)}
                    </div>
                  </div>
                </div>

                {(preview.already_refunded_logs > 0 ||
                  preview.skipped_root_logs > 0 ||
                  preview.skipped_subscription_logs > 0 ||
                  preview.skipped_unsafe_logs > 0) && (
                  <div className='text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 text-[11px]'>
                    {preview.already_refunded_logs > 0 && (
                      <span>
                        {t('Already refunded skipped')}:{' '}
                        {preview.already_refunded_logs}
                      </span>
                    )}
                    {preview.skipped_root_logs > 0 && (
                      <span>
                        {t('Root logs skipped')}: {preview.skipped_root_logs}
                      </span>
                    )}
                    {preview.skipped_subscription_logs > 0 && (
                      <span>
                        {t('Subscription logs skipped')}:{' '}
                        {preview.skipped_subscription_logs}
                      </span>
                    )}
                    {preview.skipped_unsafe_logs > 0 && (
                      <span>
                        {t('Skipped tasks or unverified charges')}:{' '}
                        {preview.skipped_unsafe_logs}
                      </span>
                    )}
                  </div>
                )}

                {preview.truncated && (
                  <div className='flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-xs text-amber-700 dark:text-amber-300'>
                    <AlertTriangle className='size-4 shrink-0' />
                    <span>
                      {t(
                        'Matched over 20,000 logs. Narrow the time window or filter by channel/model before executing.'
                      )}
                    </span>
                  </div>
                )}

                {preview.users.length > 0 && (
                  <div className='max-h-40 overflow-y-auto rounded-lg border'>
                    <table className='w-full text-left text-xs'>
                      <thead className='bg-muted/50 sticky top-0'>
                        <tr className='text-muted-foreground border-b'>
                          <th className='px-2.5 py-1.5 font-medium'>
                            {t('User')}
                          </th>
                          <th className='px-2.5 py-1.5 text-right font-medium'>
                            {t('Logs')}
                          </th>
                          <th className='px-2.5 py-1.5 text-right font-medium'>
                            {t('Refund Amount')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className='divide-y'>
                        {preview.users.map((u) => (
                          <tr key={u.user_id}>
                            <td className='px-2.5 py-1.5 font-medium'>
                              {u.username}
                            </td>
                            <td className='px-2.5 py-1.5 text-right font-mono tabular-nums'>
                              {u.log_count}
                            </td>
                            <td className='px-2.5 py-1.5 text-right font-mono font-medium text-emerald-600 tabular-nums dark:text-emerald-400'>
                              +{formatRefundUSD(u.refund_usd)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {preview.matched_logs > 0 && !preview.truncated && (
                  <div className='space-y-1.5 pt-1'>
                    <Label htmlFor='refund-reason' className='text-xs'>
                      {t('Refund Reason')}
                    </Label>
                    <Input
                      id='refund-reason'
                      maxLength={200}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder={t(
                        'Example: Channel #28 anomaly billing rollback'
                      )}
                      className='h-8 text-xs'
                    />
                  </div>
                )}
              </div>
            )}
          </fieldset>
        ) : (
          <div className='max-h-80 overflow-auto rounded-xl border'>
            <table className='w-full text-left text-xs'>
              <thead className='bg-muted/50 sticky top-0'>
                <tr className='text-muted-foreground border-b'>
                  <th className='px-3 py-2 font-medium'>{t('Time')}</th>
                  <th className='px-3 py-2 font-medium'>{t('Window')}</th>
                  <th className='px-3 py-2 font-medium'>{t('Scope')}</th>
                  <th className='px-3 py-2 text-right font-medium'>
                    {t('Users / Logs')}
                  </th>
                  <th className='px-3 py-2 text-right font-medium'>
                    {t('Refunded')}
                  </th>
                  <th className='px-3 py-2 font-medium'>{t('Reason')}</th>
                </tr>
              </thead>
              <tbody className='divide-y'>
                {historyQuery.isLoading && (
                  <tr>
                    <td
                      colSpan={6}
                      className='text-muted-foreground py-8 text-center'
                    >
                      {t('Loading...')}
                    </td>
                  </tr>
                )}
                {historyQuery.isError && (
                  <tr>
                    <td
                      colSpan={6}
                      role='alert'
                      className='text-destructive py-8 text-center'
                    >
                      {t('Failed to load refund history')}
                    </td>
                  </tr>
                )}
                {!historyQuery.isLoading &&
                  !historyQuery.isError &&
                  (!historyQuery.data || historyQuery.data.length === 0) && (
                    <tr>
                      <td
                        colSpan={6}
                        className='text-muted-foreground py-8 text-center'
                      >
                        {t('No batch refunds have been executed yet.')}
                      </td>
                    </tr>
                  )}
                {!historyQuery.isLoading &&
                  !historyQuery.isError &&
                  historyQuery.data &&
                  historyQuery.data.map((b) => (
                    <tr key={b.batch_id} className='align-top'>
                      <td className='px-3 py-2 font-mono text-[11px] whitespace-nowrap tabular-nums'>
                        <div>{formatTimestampToDate(b.created_at)}</div>
                        <div className='text-muted-foreground text-[10px]'>
                          {b.operator_name || `#${b.operator_id}`}
                        </div>
                      </td>
                      <td className='px-3 py-2 font-mono text-[10px] whitespace-nowrap tabular-nums'>
                        <div>{formatTimestampToDate(b.start_timestamp)}</div>
                        <div className='text-muted-foreground'>
                          ~ {formatTimestampToDate(b.end_timestamp)}
                        </div>
                      </td>
                      <td className='max-w-44 min-w-32 px-3 py-2 text-[11px] wrap-anywhere'>
                        <div className='line-clamp-2'>
                          {t(
                            ANOMALY_CATEGORIES.find(
                              (item) => item.value === b.category
                            )?.labelKey ?? 'All Anomalies'
                          )}
                        </div>
                        <div className='text-muted-foreground text-[10px]'>
                          {b.channel_id > 0 && (
                            <div>
                              {t('Channel ID')} #{b.channel_id}
                            </div>
                          )}
                          {b.model_name && (
                            <div>
                              {t('Model')} · {b.model_name}
                            </div>
                          )}
                          {b.group && (
                            <div>
                              {t('Group')} · {b.group}
                            </div>
                          )}
                          {b.username && (
                            <div>
                              {t('Username')} · {b.username}
                            </div>
                          )}
                          {b.exclude_root && (
                            <div>{t('Exclude Root account usage')}</div>
                          )}
                        </div>
                      </td>
                      <td className='px-3 py-2 text-right font-mono tabular-nums'>
                        <div>
                          {b.affected_users} / {b.matched_logs}
                        </div>
                        <div className='text-muted-foreground text-[10px]'>
                          {formatPercent(b.refund_ratio * 100, 0)}
                        </div>
                      </td>
                      <td className='px-3 py-2 text-right font-mono font-medium text-emerald-600 tabular-nums dark:text-emerald-400'>
                        {formatRefundUSD(b.total_refund_usd)}
                        {b.logs_pending && (
                          <div className='mt-0.5 text-[10px] text-amber-600 dark:text-amber-400'>
                            {t('Usage logs pending synchronization')}
                          </div>
                        )}
                      </td>
                      <td className='max-w-44 min-w-32 px-3 py-2 text-[11px] wrap-anywhere'>
                        <div>{b.reason}</div>
                        <div className='text-muted-foreground font-mono text-[10px]'>
                          {b.batch_id}
                        </div>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Dialog>
  )
}
