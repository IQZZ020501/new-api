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
import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

interface CTAProps {
  className?: string
  isAuthenticated?: boolean
}

export function CTA(props: CTAProps) {
  const { t } = useTranslation()

  if (props.isAuthenticated) {
    return null
  }

  return (
    <section className='bg-background relative z-10 px-4 py-16 sm:px-6 md:py-24'>
      <div className='bg-card mx-auto flex max-w-5xl flex-col items-center rounded-[32px] px-6 py-14 text-center shadow-[0_2px_24px_rgba(0,0,0,0.04)] sm:px-12 md:py-16 dark:ring-1 dark:ring-white/[0.08]'>
        <h2 className='text-foreground max-w-2xl text-3xl leading-[1.08] font-semibold tracking-[-0.035em] md:text-[42px]'>
          {t('Ready to simplify')} {t('your AI integration?')}
        </h2>
        <p className='text-muted-foreground mt-4 max-w-xl text-[15px] leading-relaxed sm:text-[17px]'>
          {t(
            'Deploy your own gateway and start routing requests through your configured upstream services.'
          )}
        </p>
        <div className='mt-8 flex flex-wrap items-center justify-center gap-6'>
          <Button
            className='h-11 rounded-full px-7 text-[15px] font-normal shadow-none'
            render={<Link to='/sign-up' />}
          >
            {t('Get Started')}
          </Button>
          <Link
            to='/pricing'
            className='text-primary inline-flex items-center gap-0.5 text-[15px] font-normal hover:underline'
          >
            <span>{t('View Pricing')}</span>
            <ChevronRight className='size-4' aria-hidden='true' />
          </Link>
        </div>
      </div>
    </section>
  )
}
