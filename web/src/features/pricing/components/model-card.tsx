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
import { ChevronRight, Copy } from 'lucide-react'
import { memo, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { getLobeIcon } from '@/lib/lobe-icon'
import { cn } from '@/lib/utils'

import { DEFAULT_TOKEN_UNIT } from '../constants'
import {
  getDynamicDisplayGroupRatio,
  getDynamicPricingSummary,
} from '../lib/dynamic-price'
import { parseTags } from '../lib/filters'
import { isTokenBasedModel } from '../lib/model-helpers'
import { formatPrice, formatRequestPrice } from '../lib/price'
import type { PricingModel, TokenUnit } from '../types'
import { ModelBillingModeBadge } from './model-billing-mode-badge'
import { ModelPerfBadge, type ModelPerfBadgeData } from './model-perf-badge'

export interface ModelCardProps {
  model: PricingModel
  onClick: () => void
  priceRate?: number
  usdExchangeRate?: number
  tokenUnit?: TokenUnit
  showRechargePrice?: boolean
  selectedGroup?: string
  perf?: ModelPerfBadgeData
}

export const ModelCard = memo(function ModelCard(props: ModelCardProps) {
  const { t } = useTranslation()
  const { copyToClipboard } = useCopyToClipboard()
  const tokenUnit = props.tokenUnit ?? DEFAULT_TOKEN_UNIT
  const priceRate = props.priceRate ?? 1
  const usdExchangeRate = props.usdExchangeRate ?? 1
  const showRechargePrice = props.showRechargePrice ?? false
  const isTokenBased = isTokenBasedModel(props.model)
  const tokenUnitLabel = tokenUnit === 'K' ? '1K' : '1M'
  const tags = parseTags(props.model.tags)
  const groups = props.model.enable_groups || []
  const endpoints = props.model.supported_endpoint_types || []
  const modelIconKey = props.model.icon || props.model.vendor_icon
  const modelIcon = modelIconKey ? getLobeIcon(modelIconKey, 28) : null
  const initial = props.model.model_name?.charAt(0).toUpperCase() || '?'
  const isDynamicPricing =
    props.model.billing_mode === 'tiered_expr' &&
    Boolean(props.model.billing_expr)
  const hasCachedPrice = isTokenBased && props.model.cache_ratio != null
  const dynamicSummary = isDynamicPricing
    ? getDynamicPricingSummary(props.model, {
        tokenUnit,
        showRechargePrice,
        priceRate,
        usdExchangeRate,
        groupRatioMultiplier: getDynamicDisplayGroupRatio(
          props.model,
          props.selectedGroup
        ),
      })
    : null

  const primaryGroup = groups[0]
  const bottomTags = [...endpoints.slice(0, 2), ...tags.slice(0, 2)]
  const hiddenCount =
    Math.max(groups.length - 1, 0) +
    Math.max(endpoints.length - 2, 0) +
    Math.max(tags.length - 2, 0)

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation()
    copyToClipboard(props.model.model_name || '')
  }

  let priceBlock: ReactNode
  if (dynamicSummary) {
    if (dynamicSummary.isSpecialExpression) {
      priceBlock = (
        <div className='min-w-0'>
          <div className='text-xs font-medium text-amber-700 dark:text-amber-300'>
            {t('Special billing expression')}
          </div>
          <code className='text-muted-foreground/80 mt-1 line-clamp-1 block font-mono text-[11px] break-all'>
            {dynamicSummary.rawExpression}
          </code>
        </div>
      )
    } else if (dynamicSummary.primaryEntries.length > 0) {
      const entries = dynamicSummary.primaryEntries.slice(0, 3)
      priceBlock = (
        <div
          className={cn(
            'grid gap-3',
            entries.length === 1 && 'grid-cols-1',
            entries.length === 2 && 'grid-cols-2',
            entries.length >= 3 && 'grid-cols-3'
          )}
        >
          {entries.map((entry) => (
            <div key={entry.key} className='min-w-0'>
              <div className='text-muted-foreground truncate text-[11px]'>
                {t(entry.shortLabel)}
              </div>
              <div className='text-foreground mt-0.5 truncate font-mono text-[14.5px] font-semibold tabular-nums'>
                {entry.formatted}
              </div>
            </div>
          ))}
        </div>
      )
    } else {
      priceBlock = (
        <div className='text-muted-foreground text-xs font-medium'>
          {t('Dynamic Pricing')}
        </div>
      )
    }
  } else if (isTokenBased) {
    const tokenPrices: { key: string; label: string; value: string }[] = [
      {
        key: 'input',
        label: t('Input'),
        value: formatPrice(
          props.model,
          'input',
          tokenUnit,
          showRechargePrice,
          priceRate,
          usdExchangeRate,
          props.selectedGroup
        ),
      },
      {
        key: 'output',
        label: t('Output'),
        value: formatPrice(
          props.model,
          'output',
          tokenUnit,
          showRechargePrice,
          priceRate,
          usdExchangeRate,
          props.selectedGroup
        ),
      },
    ]
    if (hasCachedPrice) {
      tokenPrices.push({
        key: 'cache',
        label: t('Cached'),
        value: formatPrice(
          props.model,
          'cache',
          tokenUnit,
          showRechargePrice,
          priceRate,
          usdExchangeRate,
          props.selectedGroup
        ),
      })
    }

    priceBlock = (
      <div
        className={cn(
          'grid gap-3',
          tokenPrices.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
        )}
      >
        {tokenPrices.map((item) => (
          <div key={item.key} className='min-w-0'>
            <div className='text-muted-foreground flex items-baseline gap-1 text-[11px]'>
              <span className='truncate'>{item.label}</span>
              <span className='text-muted-foreground/55 shrink-0 font-mono text-[10px]'>
                /{tokenUnitLabel}
              </span>
            </div>
            <div className='text-foreground mt-0.5 truncate font-mono text-[14.5px] font-semibold tabular-nums'>
              {item.value}
            </div>
          </div>
        ))}
      </div>
    )
  } else {
    priceBlock = (
      <div className='flex items-baseline justify-between gap-2'>
        <span className='text-muted-foreground text-[11px]'>
          {t('Per request')}
        </span>
        <span className='text-foreground font-mono text-[15px] font-semibold tabular-nums'>
          {formatRequestPrice(
            props.model,
            showRechargePrice,
            priceRate,
            usdExchangeRate,
            props.selectedGroup
          )}
          <span className='text-muted-foreground/70 ml-1 text-[11px] font-normal'>
            / {t('request')}
          </span>
        </span>
      </div>
    )
  }

  return (
    <article className='bg-card group flex h-full flex-col rounded-[24px] p-5 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] transition-colors hover:ring-black/[0.11] sm:p-6 dark:ring-white/[0.08] dark:hover:ring-white/[0.16]'>
      {/* Top Row: Bare brand logo + vendor label + Copy + Apple Blue Details link */}
      <div className='flex items-center justify-between gap-3'>
        <div className='flex min-w-0 items-center gap-2.5'>
          <div
            aria-hidden
            className='flex size-7 shrink-0 items-center justify-center'
          >
            {modelIcon || (
              <span className='text-muted-foreground text-sm font-semibold'>
                {initial}
              </span>
            )}
          </div>
          {props.model.vendor_name && (
            <span className='text-muted-foreground truncate text-xs font-medium'>
              {props.model.vendor_name}
            </span>
          )}
        </div>

        <div className='flex shrink-0 items-center gap-1'>
          <button
            type='button'
            onClick={handleCopy}
            className='text-muted-foreground hover:bg-muted hover:text-foreground inline-flex size-7.5 items-center justify-center rounded-full transition-colors'
            title={t('Copy')}
            aria-label={t('Copy')}
          >
            <Copy className='size-3.5' />
          </button>
          <button
            type='button'
            onClick={props.onClick}
            className='text-primary hover:bg-primary/10 inline-flex h-7.5 items-center gap-0.5 rounded-full px-2.5 text-xs font-medium transition-colors'
          >
            <span>{t('Details')}</span>
            <ChevronRight className='size-3.5' />
          </button>
        </div>
      </div>

      {/* Model Name & Description (full width — never awkwardly chopped!) */}
      <div className='mt-3.5'>
        <h3 className='text-foreground text-[17.5px] leading-snug font-semibold tracking-[-0.02em] [overflow-wrap:anywhere]'>
          <button
            type='button'
            onClick={props.onClick}
            className='hover:text-primary text-left transition-colors focus-visible:underline focus-visible:outline-none'
          >
            {props.model.model_name}
          </button>
        </h3>
        <p className='text-muted-foreground mt-1.5 line-clamp-2 min-h-[2.625rem] text-[13px] leading-[1.55]'>
          {props.model.description || t('No description available.')}
        </p>
      </div>

      {/* Apple Recessed Ceramic Spec Pricing Tray */}
      <div className='bg-background/85 mt-4 rounded-[16px] px-4 py-3 dark:bg-white/[0.04]'>
        {priceBlock}
      </div>

      {/* Anchored Footer: clean non-overlapping metadata + optional perf summary */}
      <div className='mt-auto flex items-end justify-between gap-3 pt-4'>
        <div className='min-w-0 flex-1 space-y-1.5'>
          <div className='flex flex-wrap items-center gap-x-2 gap-y-1'>
            {primaryGroup && (
              <span className='bg-background text-foreground inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium dark:bg-white/[0.08]'>
                {primaryGroup}
              </span>
            )}
            <ModelBillingModeBadge model={props.model} className='text-xs' />
          </div>

          <div className='text-muted-foreground/80 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px]'>
            {bottomTags.map((item) => (
              <span key={item} className='truncate'>
                {item}
              </span>
            ))}
            {hiddenCount > 0 && (
              <span className='text-muted-foreground/55 font-mono text-[11px]'>
                +{hiddenCount}
              </span>
            )}
          </div>
        </div>

        <ModelPerfBadge perf={props.perf} className='shrink-0' />
      </div>
    </article>
  )
})
