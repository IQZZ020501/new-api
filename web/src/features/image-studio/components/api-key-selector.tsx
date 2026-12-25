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
import {
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { ApiKey } from '@/features/keys/types'
import { cn } from '@/lib/utils'

export interface ApiKeySelectorProps {
  apiKey: string
  onApiKeyChange: (value: string) => void
  onVerifyKey: () => void
  isVerifying: boolean
  verifiedModelCount: number | null
  verifyError: string | null
  isSignedIn: boolean
  userKeys: ApiKey[]
  isLoadingUserKeys: boolean
  selectedTokenId: string
  resolvingTokenId: number | null
  onSelectUserToken: (tokenId: string) => void
  disabled?: boolean
}

function maskKeyPreview(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed.length <= 12) return trimmed
  return `${trimmed.slice(0, 6)}…${trimmed.slice(-4)}`
}

export function ApiKeySelector(props: ApiKeySelectorProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [showKey, setShowKey] = useState(false)

  const nowMs = Date.now()
  const enabledKeys = props.userKeys.filter(
    (item) =>
      item.status === 1 &&
      (item.expired_time === -1 || item.expired_time * 1000 > nowMs)
  )
  const hasApiKey = props.apiKey.trim().length > 0
  const selectedToken = enabledKeys.find(
    (item) => String(item.id) === props.selectedTokenId
  )
  const isVerified = !props.verifyError && props.verifiedModelCount !== null

  let triggerLabel = t('Connect API Key')
  if (selectedToken) {
    triggerLabel = selectedToken.name || t('Unnamed Key')
  } else if (hasApiKey) {
    triggerLabel = maskKeyPreview(props.apiKey)
  }

  let statusDotClass = 'bg-amber-500'
  let triggerToneClass =
    'bg-muted/70 text-foreground hover:bg-muted ring-1 ring-black/[0.06] dark:ring-white/[0.08]'
  if (props.verifyError) {
    statusDotClass = 'bg-destructive'
    triggerToneClass =
      'bg-destructive/10 text-destructive ring-1 ring-destructive/25 hover:bg-destructive/15'
  } else if (isVerified) {
    statusDotClass = 'bg-emerald-500'
    triggerToneClass =
      'bg-emerald-500/[0.08] text-foreground ring-1 ring-emerald-500/25 hover:bg-emerald-500/[0.14]'
  } else if (hasApiKey) {
    statusDotClass = 'bg-primary'
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type='button'
            disabled={props.disabled}
            aria-label={t('API Key')}
            className={cn(
              'inline-flex h-8 max-w-[260px] items-center gap-2 rounded-full px-3 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
              triggerToneClass
            )}
          />
        }
      >
        <span
          aria-hidden='true'
          className={cn('size-2 shrink-0 rounded-full', statusDotClass)}
        />
        <span className='truncate'>{triggerLabel}</span>
        {isVerified && props.verifiedModelCount !== null && (
          <span className='text-muted-foreground hidden shrink-0 text-[11px] tabular-nums sm:inline'>
            · {props.verifiedModelCount}
          </span>
        )}
        <ChevronDown
          aria-hidden='true'
          className='text-muted-foreground size-3.5 shrink-0'
        />
      </PopoverTrigger>

      <PopoverContent
        align='end'
        sideOffset={8}
        className='w-[340px] max-w-[calc(100vw-2rem)] space-y-3 rounded-2xl p-4 shadow-xl'
      >
        <div className='flex items-center justify-between gap-2'>
          <span className='text-foreground flex items-center gap-1.5 text-xs font-semibold'>
            <KeyRound className='text-primary size-3.5' aria-hidden='true' />
            {t('API Key')}
          </span>
          {props.isSignedIn ? (
            <Link
              to='/keys'
              onClick={() => setOpen(false)}
              className='text-primary hover:text-primary/80 text-xs font-medium transition-colors'
            >
              {t('Manage API Keys')}
            </Link>
          ) : (
            <Link
              to='/sign-in'
              search={{ redirect: '/image-studio' }}
              onClick={() => setOpen(false)}
              className='text-primary hover:text-primary/80 text-xs font-medium transition-colors'
            >
              {t('Sign in to pick saved key')}
            </Link>
          )}
        </div>

        {props.isSignedIn && enabledKeys.length > 0 && (
          <div className='space-y-1.5'>
            <Select
              value={props.selectedTokenId}
              onValueChange={(value) => {
                if (value) props.onSelectUserToken(value)
              }}
              disabled={props.disabled || props.resolvingTokenId !== null}
            >
              <SelectTrigger
                aria-label={t('Select from my API keys')}
                className='h-9 w-full rounded-xl text-xs'
              >
                <SelectValue placeholder={t('Select from my API keys')}>
                  {selectedToken ? (
                    <span className='flex min-w-0 items-center gap-2'>
                      <span className='truncate font-medium'>
                        {selectedToken.name || t('Unnamed Key')}
                      </span>
                      {selectedToken.group && (
                        <span className='bg-muted text-muted-foreground shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium'>
                          {selectedToken.group}
                        </span>
                      )}
                    </span>
                  ) : undefined}
                </SelectValue>
              </SelectTrigger>
              <SelectContent align='start'>
                {enabledKeys.map((token) => (
                  <SelectItem key={token.id} value={String(token.id)}>
                    <span className='flex min-w-0 items-center gap-2'>
                      <span className='truncate font-medium'>
                        {token.name || t('Unnamed Key')}
                      </span>
                      {token.group && (
                        <span className='bg-muted text-muted-foreground shrink-0 rounded-full px-1.5 py-0.5 text-[10px]'>
                          {token.group}
                        </span>
                      )}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {props.resolvingTokenId !== null && (
              <p className='text-muted-foreground flex items-center gap-1.5 text-[11px]'>
                <Loader2 className='size-3 animate-spin' aria-hidden='true' />
                {t('Loading selected API key...')}
              </p>
            )}
          </div>
        )}

        {props.isSignedIn &&
          !props.isLoadingUserKeys &&
          enabledKeys.length === 0 && (
            <p className='text-muted-foreground text-xs'>
              {t(
                'No enabled API keys found in your account. Paste a key below or create one first.'
              )}
            </p>
          )}

        <div className='flex items-center gap-1.5'>
          <div className='relative flex-1'>
            <Input
              id='image-studio-api-key'
              type={showKey ? 'text' : 'password'}
              value={props.apiKey}
              onChange={(event) => props.onApiKeyChange(event.target.value)}
              placeholder={t('Paste your sk-... API key')}
              autoComplete='off'
              spellCheck={false}
              disabled={props.disabled}
              aria-invalid={Boolean(props.verifyError)}
              className='h-9 rounded-xl pr-16 font-mono text-xs'
            />
            <div className='absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5'>
              {hasApiKey && (
                <Button
                  type='button'
                  variant='ghost'
                  size='icon-xs'
                  onClick={() => props.onApiKeyChange('')}
                  disabled={props.disabled}
                  aria-label={t('Clear API key')}
                  className='text-muted-foreground hover:text-foreground'
                >
                  <X className='size-3.5' aria-hidden='true' />
                </Button>
              )}
              <Button
                type='button'
                variant='ghost'
                size='icon-xs'
                onClick={() => setShowKey((prev) => !prev)}
                disabled={props.disabled}
                aria-label={showKey ? t('Hide API key') : t('Show API key')}
                className='text-muted-foreground hover:text-foreground'
              >
                {showKey ? (
                  <EyeOff className='size-3.5' aria-hidden='true' />
                ) : (
                  <Eye className='size-3.5' aria-hidden='true' />
                )}
              </Button>
            </div>
          </div>
          <Button
            type='button'
            variant='outline'
            size='icon'
            onClick={props.onVerifyKey}
            disabled={!hasApiKey || props.isVerifying || props.disabled}
            aria-label={t('Load models for this API key')}
            title={t('Load models for this API key')}
            className='size-9 shrink-0 rounded-xl'
          >
            <RefreshCw
              className={cn(
                'size-3.5',
                props.isVerifying && 'motion-safe:animate-spin'
              )}
              aria-hidden='true'
            />
          </Button>
        </div>

        {props.verifyError && (
          <p role='alert' className='text-destructive text-xs leading-relaxed'>
            {props.verifyError}
          </p>
        )}

        {isVerified && props.verifiedModelCount !== null && (
          <p className='flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400'>
            <CheckCircle2 className='size-3.5 shrink-0' aria-hidden='true' />
            <span>
              {props.verifiedModelCount > 0
                ? t('Key verified · {{count}} image models ready', {
                    count: props.verifiedModelCount,
                  })
                : t(
                    'Key verified · no tagged image models found, enable "Show all models" or enter a model name'
                  )}
            </span>
          </p>
        )}

        <p className='text-muted-foreground text-[11px] leading-relaxed'>
          {t(
            'Your API key stays in this tab memory only and is never stored in browser storage.'
          )}
        </p>
      </PopoverContent>
    </Popover>
  )
}
