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
import { CherryStudio } from '@lobehub/icons'
import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { useStatus } from '@/hooks/use-status'

import { HeroTerminalDemo } from '../hero-terminal-demo'

interface HeroProps {
  className?: string
  isAuthenticated?: boolean
}

// Stylized three-dots indicator representing "More"
const MoreIcon = () => (
  <svg
    className='text-muted-foreground/60 group-hover:text-foreground size-6 shrink-0 transition-colors'
    viewBox='0 0 24 24'
    fill='none'
    xmlns='http://www.w3.org/2000/svg'
  >
    <circle cx='6' cy='12' r='2' fill='currentColor' />
    <circle cx='12' cy='12' r='2' fill='currentColor' />
    <circle cx='18' cy='12' r='2' fill='currentColor' />
  </svg>
)

export function Hero(props: HeroProps) {
  const { t } = useTranslation()
  const { status } = useStatus()
  const docsUrl =
    (status?.docs_link as string | undefined) || 'https://docs.newapi.pro'

  const renderDocsLink = () => {
    const isExternal = docsUrl.startsWith('http')
    const linkClass =
      'text-primary inline-flex items-center gap-0.5 text-[15px] font-normal hover:underline'
    if (isExternal) {
      return (
        <a
          href={docsUrl}
          target='_blank'
          rel='noopener noreferrer'
          className={linkClass}
        >
          <span>{t('Docs')}</span>
          <ChevronRight className='size-4' aria-hidden='true' />
        </a>
      )
    }
    return (
      <Link to={docsUrl} className={linkClass}>
        <span>{t('Docs')}</span>
        <ChevronRight className='size-4' aria-hidden='true' />
      </Link>
    )
  }

  return (
    <section className='relative z-10 overflow-hidden bg-white px-4 pt-12 pb-16 sm:px-6 md:pt-16 md:pb-24 dark:bg-black'>
      <div className='mx-auto max-w-5xl'>
        {/* Iconic Apple.com Keynote Centered Headline */}
        <div className='mx-auto flex max-w-3xl flex-col items-center text-center'>
          <p className='text-primary mb-3 text-[13px] font-semibold tracking-tight sm:text-sm'>
            {t('AI Application Infrastructure Foundation')}
          </p>

          <h1 className='text-foreground text-[clamp(2.4rem,5.2vw,4.1rem)] leading-[1.06] font-semibold tracking-[-0.035em]'>
            {t('Unified API Gateway for')}
            <br />
            {t('Vast Range of AI Models')}
          </h1>

          <p className='text-muted-foreground mt-4 max-w-xl text-[16px] leading-[1.48] sm:text-[19px]'>
            {t(
              'Access a vast selection of models via a standard, unified API protocol. Power AI applications, manage digital assets, and connect the Future.'
            )}
          </p>

          {/* Apple.com Signature Pill CTA + Blue Chevron Links */}
          <div className='mt-7 flex flex-wrap items-center justify-center gap-x-6 gap-y-3'>
            {props.isAuthenticated ? (
              <Button
                className='h-10.5 rounded-full px-6 text-[15px] font-normal shadow-none'
                render={<Link to='/dashboard' />}
              >
                {t('Go to Dashboard')}
              </Button>
            ) : (
              <Button
                className='h-10.5 rounded-full px-6 text-[15px] font-normal shadow-none'
                render={<Link to='/sign-up' />}
              >
                {t('Get Started')}
              </Button>
            )}
            <Link
              to='/pricing'
              className='text-primary inline-flex items-center gap-0.5 text-[15px] font-normal hover:underline'
            >
              <span>{t('View Pricing')}</span>
              <ChevronRight className='size-4' aria-hidden='true' />
            </Link>
            {renderDocsLink()}
          </div>
        </div>

        {/* Floating Apple Product Window Showcase */}
        <div className='mx-auto mt-10 max-w-3xl sm:mt-12'>
          <HeroTerminalDemo className='max-w-none' />
        </div>

        {/* Clean Apple Pill Ecosystem Strip */}
        <div className='mx-auto mt-10 flex max-w-2xl flex-col items-center gap-3 text-center'>
          <span className='text-muted-foreground text-xs font-medium'>
            {t('Supported Applications')}
          </span>
          <div className='flex flex-wrap items-center justify-center gap-2.5'>
            <a
              href='https://cherry-ai.com'
              target='_blank'
              rel='noopener noreferrer'
              className='bg-background text-foreground hover:bg-muted inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium transition-colors dark:bg-[#161617] dark:hover:bg-[#1d1d1f]'
            >
              <CherryStudio.Color size={16} className='shrink-0' />
              <span>Cherry Studio</span>
            </a>

            <a
              href='https://ccswitch.io'
              target='_blank'
              rel='noopener noreferrer'
              className='bg-background text-foreground hover:bg-muted inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium transition-colors dark:bg-[#161617] dark:hover:bg-[#1d1d1f]'
            >
              <img
                src='https://ccswitch.io/favicon.png'
                alt='CC Switch'
                className='size-4 shrink-0 rounded object-contain'
                onError={(e) => {
                  e.currentTarget.style.display = 'none'
                  const fallback = e.currentTarget.nextSibling as HTMLElement
                  if (fallback) fallback.style.display = 'flex'
                }}
              />
              <span
                style={{ display: 'none' }}
                className='bg-muted text-foreground size-4 shrink-0 items-center justify-center rounded text-[10px] font-semibold'
              >
                CC
              </span>
              <span>CC Switch</span>
            </a>

            <div className='bg-background text-muted-foreground inline-flex cursor-default items-center gap-1.5 rounded-full px-4 py-2 text-xs font-medium dark:bg-[#161617]'>
              <MoreIcon />
              <span>{t('More Apps')}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
