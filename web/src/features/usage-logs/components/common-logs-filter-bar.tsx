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
import { useQuery, useQueryClient, useIsFetching } from '@tanstack/react-query'
import { useNavigate, getRouteApi } from '@tanstack/react-router'
import type { Table } from '@tanstack/react-table'
import { Eye, EyeOff } from 'lucide-react'
import { useState, useCallback, useMemo } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { getEnabledModels } from '@/features/channels/api'
import { getApiKeys } from '@/features/keys/api'
import { getUserModels } from '@/lib/api'

import { LOG_TYPE_ALL_VALUE, LOG_TYPE_FILTERS } from '../constants'
import { buildSearchParams } from '../lib/filter'
import { getDefaultTimeRange } from '../lib/utils'
import type { CommonLogFilters } from '../types'
import { CommonLogsStats } from './common-logs-stats'
import { CompactDateTimeRangePicker } from './compact-date-time-range-picker'
import { LogsFilterField, LogsFilterToolbar } from './logs-filter-toolbar'
import { useLogsViewScope, useUsageLogsContext } from './usage-logs-provider'

const route = getRouteApi('/_authenticated/usage-logs/$section')
const ALL_FILTER_VALUE = '__all__'

type LogTypeValue = (typeof LOG_TYPE_FILTERS)[number]['value']
const logTypeValueSet = new Set<string>(
  LOG_TYPE_FILTERS.map((type) => type.value)
)
const modelTestLogFilters = [
  { label: 'Exclude Model Test Logs', value: 'exclude' },
  { label: 'Include Model Test Logs', value: 'include' },
] as const

type CommonLogDraft = {
  sourceKey: string
  filters: CommonLogFilters
  logType: LogTypeValue
  includeModelTest: boolean
}

function isLogTypeValue(value: string): value is LogTypeValue {
  return logTypeValueSet.has(value)
}

function getLogTypeValue(value: unknown): LogTypeValue {
  return Array.isArray(value) &&
    value.length === 1 &&
    typeof value[0] === 'string' &&
    isLogTypeValue(value[0])
    ? value[0]
    : LOG_TYPE_ALL_VALUE
}

function buildSearchSourceKey(values: {
  startTime?: unknown
  endTime?: unknown
  model?: unknown
  token?: unknown
  includeModelTest?: unknown
  type?: unknown
}) {
  return [
    values.startTime,
    values.endTime,
    values.model,
    values.token,
    values.includeModelTest,
    Array.isArray(values.type) ? values.type.join(',') : values.type,
  ]
    .map((value) => String(value ?? ''))
    .join('\u001f')
}

function collectRowFieldValues<TData>(
  table: Table<TData>,
  field: 'model_name' | 'token_name'
): string[] {
  const values: string[] = []
  for (const row of table.getCoreRowModel().rows) {
    const record = row.original as Record<string, unknown> | null | undefined
    const raw = record?.[field]
    if (typeof raw === 'string' && raw.trim()) {
      values.push(raw.trim())
    }
  }
  return values
}

interface CommonLogsFilterBarProps<TData> {
  table: Table<TData>
  today: ReturnType<typeof getDefaultTimeRange>
}

