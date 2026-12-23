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
import { formatQuota } from '@/lib/format'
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
  const { t } = useTranslation()

  if (props.isLoading) {
    return <Skeleton className='h-4 w-20' />
  }

  const hasCalls = Boolean(props.usage && props.usage.request_count > 0)

  return (
    <button
      type='button'
      onClick={() => props.onOpenUsage(props.apiKey)}
      aria-label={t('View {{days}}-day usage for {{name}}', {
        days: props.days,
        name: props.apiKey.name,
      })}
      className='group focus-visible:ring-ring inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-md py-0.5 text-left outline-none focus-visible:ring-2'
    >
      <span
        className={cn(
          'font-mono text-[13px] leading-5 tabular-nums underline-offset-2 transition-colors group-hover:underline',
          hasCalls
            ? 'text-foreground group-hover:text-primary font-medium'
            : 'text-muted-foreground group-hover:text-foreground font-normal'
        )}
      >
        {props.isError ? '—' : formatQuota(props.usage?.quota ?? 0)}
      </span>
      <BarChart3
        className='text-muted-foreground/60 group-hover:text-primary size-3.5 shrink-0 transition-colors'
        aria-hidden='true'
      />
    </button>
  )
}
