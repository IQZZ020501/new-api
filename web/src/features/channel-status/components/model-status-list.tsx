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
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Search,
  X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  formatLatency,
  formatThroughput,
  formatUptimePct,
  getSuccessRateDotClass,
} from '@/features/performance-metrics/lib/format'
import { getLobeIcon } from '@/lib/lobe-icon'
import { cn } from '@/lib/utils'

import type { ChannelStatusRow, ChannelStatusSnapshot } from '../api'
import { filterModels, modelHealth, type ModelHealth } from '../lib/status'

const colors: Record<ModelHealth, string> = {
  healthy: 'bg-emerald-500',
  degraded: 'bg-amber-500',
  critical: 'bg-red-500',
  idle: 'bg-muted-foreground/45',
  disabled: 'bg-muted-foreground',
}

const statusTextStyles: Record<ModelHealth, string> = {
  healthy: 'text-emerald-700 dark:text-emerald-400',
  degraded: 'text-amber-700 dark:text-amber-400',
  critical: 'text-red-700 dark:text-red-400',
  idle: 'text-muted-foreground',
  disabled: 'text-muted-foreground',
}

const emptyHours = Array<null>(24).fill(null)

type TimeSlot = { timestamp: number; label: string }

function ModelStatusItem(props: {
  row: ChannelStatusRow
  times: TimeSlot[]
  labels: Record<ModelHealth, string>
  channelTestLabel: string
}) {
  const { t } = useTranslation()
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null)
  const row = props.row
  const times = props.times
  const labels = props.labels
  const channelTestLabel = props.channelTestLabel
  const health = modelHealth(row)
  const metrics = row.metrics
  const testMetrics = row.test_metrics
  const requestHistory = metrics?.hourly_success_rates ?? emptyHours
  const testHistory = testMetrics?.hourly_success_rates ?? emptyHours
  const indicator = labels[health]

  const hourEntries = emptyHours.map((_, index) => {
    const requestRate = requestHistory[index]
    if (requestRate != null) {
      return {
        rate: requestRate,
        label: `${times[index].label} · ${formatUptimePct(requestRate)}`,
      }
    }
    const testRate = testHistory[index]
    if (testRate != null) {
      return {
        rate: testRate,
        label: `${times[index].label} · ${formatUptimePct(testRate)} (${channelTestLabel})`,
      }
    }
    return {
      rate: null,
      label: `${times[index].label} · ${labels.idle}`,
    }
  })

  let successRate = '—'
  let avgLatency = '—'
  let throughput = '—'
  if (metrics) {
    successRate = formatUptimePct(metrics.success_rate)
    avgLatency = formatLatency(metrics.avg_latency_ms)
    throughput = formatThroughput(metrics.avg_tps)
  } else if (testMetrics) {
    successRate = formatUptimePct(testMetrics.success_rate)
    avgLatency = formatLatency(testMetrics.avg_latency_ms)
  }

  const measurements: [string, string][] = [
    [t('Success rate'), successRate],
    [t('Average latency'), avgLatency],
    [t('Throughput'), throughput],
  ]

  const hoveredEntry = hoveredIndex != null ? hourEntries[hoveredIndex] : null

  return (
    <li className='bg-card flex flex-col justify-between rounded-[24px] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] transition-colors hover:ring-black/[0.09] sm:p-6 dark:ring-white/[0.08] dark:hover:ring-white/[0.15]'>
      <div>
        {/* Card Header: bare icon + crisp model title + clean Apple status label */}
        <div className='flex items-start justify-between gap-3'>
          <div className='flex min-w-0 items-center gap-3'>
            <div
              aria-hidden
              className='flex size-7 shrink-0 items-center justify-center'
            >
              {row.icon ? (
                getLobeIcon(row.icon, 24)
              ) : (
                <span className='text-muted-foreground text-sm font-semibold'>
                  {row.model_name[0]?.toUpperCase()}
                </span>
              )}
            </div>
            <h2 className='text-foreground min-w-0 text-[15.5px] leading-snug font-semibold tracking-[-0.015em] [overflow-wrap:anywhere]'>
              {row.model_name}
            </h2>
          </div>

          <div
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 pt-0.5 text-xs font-medium',
              statusTextStyles[health]
            )}
            title={
              row.last_test
                ? t('Latest channel test: {{time}}', {
                    time: new Date(
                      row.last_test.tested_at * 1000
                    ).toLocaleString(),
                  })
                : undefined
            }
          >
            <span
              className={cn('size-2 shrink-0 rounded-full', colors[health])}
              aria-hidden
            />
            <span className='sr-only'>{t('Current status')}</span>
            <span className={cn(health === 'idle' && 'text-muted-foreground')}>
              {indicator}
            </span>
          </div>
        </div>

        {/* 24-Hour Precision Telemetry Bars */}
        <div className='mt-4.5'>
          <div
            className='flex h-7 items-stretch gap-[3px]'
            role='img'
            aria-label={
              metrics || testMetrics
                ? hourEntries.map((entry) => entry.label).join(', ')
                : labels.idle
            }
            onMouseLeave={() => setHoveredIndex(null)}
          >
            {hourEntries.map((entry, index) => (
              <span
                key={times[index].timestamp}
                title={entry.label}
                onMouseEnter={() => setHoveredIndex(index)}
                className={cn(
                  'min-w-0 flex-1 rounded-[2px] transition-opacity',
                  hoveredIndex != null && hoveredIndex !== index && 'opacity-45',
                  entry.rate == null
                    ? 'bg-muted-foreground/15'
                    : getSuccessRateDotClass(entry.rate)
                )}
              />
            ))}
          </div>
          <div className='text-muted-foreground mt-2 flex min-h-4 items-center justify-between gap-2 text-[11px]'>
            <span>{t('24 hours ago')}</span>
            {hoveredEntry ? (
              <span className='text-foreground font-medium tabular-nums'>
                {hoveredEntry.label}
              </span>
            ) : (
              <span aria-hidden className='bg-border/50 h-px flex-1' />
            )}
            <span>{t('Now')}</span>
          </div>
        </div>
      </div>

      {/* Recessed Ceramic Metric Tray */}
      <dl className='bg-background/85 mt-4 grid grid-cols-3 gap-2 rounded-[14px] px-3.5 py-2.5 dark:bg-white/[0.04]'>
        {measurements.map(([label, value]) => (
          <div key={label} className='min-w-0'>
            <dt className='text-muted-foreground truncate text-[11px]'>
              {label}
            </dt>
            <dd
              className={cn(
                'text-foreground mt-0.5 truncate font-mono text-[13px] font-semibold tabular-nums',
                value === '—' && 'text-muted-foreground font-normal'
              )}
            >
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </li>
  )
}

export function ModelStatusList(props: { snapshot: ChannelStatusSnapshot }) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<ModelHealth | 'all'>('all')
  const snapshot = props.snapshot
  const overall = useMemo(
    () => filterModels(snapshot.models, '', 'all').counts,
    [snapshot.models]
  )
  const { visible, counts } = useMemo(
    () => filterModels(snapshot.models, search, filter),
    [snapshot.models, search, filter]
  )
  const labels = {
    all: t('All'),
    healthy: t('Healthy'),
    degraded: t('Degraded'),
    critical: t('Unhealthy'),
    idle: t('No samples'),
    disabled: t('Disabled'),
  }
  const channelTestLabel = t('Channel test')
  const filters = Object.keys(labels) as (keyof typeof labels)[]
  const times = useMemo(() => {
    const hour = Math.floor(snapshot.updated_at / 3600)
    const formatter = new Intl.DateTimeFormat(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    return emptyHours.map((_, index) => {
      const timestamp = (hour - 23 + index) * 3600000
      return { timestamp, label: formatter.format(timestamp) }
    })
  }, [snapshot.updated_at])

  if (!snapshot.models.length) {
    return (
      <p className='bg-card text-muted-foreground rounded-[24px] py-16 text-center text-sm shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] dark:ring-white/[0.08]'>
        {t('No models available')}
      </p>
    )
  }

  let verdictTone = 'text-foreground'
  let bannerIcon = <Clock className='text-muted-foreground size-6 shrink-0' />
  let bannerHeadline = t('Waiting for model health samples')
  if (overall.critical > 0) {
    verdictTone = 'text-red-700 dark:text-red-400'
    bannerIcon = (
      <AlertCircle className='size-6 shrink-0 text-red-600 dark:text-red-400' />
    )
    bannerHeadline = t('{{count}} models currently unhealthy', {
      count: overall.critical,
    })
  } else if (overall.degraded > 0) {
    verdictTone = 'text-amber-700 dark:text-amber-400'
    bannerIcon = (
      <AlertTriangle className='size-6 shrink-0 text-amber-600 dark:text-amber-400' />
    )
    bannerHeadline = t('{{count}} models experiencing degradation', {
      count: overall.degraded,
    })
  } else if (overall.healthy > 0) {
    verdictTone = 'text-emerald-700 dark:text-emerald-400'
    bannerIcon = (
      <CheckCircle2 className='size-6 shrink-0 text-emerald-600 dark:text-emerald-400' />
    )
    bannerHeadline = t('All active models operational')
  }

  const summaryTiles: {
    key: ModelHealth
    label: string
    count: number
    accentClass: string
  }[] = [
    {
      key: 'healthy',
      label: labels.healthy,
      count: overall.healthy,
      accentClass: 'text-emerald-700 dark:text-emerald-400',
    },
    {
      key: 'degraded',
      label: labels.degraded,
      count: overall.degraded,
      accentClass: 'text-amber-700 dark:text-amber-400',
    },
    {
      key: 'critical',
      label: labels.critical,
      count: overall.critical,
      accentClass: 'text-red-700 dark:text-red-400',
    },
    {
      key: 'idle',
      label: labels.idle,
      count: overall.idle,
      accentClass: 'text-foreground',
    },
  ]

  return (
    <section className='space-y-6' aria-label={t('Models')}>
      {/* Apple System Status Summary Verdict Card */}
      <div className='bg-card rounded-[28px] p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] sm:p-7 dark:ring-white/[0.08]'>
        <div className='flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between'>
          <div className='flex items-center gap-3.5'>
            {bannerIcon}
            <div>
              <p
                className={cn(
                  'text-lg leading-snug font-semibold tracking-[-0.02em] sm:text-xl',
                  verdictTone
                )}
              >
                {bannerHeadline}
              </p>
              <p className='text-muted-foreground mt-0.5 text-xs'>
                {t('{{count}} models', { count: overall.all })}
              </p>
            </div>
          </div>

          <div className='grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:w-[460px]'>
            {summaryTiles.map((tile) => {
              const isSelected = filter === tile.key
              return (
                <button
                  key={tile.key}
                  type='button'
                  onClick={() =>
                    setFilter((current) =>
                      current === tile.key ? 'all' : tile.key
                    )
                  }
                  className={cn(
                    'bg-background/85 flex flex-col items-start rounded-[16px] px-3.5 py-2.5 text-left transition-colors dark:bg-white/[0.04]',
                    isSelected
                      ? 'ring-primary/50 bg-primary/[0.06] ring-1.5 dark:bg-primary/15'
                      : 'hover:bg-muted/80 dark:hover:bg-white/[0.07]'
                  )}
                >
                  <span className='text-muted-foreground flex items-center gap-1.5 text-[11px] font-medium'>
                    <span
                      aria-hidden
                      className={cn('size-1.5 rounded-full', colors[tile.key])}
                    />
                    {tile.label}
                  </span>
                  <span
                    className={cn(
                      'mt-1 text-xl font-semibold tracking-tight tabular-nums',
                      tile.count > 0
                        ? tile.accentClass
                        : 'text-muted-foreground/50'
                    )}
                  >
                    {tile.count}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {/* Filters and search */}
      <div className='flex flex-col-reverse gap-3 lg:flex-row lg:items-center lg:justify-between'>
        <div
          role='group'
          aria-label={t('Status')}
          className='bg-foreground/[0.06] no-scrollbar inline-flex max-w-full flex-nowrap items-center gap-0.5 overflow-x-auto rounded-full p-1'
        >
          {filters.map((key) => {
            if (key === 'disabled' && !counts.disabled && filter !== key) {
              return null
            }
            return (
              <Button
                key={key}
                type='button'
                variant='ghost'
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                className={cn(
                  'h-8 shrink-0 gap-1.5 rounded-full px-3.5 text-xs',
                  filter === key
                    ? 'bg-card text-foreground hover:bg-card shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {key !== 'all' && (
                  <span
                    aria-hidden
                    className={cn('size-1.5 rounded-full', colors[key])}
                  />
                )}
                {labels[key]}
                <span className='text-muted-foreground font-mono text-[11px] tabular-nums'>
                  {counts[key]}
                </span>
              </Button>
            )
          })}
        </div>
        <div className='relative shrink-0 lg:w-72'>
          <Search
            aria-hidden
            className='text-muted-foreground pointer-events-none absolute start-3.5 top-1/2 size-3.5 -translate-y-1/2'
          />
          <Input
            aria-label={t('Search models')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Search models')}
            className='bg-card h-9.5 rounded-full border-0 px-9.5 text-[13px] shadow-[0_1px_2px_rgba(0,0,0,0.03)] ring-1 ring-black/[0.06] dark:ring-white/[0.1]'
          />
          {search && (
            <Button
              type='button'
              variant='ghost'
              size='icon-xs'
              className='absolute end-2 top-1/2 -translate-y-1/2 rounded-full'
              aria-label={t('Clear search')}
              onClick={() => setSearch('')}
            >
              <X />
            </Button>
          )}
        </div>
      </div>

      {/* 2-Column Apple Telemetry Grid */}
      {!visible.length ? (
        <div className='bg-card rounded-[24px] py-16 text-center shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] dark:ring-white/[0.08]'>
          <p role='status' className='text-muted-foreground text-sm'>
            {t('No matching results')}
          </p>
        </div>
      ) : (
        <ul className='grid grid-cols-1 gap-4 lg:grid-cols-2'>
          {visible.map((row) => (
            <ModelStatusItem
              key={row.model_name}
              row={row}
              times={times}
              labels={labels}
              channelTestLabel={channelTestLabel}
            />
          ))}
        </ul>
      )}

      {/* Calm Apple Legend & Methodology Footnote */}
      <footer className='border-border/50 space-y-2 border-t pt-5 text-xs leading-relaxed'>
        <div className='text-muted-foreground flex flex-wrap items-center gap-x-5 gap-y-1.5'>
          <span className='inline-flex items-center gap-1.5'>
            <span className='size-2 rounded-full bg-emerald-500' aria-hidden />
            {labels.healthy} (≥90%)
          </span>
          <span className='inline-flex items-center gap-1.5'>
            <span className='size-2 rounded-full bg-amber-500' aria-hidden />
            {labels.degraded} (70%–90%)
          </span>
          <span className='inline-flex items-center gap-1.5'>
            <span className='size-2 rounded-full bg-red-500' aria-hidden />
            {labels.critical} (&lt;70%)
          </span>
          <span className='inline-flex items-center gap-1.5'>
            <span
              className='bg-muted-foreground/35 size-2 rounded-full'
              aria-hidden
            />
            {labels.idle}
          </span>
        </div>
        <p className='text-muted-foreground/85'>
          {t(
            'Current status uses the latest test from each channel within 24 hours; mixed results are degraded. Without recent tests, it follows requests in the current hour. Each hour prefers actual requests and falls back to channel tests; summary metrics use actual requests when available.'
          )}{' '}
          {t(
            'Hourly success rates are healthy at 90% or above, degraded from 70% to below 90%, and unhealthy below 70%. Gray indicates no samples.'
          )}
        </p>
      </footer>
    </section>
  )
}
