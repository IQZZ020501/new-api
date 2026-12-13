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
import { ListChecks, RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ErrorState } from '@/components/error-state'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { listSystemTasks } from '@/features/system-settings/api'
import type {
  SystemTask,
  SystemTaskStatus,
} from '@/features/system-settings/types'
import { toIntlLocale } from '@/i18n/languages'
import { formatTimestampRelative, formatTimestampToDate } from '@/lib/format'
import { cn } from '@/lib/utils'

const TASK_LIMIT = 20
const ACTIVE_POLL_INTERVAL_MS = 8000
const TASK_SKELETON_KEYS = [
  'system-task-skeleton-1',
  'system-task-skeleton-2',
  'system-task-skeleton-3',
  'system-task-skeleton-4',
]

const STATUS_VARIANT: Record<SystemTaskStatus, 'secondary' | 'destructive'> = {
  pending: 'secondary',
  running: 'secondary',
  succeeded: 'secondary',
  failed: 'destructive',
}

const STATUS_CLASS_NAME: Record<SystemTaskStatus, string> = {
  pending:
    'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  running:
    'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300 [&_span]:bg-sky-500',
  succeeded:
    'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  failed: '',
}

const STATUS_DOT_CLASS_NAME: Record<SystemTaskStatus, string> = {
  pending: 'bg-amber-500',
  running: 'bg-sky-500',
  succeeded: 'bg-emerald-500',
  failed: 'bg-destructive',
}

const PROGRESS_BAR_CLASS_NAME: Record<SystemTaskStatus, string> = {
  pending: '[&_[data-slot=progress-indicator]]:bg-amber-500',
  running: '[&_[data-slot=progress-indicator]]:bg-sky-500',
  succeeded: '[&_[data-slot=progress-indicator]]:bg-emerald-500',
  failed: '[&_[data-slot=progress-indicator]]:bg-destructive',
}

// Maps backend system task type constants to i18n source keys. Unknown/future
// types fall back to their raw identifier so the panel never shows blank.
const TYPE_LABEL: Record<string, string> = {
  log_cleanup: 'Log cleanup',
  channel_test: 'Batch channel test',
  model_update: 'Batch upstream model update',
  midjourney_poll: 'Drawing task polling',
  async_task_poll: 'Async task polling',
}

const TYPE_DISPLAY_ID: Record<string, string> = {
  midjourney_poll: 'drawing_task_poll',
}

function isActiveStatus(status: SystemTaskStatus) {
  return status === 'pending' || status === 'running'
}

function getProgress(task: SystemTask): number | null {
  const progress = (task.state as { progress?: unknown } | undefined)?.progress
  if (typeof progress !== 'number' || Number.isNaN(progress)) return null
  return Math.min(100, Math.max(0, progress))
}

type SystemTasksTableProps = {
  tasks: SystemTask[]
}

