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
import { Settings, Zap, BarChart3 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export function HowItWorks() {
  const { t } = useTranslation()

  const steps = [
    {
      num: '1',
      title: t('Configure'),
      desc: t(
        'Add your API keys, set up channels and configure access permissions'
      ),
      icon: <Settings className='size-6' strokeWidth={1.5} />,
    },
    {
      num: '2',
      title: t('Connect'),
      desc: t(
        'Connect through OpenAI, Claude, Gemini, and other compatible API routes'
      ),
      icon: <Zap className='size-6' strokeWidth={1.5} />,
    },
    {
      num: '3',
      title: t('Monitor'),
      desc: t('Track usage, costs and performance with real-time analytics'),
      icon: <BarChart3 className='size-6' strokeWidth={1.5} />,
    },
  ]

  return (
    <section className='relative z-10 bg-white px-4 py-16 sm:px-6 md:py-24 dark:bg-black'>
      <div className='mx-auto max-w-5xl'>
        <div className='mb-10 max-w-xl'>
          <h2 className='text-foreground text-3xl font-semibold tracking-[-0.03em] md:text-[40px]'>
            {t('Three steps to get started')}
          </h2>
        </div>

        <div className='grid gap-5 md:grid-cols-3'>
          {steps.map((step) => (
            <div
              key={step.num}
              className='bg-background flex flex-col rounded-[28px] p-7 sm:p-8 dark:bg-[#161617] dark:ring-1 dark:ring-white/[0.08]'
            >
              <div className='mb-5 flex items-center justify-between'>
                <div className='text-primary'>{step.icon}</div>
                <span className='text-muted-foreground text-xs font-medium tabular-nums'>
                  0{step.num}
                </span>
              </div>
              <h3 className='mb-2 text-lg font-semibold tracking-[-0.015em]'>
                {step.title}
              </h3>
              <p className='text-muted-foreground text-sm leading-relaxed sm:text-[15px]'>
                {step.desc}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
