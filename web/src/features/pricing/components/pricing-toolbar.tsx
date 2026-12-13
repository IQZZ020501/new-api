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
  ArrowUpDown,
  Check,
  ChevronDown,
  Filter,
  Grid2X2,
  RotateCcw,
  Table2,
} from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import {
  sideDrawerContentClassName,
  sideDrawerFormClassName,
  sideDrawerHeaderClassName,
} from '@/components/drawer-layout'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

import {
  ENDPOINT_TYPES,
  FILTER_ALL,
  QUOTA_TYPES,
  VIEW_MODES,
  getEndpointTypeLabels,
  getQuotaTypeLabels,
  getSortLabels,
  type SortOption,
  type ViewMode,
} from '../constants'
import { parseTags } from '../lib/filters'
import type { PricingModel, PricingVendor, TokenUnit } from '../types'
import { PricingSidebar } from './pricing-sidebar'

type SegmentOption = {
  value: string
  label?: string
  icon?: React.ComponentType<{ className?: string }>
  tooltip?: string
}

type FilterMenuOption = {
  value: string
  label: string
  meta?: string | number
}

function formatRatioSuffix(ratio: number | undefined): string | undefined {
  if (ratio == null) return undefined
  const formatted = Number.isInteger(ratio)
    ? ratio.toString()
    : ratio.toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
  return `${formatted}x`
}

