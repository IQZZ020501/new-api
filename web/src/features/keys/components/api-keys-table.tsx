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
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import type { Table as TanstackTable } from '@tanstack/react-table'
import {
  BarChart3,
  ChevronDown,
  Copy,
  Database,
  KeyRound,
  Link2,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import {
  DISABLED_ROW_DESKTOP,
  DISABLED_ROW_MOBILE,
  DataTablePage,
  useDebouncedColumnFilter,
  useDataTable,
} from '@/components/data-table'
import { StatusBadge } from '@/components/status-badge'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import { Input } from '@/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Skeleton } from '@/components/ui/skeleton'
import { useApiInfo } from '@/features/dashboard/hooks/use-status-data'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { useTableUrlState } from '@/hooks/use-table-url-state'
import { formatQuota } from '@/lib/format'
import { cn } from '@/lib/utils'

import { getApiKeys, getTokensUsageSummary, searchApiKeys } from '../api'
import {
  API_KEY_STATUS,
  API_KEY_STATUS_OPTIONS,
  API_KEY_STATUSES,
  ERROR_MESSAGES,
} from '../constants'
import type { ApiKey, TokenUsageDays, TokenUsageSummaryItem } from '../types'
import { TokenUsageDaysSwitcher } from './api-key-usage-controls'
import { ApiKeyCell, UnlimitedQuotaBadge } from './api-keys-cells'
import { useApiKeysColumns } from './api-keys-columns'
import { useApiKeys } from './api-keys-provider'
import { DataTableBulkActions } from './data-table-bulk-actions'
import { DataTableRowActions } from './data-table-row-actions'

const route = getRouteApi('/_authenticated/keys/')
const API_KEYS_COLUMN_VISIBILITY_STORAGE_KEY = 'api-keys:column-visibility'
const API_KEYS_MOBILE_SKELETON_IDS = Array.from(
  { length: 5 },
  (_, index) => `api-key-mobile-skeleton-${index + 1}`
)

function isDisabledApiKeyRow(apiKey: ApiKey) {
  return apiKey.status !== API_KEY_STATUS.ENABLED
}

function ApiKeysMobileSkeleton() {
  return (
    <div className='divide-border overflow-hidden rounded-lg border'>
      {API_KEYS_MOBILE_SKELETON_IDS.map((id) => (
        <div
          key={id}
          className='space-y-2 border-b px-3 py-2.5 last:border-b-0'
        >
          <div className='flex items-center justify-between'>
            <Skeleton className='h-4 w-32' />
            <Skeleton className='h-5 w-16 rounded-md' />
          </div>
          <div className='flex items-center justify-between gap-3'>
            <Skeleton className='h-7 w-44' />
            <Skeleton className='h-8 w-16' />
          </div>
          <Skeleton className='h-3 w-28' />
        </div>
      ))}
    </div>
  )
}

function ApiKeysMobileList(props: {
  table: TanstackTable<ApiKey>
  isLoading: boolean
  usageDays: TokenUsageDays
  usageByTokenId: Map<number, TokenUsageSummaryItem>
  isUsageLoading: boolean
  isUsageError: boolean
  onOpenUsage: (apiKey: ApiKey) => void
}) {
  const { t } = useTranslation()
  const rows = props.table.getRowModel().rows

  if (props.isLoading) return <ApiKeysMobileSkeleton />

  if (!rows.length) {
    return (
      <div className='rounded-lg border p-8'>
        <Empty className='border-none p-0'>
          <EmptyHeader>
            <EmptyMedia variant='icon'>
              <Database className='size-6' />
            </EmptyMedia>
            <EmptyTitle>{t('No API Keys Found')}</EmptyTitle>
            <EmptyDescription>
              {t(
                'No API keys available. Create your first API key to get started.'
              )}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    )
  }

  return (
    <div className='divide-border overflow-hidden rounded-lg border'>
      {rows.map((row) => {
        const apiKey = row.original
        const statusConfig = API_KEY_STATUSES[apiKey.status]
        const total = apiKey.used_quota + apiKey.remain_quota

        return (
          <div
            key={row.id}
            className={cn(
              'bg-card space-y-2.5 border-b px-3 py-2.5 last:border-b-0',
              isDisabledApiKeyRow(apiKey) && DISABLED_ROW_MOBILE
            )}
          >
            <div className='flex items-start justify-between gap-3'>
              <div className='min-w-0'>
                <div className='truncate text-sm font-semibold'>
                  {apiKey.name}
                </div>
                <div className='text-muted-foreground text-[11px]'>
                  {t('API Key')}
                </div>
              </div>
              {statusConfig && (
                <StatusBadge
                  label={t(statusConfig.label)}
                  variant={statusConfig.variant}
                  copyable={false}
                />
              )}
            </div>

            <div className='flex min-w-0 items-center justify-between gap-2'>
              <div className='min-w-0 flex-1 [&_button:first-child]:max-w-full [&_button:first-child]:truncate [&_button:first-child]:px-0'>
                <ApiKeyCell apiKey={apiKey} />
              </div>
              <DataTableRowActions row={row} />
            </div>

            <div className='flex items-center justify-between gap-2 text-xs'>
              <span className='text-muted-foreground'>{t('Quota')}</span>
              {apiKey.unlimited_quota ? (
                <UnlimitedQuotaBadge used={apiKey.used_quota} />
              ) : (
                <span className='font-medium tabular-nums'>
                  {formatQuota(apiKey.remain_quota)}
                  <span className='text-muted-foreground font-normal'>
                    {' / '}
                    {formatQuota(total)}
                  </span>
                </span>
              )}
            </div>

            {(() => {
              const usage = props.usageByTokenId.get(apiKey.id)
              const hasCalls = Boolean(usage && usage.request_count > 0)
              let usageValueNode: React.ReactNode
              if (props.isUsageLoading) {
                usageValueNode = <Skeleton className='h-4 w-20' />
              } else if (props.isUsageError) {
                usageValueNode = (
                  <span className='text-muted-foreground'>—</span>
                )
              } else {
                usageValueNode = (
                  <span className='inline-flex items-center gap-1.5 tabular-nums'>
                    <span
                      className={cn(
                        'font-mono',
                        hasCalls
                          ? 'text-foreground font-medium'
                          : 'text-muted-foreground'
                      )}
                    >
                      {formatQuota(usage?.quota ?? 0)}
                    </span>
                    <BarChart3
                      className='text-muted-foreground/70 size-3.5 shrink-0'
                      aria-hidden='true'
                    />
                  </span>
                )
              }

              return (
                <button
                  type='button'
                  onClick={() => props.onOpenUsage(apiKey)}
                  className='bg-muted/35 hover:bg-muted/60 flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors'
                >
                  <span className='text-muted-foreground'>
                    {t('Usage ({{days}}d)', { days: props.usageDays })}
                  </span>
                  {usageValueNode}
                </button>
              )
            })()}
          </div>
        )
      })}
    </div>
  )
}

export function ApiKeysTable() {
  const { t } = useTranslation()
  const { refreshTrigger, usageDays, setUsageDays, setCurrentRow, setOpen } =
    useApiKeys()
  const [now, setNow] = useState(() => Date.now())

  const handleOpenUsage = useCallback(
    (apiKey: ApiKey) => {
      setCurrentRow(apiKey)
      setOpen('usage')
    },
    [setCurrentRow, setOpen]
  )

  useEffect(() => {
    const intervalId = window.setInterval(() => {
      setNow(Date.now())
    }, 30_000)

    return () => window.clearInterval(intervalId)
  }, [])

  const {
    globalFilter,
    onGlobalFilterChange,
    columnFilters,
    onColumnFiltersChange,
    pagination,
    onPaginationChange,
    ensurePageInRange,
  } = useTableUrlState({
    search: route.useSearch(),
    navigate: route.useNavigate(),
    pagination: { defaultPage: 1, defaultPageSize: 20 },
    globalFilter: { enabled: true, key: 'filter' },
    columnFilters: [
      { columnId: 'status', searchKey: 'status', type: 'array' },
      { columnId: '_tokenSearch', searchKey: 'token', type: 'string' },
    ],
  })

  const {
    value: tokenFilter,
    inputValue: tokenFilterInput,
    setInputValue: setTokenFilterInput,
  } = useDebouncedColumnFilter({
    columnFilters,
    columnId: '_tokenSearch',
    onColumnFiltersChange,
  })
  const shouldSearch = Boolean(globalFilter?.trim() || tokenFilter.trim())

  // Fetch data with React Query
  // eslint-disable-next-line @tanstack/query/exhaustive-deps
  const { data, isLoading, isFetching } = useQuery({
    queryKey: [
      'keys',
      pagination.pageIndex + 1,
      pagination.pageSize,
      globalFilter,
      tokenFilter,
      refreshTrigger,
    ],
    queryFn: async () => {
      const result = shouldSearch
        ? await searchApiKeys({
            keyword: globalFilter,
            token: tokenFilter,
            p: pagination.pageIndex + 1,
            size: pagination.pageSize,
          })
        : await getApiKeys({
            p: pagination.pageIndex + 1,
            size: pagination.pageSize,
          })

      if (!result.success) {
        toast.error(
          result.message ||
            t(
              shouldSearch
                ? ERROR_MESSAGES.SEARCH_FAILED
                : ERROR_MESSAGES.LOAD_FAILED
            )
        )
        return { items: [], total: 0 }
      }

      return {
        items: result.data?.items || [],
        total: result.data?.total || 0,
      }
    },
    placeholderData: (previousData) => previousData,
  })

  const apiKeys = useMemo(() => data?.items ?? [], [data?.items])
  const visibleTokenIds = useMemo(
    () => apiKeys.map((item) => item.id),
    [apiKeys]
  )

  const usageSummaryQuery = useQuery({
    queryKey: [
      'keys-usage-summary',
      usageDays,
      visibleTokenIds,
      refreshTrigger,
    ],
    queryFn: async () => {
      const res = await getTokensUsageSummary({
        days: usageDays,
        tokenIds: visibleTokenIds,
      })
      if (!res.success || !res.data) {
        throw new Error(res.message || t(ERROR_MESSAGES.USAGE_LOAD_FAILED))
      }
      return res.data
    },
    enabled: visibleTokenIds.length > 0,
    staleTime: 30_000,
    placeholderData: (previousData) => previousData,
  })

  const usageByTokenId = useMemo(() => {
    const map = new Map<number, TokenUsageSummaryItem>()
    for (const item of usageSummaryQuery.data?.items ?? []) {
      map.set(item.token_id, item)
    }
    return map
  }, [usageSummaryQuery.data?.items])

  const columns = useApiKeysColumns(now, {
    days: usageDays,
    usageByTokenId,
    isLoading:
      visibleTokenIds.length > 0 &&
      usageSummaryQuery.isLoading &&
      !usageSummaryQuery.data,
    isError: usageSummaryQuery.isError && !usageSummaryQuery.data,
    onOpenUsage: handleOpenUsage,
  })

  const { copyToClipboard } = useCopyToClipboard({ notify: false })
  const { items: apiInfoItems } = useApiInfo()
  const formatApiBaseUrl = (rawUrl: string) => {
    const trimmed = rawUrl.trim().replace(/\/+$/, '')
    if (!trimmed) return '/v1'
    return trimmed.endsWith('/v1') ? trimmed : `${trimmed}/v1`
  }
  const configuredRoutes = useMemo(
    () =>
      apiInfoItems
        .filter((item) => Boolean(item?.url?.trim()))
        .map((item) => ({
          ...item,
          baseUrl: formatApiBaseUrl(item.url),
        })),
    [apiInfoItems]
  )
  const fallbackBaseUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/v1` : '/v1'
  const baseUrl = configuredRoutes[0]?.baseUrl || fallbackBaseUrl

  const vaultSummary = useMemo(() => {
    let enabled = 0
    let disabled = 0
    let usedQuota = 0
    for (const item of apiKeys) {
      if (item.status === API_KEY_STATUS.ENABLED) {
        enabled += 1
      } else {
        disabled += 1
      }
      usedQuota += Number(item.used_quota) || 0
    }
    return { enabled, disabled, usedQuota }
  }, [apiKeys])

  const handleCopyBaseUrl = async (targetUrl: string = baseUrl) => {
    const copied = await copyToClipboard(targetUrl)
    if (copied) {
      toast.success(t('Copied to clipboard'))
    } else {
      toast.error(t('Failed to copy to clipboard'))
    }
  }

  const { table } = useDataTable({
    data: apiKeys,
    columns,
    enableRowSelection: true,
    columnFilters,
    columnVisibilityStorageKey: API_KEYS_COLUMN_VISIBILITY_STORAGE_KEY,
    globalFilter,
    pagination,
    globalFilterFn: () => true,
    onPaginationChange,
    onGlobalFilterChange,
    onColumnFiltersChange,
    manualPagination: true,
    totalCount: data?.total || 0,
    ensurePageInRange,
  })

  return (
    <div className='flex h-full min-h-0 flex-col gap-4'>
      {/* Floating Apple Properties & Base URL Pill Bar */}
      <div className='bg-card flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-[20px] px-5 py-3 shadow-[0_2px_16px_rgba(0,0,0,0.035)] dark:ring-1 dark:ring-white/[0.08]'>
        <div className='flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs'>
          <div className='flex items-center gap-2'>
            <KeyRound className='text-primary size-3.5' aria-hidden='true' />
            <span className='text-muted-foreground'>{t('API Keys')}</span>
            <span className='text-foreground font-semibold tabular-nums'>
              {data?.total ?? 0}
            </span>
          </div>
          <div className='bg-border/70 hidden h-3.5 w-px sm:block' />
          <div className='flex items-center gap-1.5'>
            <span
              className='bg-success size-2 rounded-full'
              aria-hidden='true'
            />
            <span className='text-muted-foreground'>{t('Enabled')}</span>
            <span className='text-foreground font-semibold tabular-nums'>
              {vaultSummary.enabled}
            </span>
          </div>
          <div className='flex items-center gap-1.5'>
            <span
              className='bg-muted-foreground/45 size-2 rounded-full'
              aria-hidden='true'
            />
            <span className='text-muted-foreground'>{t('Disabled')}</span>
            <span className='text-foreground font-semibold tabular-nums'>
              {vaultSummary.disabled}
            </span>
          </div>
          <div className='bg-border/70 hidden h-3.5 w-px sm:block' />
          <div className='flex items-center gap-1.5'>
            <span className='text-muted-foreground'>{t('Used')}</span>
            <span className='text-foreground font-semibold tabular-nums'>
              {formatQuota(vaultSummary.usedQuota)}
            </span>
          </div>
          {visibleTokenIds.length > 0 && (
            <>
              <div className='bg-border/70 hidden h-3.5 w-px sm:block' />
              <div className='flex items-center gap-1.5'>
                <span className='text-muted-foreground'>
                  {t('Last {{days}}d', { days: usageDays })}
                </span>
                <span className='text-foreground font-mono font-semibold tabular-nums'>
                  {usageSummaryQuery.isLoading && !usageSummaryQuery.data
                    ? '...'
                    : formatQuota(usageSummaryQuery.data?.total.quota ?? 0)}
                </span>
              </div>
            </>
          )}
        </div>

        <div className='flex flex-wrap items-center gap-2.5'>
          <TokenUsageDaysSwitcher value={usageDays} onChange={setUsageDays} />
          <div className='bg-background/90 flex min-w-0 items-center gap-2 rounded-full px-3.5 py-1 dark:bg-white/[0.05]'>
            <Link2
              className='text-muted-foreground size-3 shrink-0'
              aria-hidden='true'
            />
            <span className='text-muted-foreground hidden shrink-0 text-[11px] sm:inline'>
              {t('API Base URL')}
            </span>
            {configuredRoutes.length > 1 ? (
              <Popover>
                <PopoverTrigger
                  render={
                    <button
                      type='button'
                      className='text-foreground inline-flex max-w-[15rem] items-center gap-1 font-mono text-[11.5px] hover:underline'
                      title={baseUrl}
                    />
                  }
                >
                  <span className='truncate'>{baseUrl}</span>
                  <ChevronDown
                    className='text-muted-foreground size-3 shrink-0'
                    aria-hidden='true'
                  />
                </PopoverTrigger>
                <PopoverContent
                  align='end'
                  className='w-80 rounded-2xl p-2.5'
                >
                  <div className='space-y-1.5'>
                    {configuredRoutes.map((item) => (
                      <div
                        key={`${item.route}-${item.baseUrl}`}
                        className='hover:bg-muted/50 flex items-start justify-between gap-2 rounded-xl px-2.5 py-2 transition-colors'
                      >
                        <div className='min-w-0 space-y-0.5'>
                          <div className='flex items-center gap-1.5'>
                            {item.route && (
                              <span className='bg-primary/10 text-primary rounded-full px-2 py-0.5 text-[10px] font-medium'>
                                {item.route}
                              </span>
                            )}
                          </div>
                          <div className='text-foreground truncate font-mono text-xs'>
                            {item.baseUrl}
                          </div>
                          {item.description && (
                            <p className='text-muted-foreground text-[11px] leading-snug'>
                              {item.description}
                            </p>
                          )}
                        </div>
                        <button
                          type='button'
                          onClick={() => void handleCopyBaseUrl(item.baseUrl)}
                          className='text-primary mt-0.5 inline-flex shrink-0 items-center gap-1 text-[11px] font-medium hover:underline'
                        >
                          <Copy className='size-3' />
                          <span>{t('Copy')}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </PopoverContent>
              </Popover>
            ) : (
              <span
                className='text-foreground max-w-[14rem] truncate font-mono text-[11.5px]'
                title={baseUrl}
              >
                {baseUrl}
              </span>
            )}
            <button
              type='button'
              onClick={() => void handleCopyBaseUrl(baseUrl)}
              className='text-primary inline-flex shrink-0 items-center gap-1 text-[11px] font-medium hover:underline'
            >
              <Copy className='size-3' />
              <span>{t('Copy')}</span>
            </button>
          </div>
        </div>
      </div>

      <DataTablePage
        className='min-h-0 flex-1'
        table={table}
        columns={columns}
        isLoading={isLoading}
        isFetching={isFetching}
        emptyTitle={t('No API Keys Found')}
        emptyDescription={t(
          'No API keys available. Create your first API key to get started.'
        )}
        skeletonKeyPrefix='api-keys-skeleton'
        applyHeaderSize
        toolbarProps={{
          className:
            'bg-card rounded-[18px] px-4 py-2.5 shadow-[0_2px_14px_rgba(0,0,0,0.035)] dark:ring-1 dark:ring-white/[0.08]',
          searchPlaceholder: t('Filter by name...'),
          additionalSearch: (
            <Input
              placeholder={t('Filter by API key...')}
              aria-label={t('Filter by API key...')}
              value={tokenFilterInput}
              onChange={(e) => setTokenFilterInput(e.target.value)}
              className='bg-background/85 w-full rounded-full px-3.5 sm:w-50 lg:w-60 dark:bg-white/[0.05]'
            />
          ),
          filters: [
            {
              columnId: 'status',
              title: t('Status'),
              options: API_KEY_STATUS_OPTIONS,
              singleSelect: true,
            },
          ],
        }}
        mobile={
          <ApiKeysMobileList
            table={table}
            isLoading={isLoading}
            usageDays={usageDays}
            usageByTokenId={usageByTokenId}
            isUsageLoading={
              visibleTokenIds.length > 0 &&
              usageSummaryQuery.isLoading &&
              !usageSummaryQuery.data
            }
            isUsageError={usageSummaryQuery.isError && !usageSummaryQuery.data}
            onOpenUsage={handleOpenUsage}
          />
        }
        getRowClassName={(row) =>
          isDisabledApiKeyRow(row.original) ? DISABLED_ROW_DESKTOP : undefined
        }
        bulkActions={<DataTableBulkActions table={table} />}
      />
    </div>
  )
}
