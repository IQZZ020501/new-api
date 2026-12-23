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
import { BarChart3 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { toIntlLocale } from '@/i18n/languages'
import { formatCompactNumber, formatQuota } from '@/lib/format'
import { cn } from '@/lib/utils'

import { TOKEN_USAGE_DAYS_OPTIONS } from '../constants'
import type { ApiKey, TokenUsageDays, TokenUsageSummaryItem } from '../types'

export function TokenUsageDaysSwitcher(props: {
  value: TokenUsageDays
  onChange: (days: TokenUsageDays) => void
  className?: string
}) {
  const { t } = useTranslation()

  return (
    <div
      role='group'
      aria-label={t('Usage Period')}
      className={cn(
        'bg-foreground/[0.06] inline-flex shrink-0 items-center rounded-full p-0.5',
        props.className
      )}
    >
      {TOKEN_USAGE_DAYS_OPTIONS.map((option) => {
        const active = props.value === option.value
        return (
          <button
            key={option.value}
            type='button'
            aria-pressed={active}
            onClick={() => props.onChange(option.value)}
            className={cn(
              'rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors',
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
  )
}

export function ApiKeyUsageCell(props: {
  apiKey: ApiKey
  days: TokenUsageDays
  usage?: TokenUsageSummaryItem
  isLoading: boolean
  isError: boolean
  onOpenUsage: (apiKey: ApiKey) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)

  if (props.isLoading) {
    return (
      <div className='space-y-1 py-0.5'>
        <Skeleton className='h-4 w-16' />
        <Skeleton className='h-3 w-24' />
      </div>
    )
  }

  const hasCalls = Boolean(props.usage && props.usage.request_count > 0)
  const requestsText = hasCalls
    ? formatCompactNumber(props.usage?.request_count ?? 0, locale)
    : '0'
  const tokensText = hasCalls
    ? formatCompactNumber(props.usage?.total_tokens ?? 0, locale)
    : '0'

  let subtitleText = t('No calls')
  if (props.isError) {
    subtitleText = t('Load failed')
  } else if (hasCalls) {
    subtitleText = t('{{requests}} reqs · {{tokens}} tokens', {
      requests: requestsText,
      tokens: tokensText,
    })
  }

  return (
    <button
      type='button'
      onClick={() => props.onOpenUsage(props.apiKey)}
      aria-label={t('View {{days}}-day usage for {{name}}', {
        days: props.days,
        name: props.apiKey.name,
      })}
      className='group hover:bg-muted/60 focus-visible:ring-ring -mx-2 flex w-[calc(100%+1rem)] flex-col items-start rounded-lg px-2 py-1 text-left transition-colors outline-none focus-visible:ring-2'
    >
      <div className='flex w-full items-center justify-between gap-1.5'>
        <span
          className={cn(
            'font-mono text-xs tabular-nums',
            hasCalls
              ? 'text-foreground font-semibold'
              : 'text-muted-foreground font-normal'
          )}
        >
          {props.isError ? '—' : formatQuota(props.usage?.quota ?? 0)}
        </span>
        <BarChart3
          className='text-muted-foreground/60 group-hover:text-primary size-3.5 shrink-0 transition-colors'
          aria-hidden='true'
        />
      </div>
      <span className='text-muted-foreground mt-0.5 truncate text-[11px] tabular-nums'>
        {subtitleText}
      </span>
    </button>
  )
}
