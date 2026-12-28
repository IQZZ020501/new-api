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
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import type { Table } from '@tanstack/react-table'
import { Eye, EyeOff } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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

import { AUDIT_LOG_TYPE_FILTERS, LOG_TYPE_ALL_VALUE } from '../constants'
import { buildSearchParams } from '../lib/filter'
import { getDefaultAuditTimeRange } from '../lib/utils'
import type { CommonLogFilters } from '../types'
import { CompactDateTimeRangePicker } from './compact-date-time-range-picker'
import { LogsFilterField, LogsFilterToolbar } from './logs-filter-toolbar'
import { useLogsViewScope, useUsageLogsContext } from './usage-logs-provider'

const route = getRouteApi('/_authenticated/usage-logs/$section')

type AuditLogTypeValue = (typeof AUDIT_LOG_TYPE_FILTERS)[number]['value']
const auditLogTypeValueSet = new Set<string>(
  AUDIT_LOG_TYPE_FILTERS.map((type) => type.value)
)

type AuditLogDraft = {
  sourceKey: string
  filters: CommonLogFilters
  logType: AuditLogTypeValue
}

function isAuditLogTypeValue(value: string): value is AuditLogTypeValue {
  return auditLogTypeValueSet.has(value)
}

function getAuditLogTypeValue(value: unknown): AuditLogTypeValue {
  return Array.isArray(value) &&
    value.length === 1 &&
    typeof value[0] === 'string' &&
    isAuditLogTypeValue(value[0])
    ? value[0]
    : LOG_TYPE_ALL_VALUE
}

function buildAuditSourceKey(values: {
  startTime?: unknown
  endTime?: unknown
  username?: unknown
  type?: unknown
}) {
  return [
    values.startTime,
    values.endTime,
    values.username,
    Array.isArray(values.type) ? values.type.join(',') : values.type,
  ]
    .map((value) => String(value ?? ''))
    .join('\u001f')
}

interface AuditLogsFilterBarProps<TData> {
  table: Table<TData>
  defaultRange: ReturnType<typeof getDefaultAuditTimeRange>
}