export function CommonLogsFilterBar<TData>(
  props: CommonLogsFilterBarProps<TData>
) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const searchParams = route.useSearch()
  const { isAdminView: isAdmin } = useLogsViewScope()
  const { sensitiveVisible, setSensitiveVisible } = useUsageLogsContext()
  const fetchingLogs = useIsFetching({ queryKey: ['logs'] })

  const modelsQuery = useQuery({
    queryKey: ['usage-logs', 'filter-models', isAdmin],
    queryFn: async () => {
      if (isAdmin) {
        const res = await getEnabledModels()
        if (res.success && Array.isArray(res.data) && res.data.length > 0) {
          return res.data
        }
      }
      const userRes = await getUserModels()
      return userRes.success && Array.isArray(userRes.data) ? userRes.data : []
    },
    staleTime: 5 * 60 * 1000,
    retry: false,
  })

  const keysQuery = useQuery({
    queryKey: ['usage-logs', 'filter-keys'],
    queryFn: async () => {
      const res = await getApiKeys({ p: 1, size: 100 })
      if (!res.success || !Array.isArray(res.data?.items)) return []
      return res.data.items
        .map((item) => item.name?.trim())
        .filter((name): name is string => Boolean(name))
    },
    staleTime: 60 * 1000,
    retry: false,
  })

  const searchState = useMemo<CommonLogDraft>(() => {
    const { start, end } = props.today
    const sourceValues = {
      startTime: searchParams.startTime ?? start.getTime(),
      endTime: searchParams.endTime ?? end.getTime(),
      model: searchParams.model,
      token: searchParams.token,
      includeModelTest: searchParams.includeModelTest,
      type: searchParams.type,
    }
    const filters: CommonLogFilters = {
      startTime: searchParams.startTime
        ? new Date(searchParams.startTime)
        : start,
      endTime: searchParams.endTime ? new Date(searchParams.endTime) : end,
      model: searchParams.model || undefined,
      token: searchParams.token || undefined,
    }
    return {
      sourceKey: buildSearchSourceKey(sourceValues),
      filters,
      logType: getLogTypeValue(searchParams.type),
      includeModelTest: searchParams.includeModelTest === true,
    }
  }, [
    props.today,
    searchParams.startTime,
    searchParams.endTime,
    searchParams.model,
    searchParams.token,
    searchParams.includeModelTest,
    searchParams.type,
  ])
  const [draft, setDraft] = useState<CommonLogDraft>(() => searchState)
  const activeDraft =
    draft.sourceKey === searchState.sourceKey ? draft : searchState
  const filters = activeDraft.filters
  const logType = activeDraft.logType
  const includeModelTest = activeDraft.includeModelTest

  const handleChange = useCallback(
    (field: keyof CommonLogFilters, value: Date | string | undefined) => {
      setDraft((current) => {
        const base =
          current.sourceKey === searchState.sourceKey ? current : searchState
        return {
          sourceKey: searchState.sourceKey,
          filters: { ...base.filters, [field]: value },
          logType: base.logType,
          includeModelTest: base.includeModelTest,
        }
      })
    },
    [searchState]
  )

  const commitFilters = useCallback(
    (next: {
      filters: CommonLogFilters
      logType: LogTypeValue
      includeModelTest: boolean
    }) => {
      const filterParams = buildSearchParams(next.filters, 'common')
      if (
        next.filters.startTime?.getTime() === props.today.start.getTime() &&
        next.filters.endTime?.getTime() === props.today.end.getTime()
      ) {
        delete filterParams.startTime
        delete filterParams.endTime
      }
      navigate({
        to: '/usage-logs/$section',
        params: { section: 'common' },
        search: {
          ...filterParams,
          type: [next.logType],
          includeModelTest:
            isAdmin && next.includeModelTest ? true : undefined,
          page: 1,
        },
      })
      queryClient.invalidateQueries({ queryKey: ['logs'] })
      queryClient.invalidateQueries({ queryKey: ['usage-logs-stats'] })
    },
    [isAdmin, navigate, props.today, queryClient]
  )

  const handleApply = useCallback(() => {
    commitFilters({ filters, logType, includeModelTest })
  }, [commitFilters, filters, includeModelTest, logType])

  const handleReset = useCallback(() => {
    const { start, end } = getDefaultTimeRange()
    const resetFilters: CommonLogFilters = { startTime: start, endTime: end }
    const resetSearch = {
      type: [LOG_TYPE_ALL_VALUE],
      startTime: start.getTime(),
      endTime: end.getTime(),
    }
    setDraft({
      sourceKey: buildSearchSourceKey(resetSearch),
      filters: resetFilters,
      logType: LOG_TYPE_ALL_VALUE,
      includeModelTest: false,
    })

    navigate({
      to: '/usage-logs/$section',
      params: { section: 'common' },
      search: {
        page: 1,
        type: resetSearch.type,
        includeModelTest: undefined,
      },
    })
    queryClient.invalidateQueries({ queryKey: ['logs'] })
    queryClient.invalidateQueries({ queryKey: ['usage-logs-stats'] })
  }, [navigate, queryClient])

  const modelOptions = useMemo(() => {
    const set = new Set<string>()
    for (const model of modelsQuery.data ?? []) {
      if (model.trim()) set.add(model.trim())
    }
    for (const model of collectRowFieldValues(props.table, 'model_name')) {
      set.add(model)
    }
    if (filters.model) set.add(filters.model)
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [filters.model, modelsQuery.data, props.table])

  const keyOptions = useMemo(() => {
    const set = new Set<string>()
    for (const keyName of keysQuery.data ?? []) {
      if (keyName.trim()) set.add(keyName.trim())
    }
    for (const keyName of collectRowFieldValues(props.table, 'token_name')) {
      set.add(keyName)
    }
    if (filters.token) set.add(filters.token)
    return [...set].sort((a, b) => a.localeCompare(b))
  }, [filters.token, keysQuery.data, props.table])

  const modelSelectItems = useMemo(
    () => [
      { value: ALL_FILTER_VALUE, label: t('All models') },
      ...modelOptions.map((model) => ({ value: model, label: model })),
    ],
    [modelOptions, t]
  )
  const keySelectItems = useMemo(
    () => [
      { value: ALL_FILTER_VALUE, label: t('All Keys') },
      ...keyOptions.map((keyName) => ({ value: keyName, label: keyName })),
    ],
    [keyOptions, t]
  )

  const hasTypeFilter = logType !== LOG_TYPE_ALL_VALUE
  const hasModelTestFilter = isAdmin && includeModelTest
  const hasAdditionalFilters =
    filters.startTime?.getTime() !== props.today.start.getTime() ||
    filters.endTime?.getTime() !== props.today.end.getTime() ||
    Boolean(filters.model) ||
    Boolean(filters.token) ||
    hasTypeFilter ||
    hasModelTestFilter

  const logTypeItems = useMemo(
    () =>
      LOG_TYPE_FILTERS.map((type) => ({
        value: type.value,
        label: t(type.label),
      })),
    [t]
  )
  const logTypeLabel =
    logTypeItems.find((type) => type.value === logType)?.label ?? t('All Types')
  const modelTestLogItems = useMemo(
    () =>
      modelTestLogFilters.map((filter) => ({
        value: filter.value,
        label: t(filter.label),
      })),
    [t]
  )
  const modelTestLogLabel =
    modelTestLogItems.find(
      (filter) => filter.value === (includeModelTest ? 'include' : 'exclude')
    )?.label ?? t('Exclude Model Test Logs')

  const sensitiveToggle = (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant='ghost'
            size='icon'
            onClick={() => setSensitiveVisible(!sensitiveVisible)}
            aria-label={sensitiveVisible ? t('Hide') : t('Show')}
            className='text-muted-foreground hover:text-foreground size-7'
          />
        }
      >
        {sensitiveVisible ? <Eye /> : <EyeOff />}
      </TooltipTrigger>
      <TooltipContent>
        {sensitiveVisible ? t('Hide') : t('Show')}
      </TooltipContent>
    </Tooltip>
  )

  const dateRangeFilter = (
    <LogsFilterField>
      <CompactDateTimeRangePicker
        start={filters.startTime}
        end={filters.endTime}
        onChange={({ start, end }) => {
          handleChange('startTime', start)
          handleChange('endTime', end)
        }}
      />
    </LogsFilterField>
  )

  const modelFilter = (
    <LogsFilterField className='sm:max-w-[200px]'>
      <Select
        items={modelSelectItems}
        value={filters.model || ALL_FILTER_VALUE}
        onValueChange={(value) => {
          const nextModel =
            value && value !== ALL_FILTER_VALUE ? value : undefined
          const nextFilters = { ...filters, model: nextModel }
          setDraft({
            sourceKey: searchState.sourceKey,
            filters: nextFilters,
            logType,
            includeModelTest,
          })
          commitFilters({ filters: nextFilters, logType, includeModelTest })
        }}
      >
        <SelectTrigger>
          <SelectValue>
            <span className='truncate'>
              {filters.model || t('All models')}
            </span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} className='max-h-72'>
          <SelectGroup>
            {modelSelectItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </LogsFilterField>
  )

  const keyFilter = (
    <LogsFilterField className='sm:max-w-[200px]'>
      <Select
        items={keySelectItems}
        value={filters.token || ALL_FILTER_VALUE}
        onValueChange={(value) => {
          const nextToken =
            value && value !== ALL_FILTER_VALUE ? value : undefined
          const nextFilters = { ...filters, token: nextToken }
          setDraft({
            sourceKey: searchState.sourceKey,
            filters: nextFilters,
            logType,
            includeModelTest,
          })
          commitFilters({ filters: nextFilters, logType, includeModelTest })
        }}
      >
        <SelectTrigger>
          <SelectValue>
            <span className='truncate'>{filters.token || t('All Keys')}</span>
          </SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false} className='max-h-72'>
          <SelectGroup>
            {keySelectItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </LogsFilterField>
  )

  const typeFilter = (
    <LogsFilterField>
      <Select
        items={logTypeItems}
        value={logType}
        onValueChange={(value) => {
          const nextLogType =
            value !== null && isLogTypeValue(value) ? value : LOG_TYPE_ALL_VALUE
          setDraft((current) => {
            const base =
              current.sourceKey === searchState.sourceKey
                ? current
                : searchState
            return {
              sourceKey: searchState.sourceKey,
              filters: base.filters,
              logType: nextLogType,
              includeModelTest: base.includeModelTest,
            }
          })
        }}
      >
        <SelectTrigger>
          <SelectValue>{logTypeLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          <SelectGroup>
            {LOG_TYPE_FILTERS.map((type) => (
              <SelectItem key={type.value} value={type.value}>
                {t(type.label)}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </LogsFilterField>
  )
  const modelTestFilter = isAdmin ? (
    <LogsFilterField>
      <Select
        items={modelTestLogItems}
        value={includeModelTest ? 'include' : 'exclude'}
        onValueChange={(value) => {
          setDraft((current) => {
            const base =
              current.sourceKey === searchState.sourceKey
                ? current
                : searchState
            return {
              sourceKey: searchState.sourceKey,
              filters: base.filters,
              logType: base.logType,
              includeModelTest: value === 'include',
            }
          })
        }}
      >
        <SelectTrigger>
          <SelectValue>{modelTestLogLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          <SelectGroup>
            {modelTestLogFilters.map((filter) => (
              <SelectItem key={filter.value} value={filter.value}>
                {t(filter.label)}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </LogsFilterField>
  ) : null

  return (
    <LogsFilterToolbar
      table={props.table}
      stats={<CommonLogsStats />}
      actionStart={sensitiveToggle}
      primaryFilters={
        <>
          {dateRangeFilter}
          {modelFilter}
          {keyFilter}
          {typeFilter}
          {modelTestFilter}
        </>
      }
      mobilePinnedFilters={dateRangeFilter}
      mobileFilters={
        <>
          {modelFilter}
          {keyFilter}
          {typeFilter}
          {modelTestFilter}
        </>
      }
      mobileFilterCount={
        [
          filters.model,
          filters.token,
          hasTypeFilter,
          hasModelTestFilter,
        ].filter(Boolean).length
      }
      hasActiveFilters={hasAdditionalFilters}
      onSearch={handleApply}
      searchLoading={fetchingLogs > 0}
      onReset={handleReset}
    />
  )
}
