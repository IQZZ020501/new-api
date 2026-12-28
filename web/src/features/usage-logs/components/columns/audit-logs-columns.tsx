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
import type { ColumnDef } from '@tanstack/react-table'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { StatusBadge, type StatusBadgeProps } from '@/components/status-badge'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { getUserAvatarFallback, getUserAvatarStyle } from '@/lib/avatar'
import { formatTimestampToDate } from '@/lib/format'
import { cn } from '@/lib/utils'

import { LOG_TYPE_ALL_VALUE } from '../../constants'
import type { UsageLog } from '../../data/schema'
import { parseLogOther, renderAuditContent } from '../../lib/format'
import { getLogTypeConfig } from '../../lib/utils'
import { DetailsDialog } from '../dialogs/details-dialog'
import { useUsageLogsContext } from '../usage-logs-provider'

export function useAuditLogsColumns(isAdmin: boolean): ColumnDef<UsageLog>[] {
  const { t } = useTranslation()
  const { setSelectedUserId, setUserInfoDialogOpen, sensitiveVisible } =
    useUsageLogsContext()

  const columns: ColumnDef<UsageLog>[] = [
    {
      accessorKey: 'created_at',
      header: t('Time'),
      enableHiding: false,
      filterFn: (row, _id, filterValue) => {
        if (!filterValue) return true
        const values = Array.isArray(filterValue) ? filterValue : [filterValue]
        if (values.length === 0 || values.includes(LOG_TYPE_ALL_VALUE)) {
          return true
        }
        return values.includes(String(row.original.type))
      },
      cell: ({ row }) => {
        const timestamp = row.getValue('created_at') as number
        return (
          <span className='text-muted-foreground font-mono text-xs whitespace-nowrap tabular-nums'>
            {formatTimestampToDate(timestamp)}
          </span>
        )
      },
      size: 165,
    },
    {
      accessorKey: 'type',
      header: t('Type'),
      cell: ({ row }) => {
        const typeConfig = getLogTypeConfig(row.original.type)
        return (
          <StatusBadge
            variant={typeConfig.color as StatusBadgeProps['variant']}
            className='text-xs'
          >
            {t(typeConfig.label)}
          </StatusBadge>
        )
      },
      size: 96,
    },
  ]

  if (isAdmin) {
    columns.push({
      accessorKey: 'username',
      header: t('User'),
      cell: ({ row }) => {
        const username = row.original.username
        const userId = row.original.user_id
        if (!username) {
          return <span className='text-muted-foreground/40'>—</span>
        }
        const displayUsername = sensitiveVisible ? username : '••••'
        return (
          <button
            type='button'
            onClick={() => {
              if (!userId) return
              setSelectedUserId(userId)
              setUserInfoDialogOpen(true)
            }}
            className='group inline-flex max-w-[140px] items-center gap-1.5 text-left'
          >
            <Avatar className='size-5 shrink-0'>
              <AvatarFallback
                className='text-[10px] font-medium'
                style={getUserAvatarStyle(username)}
              >
                {getUserAvatarFallback(username)}
              </AvatarFallback>
            </Avatar>
            <span className='text-foreground truncate text-xs font-medium group-hover:underline'>
              {displayUsername}
            </span>
          </button>
        )
      },
      size: 135,
    })
  }

  columns.push(
    {
      accessorKey: 'ip',
      header: t('IP'),
      cell: ({ row }) => {
        const log = row.original
        const other = parseLogOther(log.other)
        const ip = log.ip || other?.admin_info?.caller_ip || ''
        const operator = isAdmin ? other?.admin_info?.admin_username : undefined

        if (!ip && !operator) {
          return <span className='text-muted-foreground/40'>—</span>
        }

        let displayIp = '—'
        if (ip) {
          displayIp = sensitiveVisible ? ip : '••••'
        }

        return (
          <div className='flex flex-col gap-0.5'>
            <span className='text-foreground font-mono text-xs tabular-nums'>
              {displayIp}
            </span>
            {operator && operator !== log.username && (
              <span className='text-muted-foreground text-[11px]'>
                {t('Operator')}: {sensitiveVisible ? operator : '••••'}
              </span>
            )}
          </div>
        )
      },
      size: 145,
    },
    {
      accessorKey: 'content',
      header: t('Details'),
      cell: function AuditDetailsCell({ row }) {
        const [dialogOpen, setDialogOpen] = useState(false)
        const log = row.original
        const other = parseLogOther(log.other)
        const localized = renderAuditContent(other, t)
        const summaryText = localized || log.content
        const auditInfo = isAdmin ? other?.audit_info : undefined

        return (
          <>
            <button
              type='button'
              className='group flex max-w-[520px] flex-col items-start gap-0.5 text-left text-xs'
              onClick={() => setDialogOpen(true)}
              title={t('Click to view full details')}
            >
              <span className='text-foreground line-clamp-2 leading-snug group-hover:underline'>
                {summaryText || '—'}
              </span>
              {auditInfo?.method && auditInfo?.route && (
                <span className='text-muted-foreground inline-flex items-center gap-1.5 font-mono text-[11px]'>
                  <span
                    className={cn(
                      'font-semibold',
                      auditInfo.success === false
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-muted-foreground'
                    )}
                  >
                    {auditInfo.method}
                  </span>
                  <span className='truncate'>{auditInfo.route}</span>
                  {auditInfo.status != null && (
                    <span className='opacity-75'>({auditInfo.status})</span>
                  )}
                </span>
              )}
            </button>
            <DetailsDialog
              log={log}
              isAdmin={isAdmin}
              open={dialogOpen}
              onOpenChange={setDialogOpen}
            />
          </>
        )
      },
      size: 360,
    }
  )

  return columns
}