function SystemTasksTable(props: SystemTasksTableProps) {
  const { t, i18n } = useTranslation()

  return (
    <div className='bg-background/60 overflow-x-auto rounded-[18px] ring-1 ring-black/[0.05] dark:bg-white/[0.02] dark:ring-white/[0.07]'>
      <Table className='min-w-[880px]'>
        <TableHeader>
          <TableRow className='[background-color:var(--table-header)] hover:[background-color:var(--table-header)]'>
            <TableHead className='h-10 w-[230px] px-4 text-xs font-medium'>
              {t('Type')}
            </TableHead>
            <TableHead className='h-10 w-[110px] text-xs font-medium'>
              {t('Status')}
            </TableHead>
            <TableHead className='h-10 w-[160px] text-xs font-medium'>
              {t('Progress')}
            </TableHead>
            <TableHead className='h-10 min-w-[200px] text-xs font-medium'>
              {t('Executor')}
            </TableHead>
            <TableHead className='h-10 w-[140px] text-xs font-medium'>
              {t('Updated')}
            </TableHead>
            <TableHead className='h-10 w-[180px] pr-4 text-xs font-medium'>
              {t('Detail')}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {props.tasks.map((task) => {
            const progress = getProgress(task)
            return (
              <TableRow key={task.task_id} className='hover:bg-muted/30'>
                <TableCell className='px-4 py-3 align-middle'>
                  <div className='space-y-0.5'>
                    <div className='font-medium'>
                      {t(TYPE_LABEL[task.type] ?? task.type)}
                    </div>
                    <div className='text-muted-foreground font-mono text-[11px]'>
                      {TYPE_DISPLAY_ID[task.type] ?? task.type}
                    </div>
                  </div>
                </TableCell>
                <TableCell className='py-3 align-middle'>
                  <Badge
                    variant={STATUS_VARIANT[task.status]}
                    className={cn('gap-1.5', STATUS_CLASS_NAME[task.status])}
                  >
                    <span
                      className={cn(
                        'size-1.5 rounded-full',
                        STATUS_DOT_CLASS_NAME[task.status]
                      )}
                      aria-hidden='true'
                    />
                    {t(task.status)}
                  </Badge>
                </TableCell>
                <TableCell className='py-3 align-middle'>
                  <div className='flex items-center gap-2'>
                    <Progress
                      value={progress ?? 0}
                      className={cn(
                        'w-24',
                        PROGRESS_BAR_CLASS_NAME[task.status]
                      )}
                    />
                    <span className='text-muted-foreground w-10 text-right text-xs tabular-nums'>
                      {progress === null ? '-' : `${progress}%`}
                    </span>
                  </div>
                </TableCell>
                <TableCell className='text-muted-foreground max-w-[280px] truncate py-3 align-middle font-mono text-xs'>
                  {task.locked_by || '-'}
                </TableCell>
                <TableCell
                  className='text-muted-foreground py-3 align-middle text-xs whitespace-nowrap'
                  title={formatTimestampToDate(task.updated_at)}
                >
                  {formatTimestampRelative(
                    task.updated_at,
                    'seconds',
                    toIntlLocale(i18n.language)
                  )}
                </TableCell>
                <TableCell
                  className='text-destructive max-w-[220px] truncate py-3 pr-4 align-middle text-xs'
                  title={task.error || undefined}
                >
                  {task.error || '-'}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

export function SystemTasksPanel() {
  const { t } = useTranslation()
  const tasksQuery = useQuery({
    queryKey: ['system-info', 'system-tasks'],
    queryFn: async () => {
      const res = await listSystemTasks(TASK_LIMIT)
      if (!res.success || !Array.isArray(res.data)) {
        throw new Error(res.message || t('We could not load system tasks.'))
      }
      return res.data
    },
    staleTime: 30 * 1000,
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.some((task) => isActiveStatus(task.status))
        ? ACTIVE_POLL_INTERVAL_MS
        : false,
  })

  const tasks = tasksQuery.data ?? []
  const loading = tasksQuery.isLoading
  const refreshing = tasksQuery.isFetching && !tasksQuery.isLoading
  const hasActiveTasks = tasks.some((task) => isActiveStatus(task.status))
  const activeTasks = tasks.filter((task) => isActiveStatus(task.status))
  const historyTasks = tasks.filter((task) => !isActiveStatus(task.status))

  let tasksContent: ReactNode
  if (loading) {
    tasksContent = (
      <div className='space-y-2 p-5 sm:p-6'>
        {TASK_SKELETON_KEYS.map((key) => (
          <Skeleton key={key} className='h-9 w-full rounded-xl' />
        ))}
      </div>
    )
  } else if (tasksQuery.isError) {
    tasksContent = (
      <ErrorState
        title={t('We could not load system tasks.')}
        description={
          tasksQuery.error instanceof Error
            ? tasksQuery.error.message
            : undefined
        }
        onRetry={() => {
          void tasksQuery.refetch()
        }}
        className='min-h-[260px]'
      />
    )
  } else if (tasks.length === 0) {
    tasksContent = (
      <div className='px-5 py-12 text-center sm:px-6'>
        <div className='bg-foreground/[0.05] mx-auto mb-3 flex size-11 items-center justify-center rounded-full dark:bg-white/[0.06]'>
          <ListChecks
            className='text-muted-foreground size-5'
            aria-hidden='true'
          />
        </div>
        <p className='text-muted-foreground text-sm'>
          {t('No system tasks yet.')}
        </p>
      </div>
    )
  } else {
    tasksContent = (
      <div className='space-y-5 p-5 sm:p-6'>
        <div>
          <div className='mb-3 flex items-center justify-between gap-3'>
            <div>
              <h4 className='text-sm font-semibold'>{t('Active Tasks')}</h4>
              <p className='text-muted-foreground mt-0.5 text-xs'>
                {t('Tasks currently pending or running.')}
              </p>
            </div>
            <Badge
              variant='secondary'
              className='rounded-full px-2.5 tabular-nums'
            >
              {activeTasks.length}
            </Badge>
          </div>
          {activeTasks.length > 0 ? (
            <SystemTasksTable tasks={activeTasks} />
          ) : (
            <div className='bg-background/70 text-muted-foreground rounded-[16px] px-4 py-7 text-center text-sm ring-1 ring-black/[0.04] dark:bg-white/[0.03] dark:ring-white/[0.06]'>
              {t('No active system tasks.')}
            </div>
          )}
        </div>

        <div>
          <div className='mb-3 flex items-center justify-between gap-3'>
            <div>
              <h4 className='text-sm font-semibold'>{t('Task History')}</h4>
              <p className='text-muted-foreground mt-0.5 text-xs'>
                {t('Recently completed or failed system task runs.')}
              </p>
            </div>
            <Badge
              variant='secondary'
              className='rounded-full px-2.5 tabular-nums'
            >
              {historyTasks.length}
            </Badge>
          </div>
          {historyTasks.length > 0 ? (
            <SystemTasksTable tasks={historyTasks} />
          ) : (
            <div className='bg-background/70 text-muted-foreground rounded-[16px] px-4 py-7 text-center text-sm ring-1 ring-black/[0.04] dark:bg-white/[0.03] dark:ring-white/[0.06]'>
              {t('No historical system tasks.')}
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <section className='bg-card overflow-hidden rounded-[24px] shadow-[0_2px_20px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.045] dark:ring-white/[0.08]'>
      <div className='border-border/50 flex flex-col gap-3 border-b px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-5'>
        <div className='min-w-0 space-y-0.5'>
          <h3 className='text-[17px] font-semibold tracking-[-0.015em]'>
            {t('System Tasks')}
          </h3>
          <p className='text-muted-foreground text-xs sm:text-[13px]'>
            {t(
              'Recent maintenance tasks running across instances and their execution status.'
            )}
          </p>
        </div>
        <div className='flex shrink-0 flex-wrap items-center gap-3'>
          <span
            className='text-muted-foreground inline-flex items-center gap-1.5 text-xs'
            aria-live='polite'
          >
            <span
              className={cn(
                'size-1.5 rounded-full',
                hasActiveTasks ? 'bg-emerald-500' : 'bg-muted-foreground/40'
              )}
              aria-hidden='true'
            />
            {hasActiveTasks
              ? t('Auto-refreshing every {{seconds}}s', {
                  seconds: ACTIVE_POLL_INTERVAL_MS / 1000,
                })
              : t('Live refresh pauses when no task is running')}
          </span>
          <Button
            type='button'
            variant='outline'
            size='sm'
            onClick={() => void tasksQuery.refetch()}
            disabled={tasksQuery.isFetching}
            aria-label={t('Refresh')}
            className='h-8 rounded-full px-3.5'
          >
            <RefreshCw
              data-icon='inline-start'
              className={cn('size-3.5', refreshing && 'animate-spin')}
              aria-hidden='true'
            />
            {refreshing ? t('Refreshing...') : t('Refresh')}
          </Button>
        </div>
      </div>

      <div aria-busy={tasksQuery.isFetching}>{tasksContent}</div>
    </section>
  )
}
