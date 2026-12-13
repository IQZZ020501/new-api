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
import { Skeleton } from '@/components/ui/skeleton'

import { VIEW_MODES, type ViewMode } from '../constants'

export interface LoadingSkeletonProps {
  viewMode?: ViewMode
}

const CARD_SKELETON_KEYS = [
  'card-1',
  'card-2',
  'card-3',
  'card-4',
  'card-5',
  'card-6',
  'card-7',
  'card-8',
  'card-9',
]

const PILL_SKELETON_WIDTHS = [96, 84, 92, 88, 78]

const TABLE_ROW_SKELETON_KEYS = [
  'row-1',
  'row-2',
  'row-3',
  'row-4',
  'row-5',
  'row-6',
  'row-7',
  'row-8',
]

export function LoadingSkeleton(props: LoadingSkeletonProps) {
  const viewMode = props.viewMode ?? VIEW_MODES.CARD

  return (
    <div className='space-y-6'>
      <div className='mx-auto flex max-w-xl flex-col items-center space-y-3 py-4'>
        <Skeleton className='h-10 w-44 rounded-full' />
        <Skeleton className='h-4 w-80 max-w-full rounded-full' />
        <Skeleton className='mt-2 h-11 w-full rounded-full' />
      </div>
      <FilterBarSkeleton />
      {viewMode === VIEW_MODES.TABLE ? (
        <TableContentSkeleton />
      ) : (
        <CardContentSkeleton />
      )}
    </div>
  )
}

function CardContentSkeleton() {
  return (
    <div className='grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3'>
      {CARD_SKELETON_KEYS.map((key) => (
        <div
          key={key}
          className='bg-card rounded-[24px] p-6 ring-1 ring-black/[0.045] dark:ring-white/[0.08]'
        >
          <div className='flex items-center justify-between gap-3'>
            <div className='flex items-center gap-2.5'>
              <Skeleton className='size-7 rounded-full' />
              <Skeleton className='h-3.5 w-16 rounded-full' />
            </div>
            <Skeleton className='h-7 w-16 rounded-full' />
          </div>
          <div className='mt-4 space-y-2'>
            <Skeleton className='h-5 w-44' />
            <Skeleton className='h-3.5 w-full' />
            <Skeleton className='h-3.5 w-3/4' />
          </div>
          <Skeleton className='mt-4 h-16 w-full rounded-[16px]' />
          <div className='mt-4 flex items-center gap-2 pt-3'>
            <Skeleton className='h-5 w-16 rounded-full' />
            <Skeleton className='h-5 w-20 rounded-full' />
          </div>
        </div>
      ))}
    </div>
  )
}

function FilterBarSkeleton() {
  return (
    <div className='bg-card flex flex-wrap items-center justify-between gap-3 rounded-[20px] px-4 py-3 ring-1 ring-black/[0.045] dark:ring-white/[0.08]'>
      <div className='flex flex-wrap items-center gap-2'>
        {PILL_SKELETON_WIDTHS.map((width) => (
          <Skeleton
            key={width}
            className='h-8 rounded-full'
            style={{ width: `${width}px` }}
          />
        ))}
      </div>
      <div className='flex items-center gap-2'>
        <Skeleton className='h-8 w-28 rounded-full' />
        <Skeleton className='h-8 w-20 rounded-full' />
        <Skeleton className='h-8 w-20 rounded-full' />
      </div>
    </div>
  )
}

function TableContentSkeleton() {
  const columns = [
    { id: 'model', width: 200 },
    { id: 'type', width: 100 },
    { id: 'price', width: 120 },
    { id: 'cached', width: 100 },
    { id: 'vendor', width: 90 },
    { id: 'groups', width: 110 },
  ]

  return (
    <div className='bg-card overflow-hidden rounded-[22px] ring-1 ring-black/[0.045] dark:ring-white/[0.08]'>
      <div className='bg-muted/30 border-b px-5 py-3.5'>
        <div className='flex items-center gap-5'>
          {columns.map((col) => (
            <Skeleton
              key={col.id}
              className='h-4 rounded-full'
              style={{ width: `${col.width}px` }}
            />
          ))}
        </div>
      </div>
      {TABLE_ROW_SKELETON_KEYS.map((rowKey) => (
        <div
          key={rowKey}
          className='flex items-center gap-5 border-b px-5 py-3.5 last:border-b-0'
        >
          {columns.map((col) => (
            <Skeleton
              key={`${rowKey}-${col.id}`}
              className='h-5'
              style={{ width: `${col.width}px` }}
            />
          ))}
        </div>
      ))}
    </div>
  )
}
