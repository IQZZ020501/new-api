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
import { ExternalLink, Loader2, RefreshCw, Store } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'

function parseSafeEmbedUrl(
  rawUrl?: string
): { href: string; host: string } | null {
  const trimmed = rawUrl?.trim()
  if (!trimmed) return null

  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null
    }
    if (
      typeof window !== 'undefined' &&
      window.location?.origin &&
      window.location.origin !== 'null' &&
      parsed.origin === window.location.origin
    ) {
      return null
    }
    return {
      href: parsed.toString(),
      host: parsed.host,
    }
  } catch {
    return null
  }
}

interface EmbeddedTopupStoreCardProps {
  topupLink?: string
  enabled?: boolean
}

export function EmbeddedTopupStoreCard({
  topupLink,
  enabled = true,
}: EmbeddedTopupStoreCardProps) {
  const { t } = useTranslation()
  const [frameKey, setFrameKey] = useState(0)
  const [loaded, setLoaded] = useState(false)

  const parsedUrl = useMemo(() => parseSafeEmbedUrl(topupLink), [topupLink])

  if (!enabled || !parsedUrl) {
    return null
  }

  const handleReload = () => {
    setLoaded(false)
    setFrameKey((prev) => prev + 1)
  }

  return (
    <section
      id='wallet-topup-store'
      className='bg-card overflow-hidden rounded-[24px] shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] dark:ring-white/[0.08]'
    >
      <div className='border-border/50 flex flex-wrap items-center justify-between gap-3 border-b px-6 py-4 sm:px-7'>
        <div className='flex min-w-0 items-center gap-2.5'>
          <Store className='text-primary size-4.5 shrink-0' />
          <h2 className='text-foreground truncate text-[16px] font-semibold tracking-[-0.02em]'>
            {t('Get one here')}
          </h2>
          <span className='bg-muted text-muted-foreground hidden rounded-full px-2.5 py-0.5 font-mono text-[11px] sm:inline-block'>
            {parsedUrl.host}
          </span>
        </div>

        <div className='flex items-center gap-2'>
          <Button
            type='button'
            variant='ghost'
            size='sm'
            onClick={handleReload}
            className='bg-background/90 text-foreground hover:bg-muted h-8 gap-1.5 rounded-full px-3 text-xs font-medium dark:bg-white/[0.06]'
          >
            <RefreshCw className='size-3.5' />
            <span>{t('Refresh')}</span>
          </Button>
          <a
            href={parsedUrl.href}
            target='_blank'
            rel='noopener noreferrer'
            className='bg-background/90 text-foreground hover:bg-muted inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors dark:bg-white/[0.06]'
          >
            <span>{t('Open in new tab')}</span>
            <ExternalLink className='size-3.5' />
          </a>
        </div>
      </div>

      <div className='relative h-[720px] w-full bg-white sm:h-[780px]'>
        {!loaded && (
          <div className='pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-white/80'>
            <Loader2 className='text-primary size-6 animate-spin' />
          </div>
        )}
        <iframe
          key={`${parsedUrl.href}-${frameKey}`}
          src={parsedUrl.href}
          title={t('Get one here')}
          // Cross-origin store SPAs (e.g. wzyp.cn) require their own origin for storage and checkout APIs; same-origin URLs are rejected in parseSafeEmbedUrl.
          // oxlint-disable-next-line react/iframe-missing-sandbox
          sandbox='allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals'
          referrerPolicy='no-referrer'
          onLoad={() => setLoaded(true)}
          className='h-full w-full border-0'
        />
      </div>
    </section>
  )
}
