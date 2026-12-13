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
import { memo } from 'react'

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card'
import { cn } from '@/lib/utils'

type SettingsCardProps = {
  title: string
  description?: string
  children: React.ReactNode
  className?: string
}

export const SettingsCard = memo(function SettingsCard({
  title,
  description,
  children,
  className,
}: SettingsCardProps) {
  return (
    <Card
      data-card-hover='false'
      className={cn(
        'gap-0 overflow-hidden rounded-[24px] py-0 shadow-[0_2px_20px_rgba(0,0,0,0.04)] ring-1 ring-black/[0.045] dark:ring-white/[0.08]',
        className
      )}
    >
      <CardHeader className='border-border/50 border-b px-5 py-4 !pb-4 sm:px-6 sm:py-5 sm:!pb-5'>
        <CardTitle className='text-[17px] font-semibold tracking-[-0.015em]'>
          {title}
        </CardTitle>
        {description && (
          <CardDescription className='text-xs sm:text-[13px]'>
            {description}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className='p-5 sm:p-6'>{children}</CardContent>
    </Card>
  )
})