function FilterDropdownPill(props: {
  label: string
  value: string
  allValue: string
  options: FilterMenuOption[]
  onChange: (value: string) => void
}) {
  const isActive = props.value !== props.allValue
  const activeOption = props.options.find((opt) => opt.value === props.value)
  const triggerText =
    isActive && activeOption ? `${props.label}: ${activeOption.label}` : props.label

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type='button'
            className={cn(
              'inline-flex h-8 max-w-[190px] items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors',
              isActive
                ? 'bg-primary/12 text-primary ring-primary/25 ring-1'
                : 'bg-background/90 text-muted-foreground hover:bg-muted hover:text-foreground dark:bg-white/[0.06] dark:hover:bg-white/[0.11]'
            )}
          />
        }
      >
        <span className='truncate'>{triggerText}</span>
        <ChevronDown className='size-3.5 shrink-0 opacity-70' />
      </DropdownMenuTrigger>
      <DropdownMenuContent align='start' className='max-h-72 min-w-44 overflow-y-auto'>
        {props.options.map((option) => (
          <DropdownMenuItem
            key={option.value}
            onClick={() => props.onChange(option.value)}
            className='justify-between gap-3'
          >
            <span className='flex min-w-0 items-center gap-2'>
              <Check
                className={cn(
                  'text-primary size-3.5 shrink-0',
                  props.value === option.value ? 'opacity-100' : 'opacity-0'
                )}
              />
              <span className='truncate'>{option.label}</span>
            </span>
            {option.meta != null && (
              <span className='text-muted-foreground shrink-0 font-mono text-[11px] tabular-nums'>
                {option.meta}
              </span>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export interface PricingToolbarProps {
  filteredCount: number
  totalCount?: number
  sortBy: string
  onSortChange: (value: string) => void
  tokenUnit: TokenUnit
  onTokenUnitChange: (value: TokenUnit) => void
  showRechargePrice: boolean
  onRechargePriceChange: (value: boolean) => void
  viewMode: ViewMode
  onViewModeChange: (value: ViewMode) => void
  quotaTypeFilter: string
  endpointTypeFilter: string
  vendorFilter: string
  groupFilter: string
  tagFilter: string
  onQuotaTypeChange: (value: string) => void
  onEndpointTypeChange: (value: string) => void
  onVendorChange: (value: string) => void
  onGroupChange: (value: string) => void
  onTagChange: (value: string) => void
  vendors: PricingVendor[]
  groups: string[]
  groupRatios?: Record<string, number>
  tags: string[]
  models: PricingModel[]
  hasActiveFilters: boolean
  activeFilterCount: number
  onClearFilters: () => void
}

function SegmentedControl(props: {
  options: SegmentOption[]
  value: string
  onChange: (value: string) => void
  ariaLabel: string
}) {
  return (
    <div
      role='group'
      aria-label={props.ariaLabel}
      className='bg-foreground/[0.06] inline-flex h-8 items-center rounded-full p-0.5'
    >
      {props.options.map((option) => {
        const Icon = option.icon
        const isActive = option.value === props.value
        const button = (
          <button
            key={option.value}
            type='button'
            onClick={() => props.onChange(option.value)}
            aria-pressed={isActive}
            className={cn(
              'inline-flex h-full items-center justify-center rounded-full text-xs font-medium transition-colors',
              Icon && !option.label ? 'w-7.5' : 'gap-1.5 px-3',
              isActive
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {Icon && <Icon className='size-3.5' />}
            {option.label}
          </button>
        )

        if (!option.tooltip) {
          return button
        }

        return (
          <Tooltip key={option.value}>
            <TooltipTrigger render={button} />
            <TooltipContent side='bottom' className='text-xs'>
              {option.tooltip}
            </TooltipContent>
          </Tooltip>
        )
      })}
    </div>
  )
}

export function PricingToolbar(props: PricingToolbarProps) {
  const { t } = useTranslation()
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)
  const sortLabels = getSortLabels(t)
  const quotaTypeLabels = getQuotaTypeLabels(t)
  const endpointTypeLabels = getEndpointTypeLabels(t)

  const handleTokenUnitChange = useCallback(
    (value: string) => props.onTokenUnitChange(value as TokenUnit),
    [props]
  )

  const handleViewModeChange = useCallback(
    (value: string) => props.onViewModeChange(value as ViewMode),
    [props]
  )

  const handleRechargePriceChange = useCallback(
    (value: string) => props.onRechargePriceChange(value === 'recharge'),
    [props]
  )

  const groupOptions = useMemo<FilterMenuOption[]>(
    () => [
      { value: FILTER_ALL, label: t('All Groups') },
      ...props.groups.map((group) => ({
        value: group,
        label: group,
        meta: formatRatioSuffix(props.groupRatios?.[group]),
      })),
    ],
    [props.groupRatios, props.groups, t]
  )

  const quotaOptions = useMemo<FilterMenuOption[]>(
    () => [
      {
        value: QUOTA_TYPES.ALL,
        label: quotaTypeLabels[QUOTA_TYPES.ALL],
        meta: props.models.length,
      },
      {
        value: QUOTA_TYPES.TOKEN,
        label: quotaTypeLabels[QUOTA_TYPES.TOKEN],
        meta: props.models.filter((m) => m.quota_type === 0).length,
      },
      {
        value: QUOTA_TYPES.REQUEST,
        label: quotaTypeLabels[QUOTA_TYPES.REQUEST],
        meta: props.models.filter((m) => m.quota_type === 1).length,
      },
    ],
    [props.models, quotaTypeLabels]
  )

  const endpointOptions = useMemo<FilterMenuOption[]>(
    () => [
      {
        value: ENDPOINT_TYPES.ALL,
        label: endpointTypeLabels[ENDPOINT_TYPES.ALL],
        meta: props.models.length,
      },
      ...Object.entries(endpointTypeLabels)
        .filter(([value]) => value !== ENDPOINT_TYPES.ALL)
        .map(([value, label]) => ({
          value,
          label,
          meta: props.models.filter(
            (m) => m.supported_endpoint_types?.includes(value) ?? false
          ).length,
        }))
        .filter(
          (item) => item.meta > 0 || item.value === props.endpointTypeFilter
        ),
    ],
    [endpointTypeLabels, props.endpointTypeFilter, props.models]
  )

  const tagOptions = useMemo<FilterMenuOption[]>(
    () => [
      {
        value: FILTER_ALL,
        label: t('All Tags'),
        meta: props.models.length,
      },
      ...props.tags.map((tag) => ({
        value: tag,
        label: tag,
        meta: props.models.filter((m) =>
          parseTags(m.tags)
            .map((item) => item.toLowerCase())
            .includes(tag.toLowerCase())
        ).length,
      })),
    ],
    [props.models, props.tags, t]
  )

  return (
    <div className='bg-card rounded-[20px] px-4 py-3 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_6px_18px_rgba(0,0,0,0.03)] ring-1 ring-black/[0.045] dark:ring-white/[0.08]'>
      <div className='flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between'>
        {/* Left: mobile filter button + result count + desktop Apple filter dropdown pills */}
        <div className='flex flex-wrap items-center gap-2'>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={() => setMobileFiltersOpen(true)}
            className='bg-background/90 text-foreground hover:bg-muted h-8 gap-1.5 rounded-full px-3 text-xs font-medium lg:hidden dark:bg-white/[0.06]'
          >
            <Filter className='size-3.5' />
            {t('Filter')}
            {props.activeFilterCount > 0 && (
              <Badge className='ml-0.5 size-4.5 justify-center rounded-full p-0 text-[10px]'>
                {props.activeFilterCount}
              </Badge>
            )}
          </Button>

          <div className='text-muted-foreground mr-1 flex items-baseline gap-1 text-[13px]'>
            <span className='text-foreground font-semibold tabular-nums'>
              {props.filteredCount.toLocaleString()}
            </span>
            <span>{props.filteredCount === 1 ? t('model') : t('models')}</span>
            {props.hasActiveFilters && props.totalCount != null && (
              <span className='text-muted-foreground/65 text-xs tabular-nums'>
                / {props.totalCount.toLocaleString()}
              </span>
            )}
          </div>

          <div className='hidden flex-wrap items-center gap-1.5 lg:flex'>
            {props.groups.length > 0 && (
              <FilterDropdownPill
                label={t('Groups')}
                value={props.groupFilter}
                allValue={FILTER_ALL}
                options={groupOptions}
                onChange={props.onGroupChange}
              />
            )}
            <FilterDropdownPill
              label={t('Pricing Type')}
              value={props.quotaTypeFilter}
              allValue={QUOTA_TYPES.ALL}
              options={quotaOptions}
              onChange={props.onQuotaTypeChange}
            />
            {endpointOptions.length > 1 && (
              <FilterDropdownPill
                label={t('Endpoint Type')}
                value={props.endpointTypeFilter}
                allValue={ENDPOINT_TYPES.ALL}
                options={endpointOptions}
                onChange={props.onEndpointTypeChange}
              />
            )}
            {props.tags.length > 0 && (
              <FilterDropdownPill
                label={t('Model Tags')}
                value={props.tagFilter}
                allValue={FILTER_ALL}
                options={tagOptions}
                onChange={props.onTagChange}
              />
            )}
            {props.hasActiveFilters && (
              <button
                type='button'
                onClick={props.onClearFilters}
                className='text-primary hover:bg-primary/10 inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-xs font-medium transition-colors'
              >
                <RotateCcw className='size-3' />
                {t('Reset')}
              </button>
            )}
          </div>
        </div>

        {/* Right: Apple Segmented Controls + Sort + View Mode */}
        <div className='flex flex-wrap items-center gap-2'>
          <div className='hidden items-center gap-2 sm:flex'>
            <SegmentedControl
              options={[
                { value: 'standard', label: t('Standard') },
                { value: 'recharge', label: t('Recharge') },
              ]}
              value={props.showRechargePrice ? 'recharge' : 'standard'}
              onChange={handleRechargePriceChange}
              ariaLabel={t('Price display mode')}
            />
            <SegmentedControl
              options={[
                { value: 'M', label: '/1M' },
                { value: 'K', label: '/1K' },
              ]}
              value={props.tokenUnit}
              onChange={handleTokenUnitChange}
              ariaLabel={t('Token unit')}
            />
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  className='bg-background/90 text-foreground hover:bg-muted h-8 gap-1.5 rounded-full px-3 text-xs font-medium shadow-none dark:bg-white/[0.06] dark:hover:bg-white/[0.11]'
                />
              }
            >
              <ArrowUpDown className='text-muted-foreground size-3.5' />
              <span>{sortLabels[props.sortBy as SortOption] || t('Sort')}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align='end' className='w-44'>
              {Object.entries(sortLabels).map(([value, label]) => (
                <DropdownMenuItem
                  key={value}
                  onClick={() => props.onSortChange(value)}
                  className='gap-2'
                >
                  <Check
                    className={cn(
                      'text-primary size-3.5 shrink-0',
                      props.sortBy === value ? 'opacity-100' : 'opacity-0'
                    )}
                  />
                  {label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <SegmentedControl
            options={[
              {
                value: VIEW_MODES.CARD,
                icon: Grid2X2,
                tooltip: t('Card view'),
              },
              {
                value: VIEW_MODES.TABLE,
                icon: Table2,
                tooltip: t('Table view'),
              },
            ]}
            value={props.viewMode}
            onChange={handleViewModeChange}
            ariaLabel={t('View mode')}
          />
        </div>
      </div>

      <Sheet open={mobileFiltersOpen} onOpenChange={setMobileFiltersOpen}>
        <SheetContent
          side='right'
          className={sideDrawerContentClassName('sm:max-w-md')}
        >
          <SheetHeader className={sideDrawerHeaderClassName()}>
            <SheetTitle>{t('Filter')}</SheetTitle>
            <SheetDescription>
              {t('Filter models by provider, group, type, endpoint, and tags.')}
            </SheetDescription>
          </SheetHeader>
          <div className={sideDrawerFormClassName('gap-0')}>
            <PricingSidebar
              quotaTypeFilter={props.quotaTypeFilter}
              endpointTypeFilter={props.endpointTypeFilter}
              vendorFilter={props.vendorFilter}
              groupFilter={props.groupFilter}
              tagFilter={props.tagFilter}
              onQuotaTypeChange={props.onQuotaTypeChange}
              onEndpointTypeChange={props.onEndpointTypeChange}
              onVendorChange={props.onVendorChange}
              onGroupChange={props.onGroupChange}
              onTagChange={props.onTagChange}
              vendors={props.vendors}
              groups={props.groups}
              groupRatios={props.groupRatios}
              tags={props.tags}
              models={props.models}
              hasActiveFilters={props.hasActiveFilters}
              onClearFilters={props.onClearFilters}
              className='rounded-none border-0 bg-transparent p-0 shadow-none ring-0'
            />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  )
}
