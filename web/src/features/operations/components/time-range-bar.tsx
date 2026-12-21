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
import { RefreshCw, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import type { OperationsTimePreset } from '../types'

const PRESETS: Array<{ value: OperationsTimePreset; labelKey: string }> = [
  { value: 'today', labelKey: 'Today' },
  { value: '24h', labelKey: '24 Hours' },
  { value: '7d', labelKey: '7 Days' },
  { value: '30d', labelKey: '30 Days' },
]

export function OperationsTimeRangeBar(props: {
  preset: OperationsTimePreset
  onPresetChange: (preset: OperationsTimePreset) => void
  onRefresh: () => void
  isFetching?: boolean
  rootOnly?: boolean
  extraActions?: React.ReactNode
}) {
  const { t } = useTranslation()

  return (
    <div className='flex flex-wrap items-center gap-2'>
      {props.rootOnly && (
        <span className='inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-300'>
          <ShieldCheck className='size-3.5' aria-hidden='true' />
          {t('Root Only')}
        </span>
      )}
      <div className='bg-muted/60 inline-flex items-center rounded-lg p-0.5'>
        {PRESETS.map((item) => (
          <button
            key={item.value}
            type='button'
            onClick={() => props.onPresetChange(item.value)}
            className={cn(
              'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
              props.preset === item.value
                ? 'bg-background text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {t(item.labelKey)}
          </button>
        ))}
      </div>
      {props.extraActions}
      <Button
        variant='outline'
        size='sm'
        onClick={props.onRefresh}
        disabled={props.isFetching}
        className='h-8 gap-1.5 px-2.5 text-xs'
      >
        <RefreshCw
          className={cn('size-3.5', props.isFetching && 'animate-spin')}
          aria-hidden='true'
        />
        {t('Refresh')}
      </Button>
    </div>
  )
}
