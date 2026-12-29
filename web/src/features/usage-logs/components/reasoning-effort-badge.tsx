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
  red: 'border-red-500/30 bg-red-500/10 text-red-600 dark:border-red-400/30 dark:bg-red-500/15 dark:text-red-400',
  purple:
    'border-purple-500/30 bg-purple-500/10 text-purple-600 dark:border-purple-400/30 dark:bg-purple-500/15 dark:text-purple-400',
  orange:
    'border-orange-500/30 bg-orange-500/10 text-orange-600 dark:border-orange-400/30 dark:bg-orange-500/15 dark:text-orange-400',
  amber:
    'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-400',
  emerald:
    'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/15 dark:text-emerald-400',
  sky: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-400',
  neutral: 'border-border/70 bg-muted/50 text-muted-foreground',
}

interface ReasoningEffortBadgeProps {
  effort?: string | null
  className?: string
}

export function ReasoningEffortBadge(props: ReasoningEffortBadgeProps) {
  const { t } = useTranslation()
  const info = formatReasoningEffort(props.effort)
  if (!info) return null

  return (
    <span
      className={cn(
        'inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-[11px] leading-none font-medium whitespace-nowrap',
        TONE_CLASS_MAP[info.tone],
        props.className
      )}
      title={`${t('Reasoning Effort')}: ${info.label}`}
    >
      {info.label}
    </span>
  )
}
