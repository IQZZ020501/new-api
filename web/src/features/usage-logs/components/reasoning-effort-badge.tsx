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
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

import { formatReasoningEffort, type ReasoningEffortTone } from '../lib/format'

const TONE_CLASS_MAP: Record<ReasoningEffortTone, string> = {
  red: 'border-red-500/25 bg-red-500/[0.08] text-red-600/90 dark:border-red-400/25 dark:bg-red-500/15 dark:text-red-400',
  purple:
    'border-purple-500/25 bg-purple-500/[0.08] text-purple-600/90 dark:border-purple-400/25 dark:bg-purple-500/15 dark:text-purple-400',
  indigo:
    'border-indigo-500/25 bg-indigo-500/[0.08] text-indigo-600/90 dark:border-indigo-400/25 dark:bg-indigo-500/15 dark:text-indigo-400',
  orange:
    'border-orange-500/25 bg-orange-500/[0.08] text-orange-600/90 dark:border-orange-400/25 dark:bg-orange-500/15 dark:text-orange-400',
  amber:
    'border-amber-500/25 bg-amber-500/[0.08] text-amber-700/90 dark:border-amber-400/25 dark:bg-amber-500/15 dark:text-amber-400',
  emerald:
    'border-emerald-500/25 bg-emerald-500/[0.08] text-emerald-700/90 dark:border-emerald-400/25 dark:bg-emerald-500/15 dark:text-emerald-400',
  sky: 'border-sky-500/25 bg-sky-500/[0.08] text-sky-700/90 dark:border-sky-400/25 dark:bg-sky-500/15 dark:text-sky-400',
  neutral: 'border-border/60 bg-muted/40 text-muted-foreground',
}

interface ReasoningEffortBadgeProps {
  effort?: string | null
  className?: string
}

export function ReasoningEffortBadge(props: ReasoningEffortBadgeProps) {
  const { t } = useTranslation()
  const info = formatReasoningEffort(props.effort)
  if (!info) return null

  const label = info.isPersistent ? t('Persistent') : info.label
  const title = info.raw
    ? `${t('Reasoning Effort')}: ${label} (${info.raw})`
    : `${t('Reasoning Effort')}: ${label}`

  return (
    <span
      className={cn(
        'inline-flex h-[17px] shrink-0 items-center rounded-full border px-1.5 text-[10px] leading-none font-medium whitespace-nowrap',
        TONE_CLASS_MAP[info.tone],
        props.className
      )}
      title={title}
    >
      {label}
    </span>
  )
}
