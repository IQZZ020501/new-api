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
import { Search, X } from 'lucide-react'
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

import type { ChannelStatusSnapshot } from '../api'
import { filterModels, modelHealth, type ModelHealth } from '../lib/status'

const colors: Record<ModelHealth, string> = {
  healthy: 'bg-emerald-500',
  degraded: 'bg-amber-500',
  critical: 'bg-red-500',
  idle: 'bg-muted-foreground/45',
  disabled: 'bg-muted-foreground',
}

const emptyHours = Array<null>(24).fill(null)

const columns =
  'lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(0,0.75fr)_minmax(0,1.55fr)_repeat(3,minmax(0,0.65fr))] lg:items-center lg:gap-4'

export function ModelStatusList({
  snapshot,
}: {
  snapshot: ChannelStatusSnapshot
}) {
  const { t } = useTranslation()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<ModelHealth | 'all'>('all')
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
      <p className='text-muted-foreground rounded-xl border py-16 text-center text-sm'>
        {t('No models available')}
      </p>
    )
  }

  return (
    <section className='space-y-4' aria-label={t('Models')}>
      <div className='flex flex-col-reverse gap-3 lg:flex-row lg:items-center lg:justify-between'>
        <div
          role='group'
          aria-label={t('Status')}
          className='flex flex-wrap items-center gap-0.5 sm:gap-1'
        >
          {filters.map((key) => {
            if (key === 'disabled' && !counts.disabled && filter !== key) {
              return null
            }
            return (
              <Button
                key={key}
                variant={filter === key ? 'secondary' : 'ghost'}
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                className={cn(
                  'gap-1 rounded-lg px-1.5 text-xs sm:gap-2 sm:px-2.5 sm:text-[13px]',
                  filter !== key && 'text-muted-foreground'
                )}
              >
                {key !== 'all' && (
                  <span
                    aria-hidden
                    className={cn('size-2 rounded-full', colors[key])}
                  />
                )}
                {labels[key]}
                <span className='text-muted-foreground text-xs tabular-nums'>
                  {counts[key]}
                </span>
              </Button>
            )
          })}
        </div>
        <div className='relative shrink-0 lg:w-60'>
          <Search
            aria-hidden
            className='text-muted-foreground pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2'
          />
          <Input
            aria-label={t('Search models')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Search models')}
            className='h-9 px-9 text-sm'
          />
          {search && (
            <Button
              variant='ghost'
              size='icon-xs'
              className='absolute end-1.5 top-1/2 -translate-y-1/2'
              aria-label={t('Clear search')}
              onClick={() => setSearch('')}
            >
              <X />
            </Button>
          )}
        </div>
      </div>
      <div className='overflow-hidden rounded-xl border'>
        <div
          aria-hidden
          className={cn(
            columns,
            'bg-muted/40 text-muted-foreground hidden border-b px-5 py-3 text-xs font-medium'
          )}
        >
          <span>{t('Model')}</span>
          <span>{t('Current status')}</span>
          <span>{t('Last 24 hours')}</span>
          <span className='text-end'>{t('Success rate')}</span>
          <span className='text-end'>{t('Average latency')}</span>
          <span className='text-end'>{t('Throughput')}</span>
        </div>
        {!visible.length && (
          <p
            role='status'
            className='text-muted-foreground py-14 text-center text-sm'
          >
            {t('No matching results')}
          </p>
        )}
        <ul className='divide-y'>
          {visible.map((row) => {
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
            return (
              <li
                key={row.model_name}
                className={cn(
                  columns,
                  'hover:bg-muted/25 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-4 text-sm sm:px-5'
                )}
              >
                <div className='flex min-w-0 items-center gap-3'>
                  <div
                    aria-hidden
                    className='bg-muted/40 flex size-9 shrink-0 items-center justify-center rounded-lg'
                  >
                    {row.icon ? (
                      getLobeIcon(row.icon, 22)
                    ) : (
                      <span className='text-muted-foreground font-semibold'>
                        {row.model_name[0]?.toUpperCase()}
                      </span>
                    )}
                  </div>
                  <h2 className='min-w-0 font-medium [overflow-wrap:anywhere]'>
                    {row.model_name}
                  </h2>
                </div>
                <div
                  className='inline-flex items-center gap-2 text-[13px]'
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
                    className={cn(
                      'size-2 shrink-0 rounded-full',
                      colors[health]
                    )}
                    aria-hidden
                  />
                  <span className='sr-only'>{t('Current status')}</span>
                  <span
                    className={cn(health === 'idle' && 'text-muted-foreground')}
                  >
                    {indicator}
                  </span>
                </div>
                <div className='col-span-full lg:col-span-1'>
                  <div className='text-muted-foreground mb-1.5 text-xs lg:hidden'>
                    {t('Last 24 hours')}
                  </div>
                  <div
                    className='flex h-5 items-stretch gap-[3px]'
                    role='img'
                    aria-label={
                      metrics || testMetrics
                        ? hourEntries.map((entry) => entry.label).join(', ')
                        : labels.idle
                    }
                  >
                    {hourEntries.map((entry, index) => (
                      <span
                        key={times[index].timestamp}
                        title={entry.label}
                        className={cn(
                          'min-w-0 flex-1 rounded-[2px]',
                          entry.rate == null
                            ? 'bg-muted-foreground/15'
                            : getSuccessRateDotClass(entry.rate)
                        )}
                      />
                    ))}
                  </div>
                </div>
                <dl className='col-span-full grid grid-cols-3 gap-3 lg:contents'>
                  {measurements.map(([label, value]) => (
                    <div key={label} className='min-w-0 lg:text-end'>
                      <dt className='text-muted-foreground mb-1 text-xs lg:sr-only'>
                        {label}
                      </dt>
                      <dd
                        className={cn(
                          'tabular-nums',
                          value === '—' && 'text-muted-foreground'
                        )}
                      >
                        {value}
                      </dd>
                    </div>
                  ))}
                </dl>
              </li>
            )
          })}
        </ul>
      </div>
      <p className='text-muted-foreground text-xs leading-relaxed'>
        {t(
          'Current status uses the latest test from each channel within 24 hours; mixed results are degraded. Without recent tests, it follows requests in the current hour. Each hour prefers actual requests and falls back to channel tests; summary metrics use actual requests when available.'
        )}{' '}
        {t(
          'Hourly success rates are healthy at 90% or above, degraded from 70% to below 90%, and unhealthy below 70%. Gray indicates no samples.'
        )}
      </p>
    </section>
  )
}
