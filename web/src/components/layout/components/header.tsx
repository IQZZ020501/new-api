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
import { SidebarTrigger } from '@/components/ui/sidebar'
import { cn } from '@/lib/utils'

type HeaderProps = React.HTMLAttributes<HTMLElement> & {
  center?: React.ReactNode
  right?: React.ReactNode
}

export function Header({
  className,
  children,
  center,
  right,
  ...props
}: HeaderProps) {
  const hasStructuredSlots = center !== undefined || right !== undefined

  return (
    <header
      className={cn(
        'border-border/70 bg-background/75 sticky top-0 z-40 h-[var(--app-header-height,3.25rem)] w-full shrink-0 border-b backdrop-blur-2xl saturate-150',
        className
      )}
      {...props}
    >
      {hasStructuredSlots ? (
        <div className='flex h-full items-center gap-3 px-4 sm:px-6 xl:grid xl:grid-cols-[1fr_auto_1fr]'>
          <div className='flex min-w-0 items-center gap-2.5'>
            <SidebarTrigger
              variant='ghost'
              className='text-muted-foreground hover:text-foreground size-8 shrink-0 rounded-full'
            />
            {children}
          </div>
          {center ? (
            <div className='hidden min-w-0 flex-1 items-center justify-center lg:flex xl:flex-none'>
              {center}
            </div>
          ) : (
            <div className='hidden xl:block' aria-hidden='true' />
          )}
          {right && (
            <div className='ms-auto flex shrink-0 items-center gap-2 xl:ms-0 xl:justify-self-end'>
              {right}
            </div>
          )}
        </div>
      ) : (
        <div className='flex h-full items-center gap-3 px-4 sm:px-6'>
          <SidebarTrigger
            variant='ghost'
            className='text-muted-foreground hover:text-foreground size-8 shrink-0 rounded-full'
          />
          {children}
        </div>
      )}
    </header>
  )
}
