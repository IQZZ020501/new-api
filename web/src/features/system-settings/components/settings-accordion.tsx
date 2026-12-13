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
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/components/ui/accordion'
import { cn } from '@/lib/utils'

type SettingsAccordionProps = {
  value: string
  title: string
  children: React.ReactNode
  className?: string
}

export function SettingsAccordion({
  value,
  title,
  children,
  className,
}: SettingsAccordionProps) {
  return (
    <AccordionItem
      value={value}
      className={cn(
        'bg-card rounded-[22px] border-0 px-5 shadow-[0_2px_18px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] dark:ring-white/[0.08]',
        className
      )}
    >
      <AccordionTrigger className='py-4 hover:no-underline'>
        <div className='flex flex-col gap-1 text-left'>
          <div className='text-[16px] font-semibold tracking-[-0.015em]'>
            {title}
          </div>
        </div>
      </AccordionTrigger>
      <AccordionContent className='pt-2 pb-5'>{children}</AccordionContent>
    </AccordionItem>
  )
}