export function AuditLogsFilterBar<TData>(
  props: AuditLogsFilterBarProps<TData>
) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const searchParams = route.useSearch()
  const { isAdminView: isAdmin } = useLogsViewScope()
  const { sensitiveVisible, setSensitiveVisible } = useUsageLogsContext()
  const fetchingLogs = useIsFetching({ queryKey: ['logs', 'audit'] })

  const searchState = useMemo<AuditLogDraft>(() => {
    const { start, end } = props.defaultRange
    const sourceValues = {
      startTime: searchParams.startTime ?? start.getTime(),
      endTime: searchParams.endTime ?? end.getTime(),
      username: searchParams.username,
      type: searchParams.type,
    }
    const filters: CommonLogFilters = {
      startTime: searchParams.startTime
        ? new Date(searchParams.startTime)
        : start,
      endTime: searchParams.endTime ? new Date(searchParams.endTime) : end,
      username: searchParams.username || undefined,
    }
    return {
      sourceKey: buildAuditSourceKey(sourceValues),
      filters,
      logType: getAuditLogTypeValue(searchParams.type),
    }
  }, [
    props.defaultRange,
    searchParams.startTime,
    searchParams.endTime,
    searchParams.username,
    searchParams.type,
  ])

  const [draft, setDraft] = useState<AuditLogDraft>(() => searchState)
  const activeDraft =
    draft.sourceKey === searchState.sourceKey ? draft : searchState
  const filters = activeDraft.filters
  const logType = activeDraft.logType

  const handleChange = useCallback(
    (field: keyof CommonLogFilters, value: Date | string | undefined) => {
      setDraft((current) => {
        const base =
          current.sourceKey === searchState.sourceKey ? current : searchState
        return {
          sourceKey: searchState.sourceKey,
          filters: { ...base.filters, [field]: value },
          logType: base.logType,
        }
      })
    },
    [searchState]
  )

  const commitFilters = useCallback(
    (next: { filters: CommonLogFilters; logType: AuditLogTypeValue }) => {
      const filterParams = buildSearchParams(next.filters, 'audit')
      if (
        next.filters.startTime?.getTime() ===
          props.defaultRange.start.getTime() &&
        next.filters.endTime?.getTime() === props.defaultRange.end.getTime()
      ) {
        delete filterParams.startTime
        delete filterParams.endTime
      }
      navigate({
        to: '/usage-logs/$section',
        params: { section: 'audit' },
        search: {
          ...filterParams,
          type: [next.logType],
          page: 1,
        },
      })
      queryClient.invalidateQueries({ queryKey: ['logs', 'audit'] })
    },
    [navigate, props.defaultRange, queryClient]
  )

  const handleApply = useCallback(() => {
    commitFilters({ filters, logType })
  }, [commitFilters, filters, logType])

  const handleReset = useCallback(() => {
    const { start, end } = getDefaultAuditTimeRange()
    const resetFilters: CommonLogFilters = { startTime: start, endTime: end }
    const resetSearch = {
      type: [LOG_TYPE_ALL_VALUE],
      startTime: start.getTime(),
      endTime: end.getTime(),
    }
    setDraft({
      sourceKey: buildAuditSourceKey(resetSearch),
      filters: resetFilters,
      logType: LOG_TYPE_ALL_VALUE,
    })

    navigate({
      to: '/usage-logs/$section',
      params: { section: 'audit' },
      search: {
        page: 1,
        type: resetSearch.type,
      },
    })
    queryClient.invalidateQueries({ queryKey: ['logs', 'audit'] })
  }, [navigate, queryClient])

  const hasTypeFilter = logType !== LOG_TYPE_ALL_VALUE
  const hasAdditionalFilters =
    filters.startTime?.getTime() !== props.defaultRange.start.getTime() ||
    filters.endTime?.getTime() !== props.defaultRange.end.getTime() ||
    Boolean(isAdmin && filters.username) ||
    hasTypeFilter

  const logTypeItems = useMemo(
    () =>
      AUDIT_LOG_TYPE_FILTERS.map((type) => ({
        value: type.value,
        label: t(type.label),
      })),
    [t]
  )
  const logTypeLabel =
    logTypeItems.find((type) => type.value === logType)?.label ?? t('All Types')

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

  const typeFilter = (
    <LogsFilterField>
      <Select
        items={logTypeItems}
        value={logType}
        onValueChange={(value) => {
          const nextLogType =
            value !== null && isAuditLogTypeValue(value)
              ? value
              : LOG_TYPE_ALL_VALUE
          setDraft((current) => {
            const base =
              current.sourceKey === searchState.sourceKey
                ? current
                : searchState
            return {
              sourceKey: searchState.sourceKey,
              filters: base.filters,
              logType: nextLogType,
            }
          })
          commitFilters({ filters, logType: nextLogType })
        }}
      >
        <SelectTrigger>
          <SelectValue>{logTypeLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          <SelectGroup>
            {AUDIT_LOG_TYPE_FILTERS.map((type) => (
              <SelectItem key={type.value} value={type.value}>
                {t(type.label)}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </LogsFilterField>
  )

  const usernameFilter = isAdmin ? (
    <LogsFilterField className='sm:max-w-[180px]'>
      <Input
        value={filters.username ?? ''}
        onChange={(event) =>
          handleChange('username', event.target.value || undefined)
        }
        onKeyDown={(event) => {
          if (event.key === 'Enter') handleApply()
        }}
        placeholder={t('Filter by username...')}
        className='h-8 text-xs'
      />
    </LogsFilterField>
  ) : null

  return (
    <LogsFilterToolbar
      table={props.table}
      actionStart={sensitiveToggle}
      primaryFilters={
        <>
          {dateRangeFilter}
          {typeFilter}
          {usernameFilter}
        </>
      }
      mobilePinnedFilters={dateRangeFilter}
      mobileFilters={
        <>
          {typeFilter}
          {usernameFilter}
        </>
      }
      mobileFilterCount={
        [hasTypeFilter, isAdmin && filters.username].filter(Boolean).length
      }
      hasActiveFilters={hasAdditionalFilters}
      onSearch={handleApply}
      searchLoading={fetchingLogs > 0}
      onReset={handleReset}
    />
  )
}
