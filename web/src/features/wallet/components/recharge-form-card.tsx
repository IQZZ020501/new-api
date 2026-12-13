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
import { Gift, ExternalLink, Loader2, Receipt, WalletCards } from 'lucide-react'
import { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'

import {
  formatCurrency,
  getDiscountLabel,
  getPaymentIcon,
  getMinTopupAmount,
  calculatePresetPricing,
} from '../lib'
import type {
  PaymentMethod,
  PresetAmount,
  TopupInfo,
  CreemProduct,
  WaffoPayMethod,
} from '../types'
import { CreemProductsSection } from './creem-products-section'

interface RechargeFormCardProps {
  topupInfo: TopupInfo | null
  presetAmounts: PresetAmount[]
  selectedPreset: number | null
  onSelectPreset: (preset: PresetAmount) => void
  topupAmount: number
  onTopupAmountChange: (amount: number) => void
  paymentAmount: number
  calculating: boolean
  onPaymentMethodSelect: (method: PaymentMethod) => void
  paymentLoading: string | null
  redemptionCode: string
  onRedemptionCodeChange: (code: string) => void
  onRedeem: () => void
  redeeming: boolean
  topupLink?: string
  loading?: boolean
  priceRatio?: number
  usdExchangeRate?: number
  onOpenBilling?: () => void
  creemProducts?: CreemProduct[]
  enableCreemTopup?: boolean
  onCreemProductSelect?: (product: CreemProduct) => void
  enableWaffoTopup?: boolean
  waffoPayMethods?: WaffoPayMethod[]
  waffoMinTopup?: number
  onWaffoMethodSelect?: (method: WaffoPayMethod, index: number) => void
  enableWaffoPancakeTopup?: boolean
}

export function RechargeFormCard({
  topupInfo,
  presetAmounts,
  selectedPreset,
  onSelectPreset,
  topupAmount,
  onTopupAmountChange,
  paymentAmount,
  calculating,
  onPaymentMethodSelect,
  paymentLoading,
  redemptionCode,
  onRedemptionCodeChange,
  onRedeem,
  redeeming,
  topupLink,
  loading,
  priceRatio = 1,
  usdExchangeRate = 1,
  onOpenBilling,
  creemProducts,
  enableCreemTopup,
  onCreemProductSelect,
  enableWaffoTopup,
  waffoPayMethods,
  waffoMinTopup,
  onWaffoMethodSelect,
  enableWaffoPancakeTopup,
}: RechargeFormCardProps) {
  const { t } = useTranslation()
  const [localAmount, setLocalAmount] = useState(topupAmount.toString())

  useEffect(() => {
    // Empty string must survive, otherwise the field can never be cleared
    setLocalAmount((prev) =>
      prev === '' && topupAmount === 0 ? prev : topupAmount.toString()
    )
  }, [topupAmount])

  const handleAmountChange = (value: string) => {
    setLocalAmount(value)
    const numValue = Number.parseInt(value) || 0
    if (numValue >= 0) {
      onTopupAmountChange(numValue)
    }
  }

  const hasConfigurableTopup =
    topupInfo?.enable_online_topup ||
    topupInfo?.enable_stripe_topup ||
    enableWaffoTopup ||
    enableWaffoPancakeTopup
  const hasAnyTopup = hasConfigurableTopup || enableCreemTopup
  const hasStandardPaymentMethods =
    Array.isArray(topupInfo?.pay_methods) && topupInfo.pay_methods.length > 0
  const hasWaffoPaymentMethods =
    Array.isArray(waffoPayMethods) && waffoPayMethods.length > 0
  const minTopup = getMinTopupAmount(topupInfo)
  const redemptionEnabled = topupInfo?.enable_redemption !== false

  if (loading) {
    return (
      <div className='bg-card flex h-full flex-col justify-between gap-5 rounded-[24px] p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] sm:p-7 dark:ring-white/[0.08]'>
        <div className='space-y-4'>
          <div className='space-y-2'>
            <Skeleton className='h-5 w-28' />
            <Skeleton className='h-3.5 w-48' />
          </div>
          <div className='grid grid-cols-2 gap-3 sm:grid-cols-4'>
            {['p1', 'p2', 'p3', 'p4'].map((key) => (
              <Skeleton key={key} className='h-16 rounded-[14px]' />
            ))}
          </div>
          <Skeleton className='h-10 w-full rounded-xl' />
        </div>
        <div className='border-border/50 space-y-2.5 border-t pt-5'>
          <Skeleton className='h-3.5 w-24' />
          <div className='flex gap-2'>
            <Skeleton className='h-10 flex-1 rounded-full' />
            <Skeleton className='h-10 w-24 rounded-full' />
          </div>
        </div>
      </div>
    )
  }

  return (
    <section className='bg-card flex h-full flex-col justify-between gap-5 rounded-[24px] p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] sm:p-7 dark:ring-white/[0.08]'>
      <div className='space-y-5'>
        {/* Header */}
        <div className='flex flex-wrap items-start justify-between gap-3'>
          <div>
            <h2 className='text-foreground flex items-center gap-2 text-[17px] font-semibold tracking-[-0.02em]'>
              <WalletCards className='text-primary size-4.5 shrink-0' />
              <span>{t('Add Funds')}</span>
            </h2>
            <p className='text-muted-foreground mt-1 text-xs'>
              {t('Choose an amount and payment method')}
            </p>
          </div>
          {onOpenBilling && (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              onClick={onOpenBilling}
              className='bg-background/90 text-foreground hover:bg-muted h-8 gap-1.5 rounded-full px-3 text-xs font-medium dark:bg-white/[0.06]'
            >
              <Receipt className='size-3.5' />
              {t('Order History')}
            </Button>
          )}
        </div>

        {/* Online Topup Section */}
        {hasAnyTopup ? (
          <div className='space-y-5'>
            {hasConfigurableTopup && (
              <>
                {presetAmounts.length > 0 && (
                  <div className='space-y-2.5'>
                    <Label className='text-muted-foreground text-xs font-medium'>
                      {t('Amount')}
                    </Label>
                    <div className='grid grid-cols-2 gap-2.5 md:grid-cols-4'>
                      {presetAmounts.map((preset) => {
                        const discount =
                          preset.discount ||
                          topupInfo?.discount?.[preset.value] ||
                          1.0
                        const {
                          displayValue,
                          actualPrice,
                          savedAmount,
                          hasDiscount,
                        } = calculatePresetPricing(
                          preset.value,
                          priceRatio,
                          discount,
                          usdExchangeRate
                        )
                        const isSelected = selectedPreset === preset.value
                        return (
                          <button
                            key={preset.value}
                            type='button'
                            className={cn(
                              'flex min-h-16 flex-col items-start rounded-[16px] px-3.5 py-3 text-left transition-colors',
                              isSelected
                                ? 'bg-primary/10 ring-primary/50 ring-1.5 dark:bg-primary/15'
                                : 'bg-background/85 hover:bg-muted/80 dark:bg-white/[0.04] dark:hover:bg-white/[0.08]'
                            )}
                            onClick={() => onSelectPreset(preset)}
                          >
                            <div className='flex w-full items-center justify-between gap-1'>
                              <span className='text-foreground font-mono text-base font-semibold tabular-nums'>
                                {formatNumber(displayValue)}
                              </span>
                              {hasDiscount && (
                                <span className='text-xs font-medium text-emerald-600 dark:text-emerald-400'>
                                  {getDiscountLabel(discount)}
                                </span>
                              )}
                            </div>
                            <div className='text-muted-foreground mt-1.5 w-full text-[11px]'>
                              Pay {formatCurrency(actualPrice)}
                              {hasDiscount && savedAmount > 0 && (
                                <span className='text-emerald-600 dark:text-emerald-400'>
                                  {' '}
                                  · Save {formatCurrency(savedAmount)}
                                </span>
                              )}
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}

                <div className='space-y-2.5'>
                  <Label
                    htmlFor='topup-amount'
                    className='text-muted-foreground text-xs font-medium'
                  >
                    {t('Custom Amount')}
                  </Label>
                  <div className='grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2.5'>
                    <Input
                      id='topup-amount'
                      type='number'
                      value={localAmount}
                      onChange={(e) => handleAmountChange(e.target.value)}
                      min={minTopup}
                      placeholder={`Minimum ${minTopup}`}
                      className='bg-background/90 h-10 rounded-full border-0 px-4 text-sm ring-1 ring-black/[0.08] dark:bg-white/[0.05] dark:ring-white/[0.12]'
                    />
                    <div className='bg-background/85 flex h-10 items-center gap-2 rounded-full px-4 dark:bg-white/[0.04]'>
                      <span className='text-muted-foreground truncate text-xs'>
                        {t('Amount to pay:')}
                      </span>
                      {calculating ? (
                        <Skeleton className='h-4 w-14' />
                      ) : (
                        <span className='text-foreground font-mono text-sm font-semibold tabular-nums'>
                          {formatCurrency(paymentAmount)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className='space-y-2.5'>
                  <Label className='text-muted-foreground text-xs font-medium'>
                    {t('Payment Method')}
                  </Label>
                  {hasStandardPaymentMethods ? (
                    <div className='grid grid-cols-2 gap-2.5 lg:grid-cols-3'>
                      {topupInfo?.pay_methods?.map((method) => {
                        const methodMin = Math.max(
                          method.min_topup || 0,
                          getMinTopupAmount(topupInfo)
                        )
                        const disabled = methodMin > topupAmount
                        const disabledReason = disabled
                          ? t('Minimum topup amount: {{amount}}', {
                              amount: methodMin,
                            })
                          : undefined
                        const disabledLabel = disabled
                          ? `${t('Minimum:')} ${methodMin}`
                          : undefined

                        const button = (
                          <Button
                            key={method.type}
                            type='button'
                            variant='ghost'
                            onClick={() => onPaymentMethodSelect(method)}
                            disabled={disabled || !!paymentLoading}
                            title={disabledReason}
                            aria-label={
                              disabledReason
                                ? `${method.name}. ${disabledReason}`
                                : method.name
                            }
                            className='bg-background/85 hover:bg-muted/80 h-auto min-h-12 min-w-0 justify-start gap-2.5 rounded-[14px] px-3.5 py-2.5 text-left dark:bg-white/[0.04] dark:hover:bg-white/[0.08]'
                          >
                            {paymentLoading === method.type ? (
                              <Loader2 className='h-4 w-4 animate-spin' />
                            ) : (
                              getPaymentIcon(
                                method.type,
                                'h-4 w-4',
                                method.icon,
                                method.name
                              )
                            )}
                            <span className='flex min-w-0 flex-col items-start gap-0.5'>
                              <span className='max-w-full truncate text-xs font-medium'>
                                {method.name}
                              </span>
                              {disabledLabel && (
                                <span className='text-muted-foreground max-w-full truncate text-[11px] leading-4 font-normal'>
                                  {disabledLabel}
                                </span>
                              )}
                            </span>
                          </Button>
                        )

                        return disabled ? (
                          <TooltipProvider key={method.type}>
                            <Tooltip>
                              <TooltipTrigger render={button} />
                              <TooltipContent>{disabledReason}</TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        ) : (
                          button
                        )
                      })}
                    </div>
                  ) : null}
                  {!hasStandardPaymentMethods && !hasWaffoPaymentMethods && (
                    <div className='bg-background/85 text-muted-foreground rounded-[14px] px-4 py-3 text-xs dark:bg-white/[0.04]'>
                      {t(
                        'No payment methods available. Please contact administrator.'
                      )}
                    </div>
                  )}
                </div>

                {enableWaffoTopup &&
                  hasWaffoPaymentMethods &&
                  onWaffoMethodSelect && (
                    <div className='space-y-2.5'>
                      <Label className='text-muted-foreground text-xs font-medium'>
                        {t('Waffo Payment')}
                      </Label>
                      <div className='grid grid-cols-2 gap-2.5 lg:grid-cols-3'>
                        {waffoPayMethods?.map((method, index) => {
                          const loadingKey = `waffo-${index}`
                          const methodKey = `${method.payMethodType ?? 'unknown'}-${method.payMethodName ?? method.name}`
                          const waffoMin = waffoMinTopup || 0
                          const belowMin = waffoMin > topupAmount
                          const disabledReason = belowMin
                            ? t('Minimum topup amount: {{amount}}', {
                                amount: waffoMin,
                              })
                            : undefined
                          const disabledLabel = belowMin
                            ? `${t('Minimum:')} ${waffoMin}`
                            : undefined

                          let methodIcon = getPaymentIcon('waffo')
                          if (paymentLoading === loadingKey) {
                            methodIcon = (
                              <Loader2 className='h-4 w-4 animate-spin' />
                            )
                          } else if (method.icon) {
                            methodIcon = (
                              <img
                                src={method.icon}
                                alt={method.name}
                                className='h-4 w-4 object-contain'
                              />
                            )
                          }

                          const button = (
                            <Button
                              key={methodKey}
                              type='button'
                              variant='ghost'
                              onClick={() => onWaffoMethodSelect(method, index)}
                              disabled={belowMin || !!paymentLoading}
                              title={disabledReason}
                              aria-label={
                                disabledReason
                                  ? `${method.name}. ${disabledReason}`
                                  : method.name
                              }
                              className='bg-background/85 hover:bg-muted/80 h-auto min-h-12 min-w-0 justify-start gap-2.5 rounded-[14px] px-3.5 py-2.5 text-left dark:bg-white/[0.04] dark:hover:bg-white/[0.08]'
                            >
                              {methodIcon}
                              <span className='flex min-w-0 flex-col items-start gap-0.5'>
                                <span className='max-w-full truncate text-xs font-medium'>
                                  {method.name}
                                </span>
                                {disabledLabel && (
                                  <span className='text-muted-foreground max-w-full truncate text-[11px] leading-4 font-normal'>
                                    {disabledLabel}
                                  </span>
                                )}
                              </span>
                            </Button>
                          )

                          return belowMin ? (
                            <TooltipProvider key={methodKey}>
                              <Tooltip>
                                <TooltipTrigger render={button} />
                                <TooltipContent>
                                  {disabledReason}
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          ) : (
                            button
                          )
                        })}
                      </div>
                    </div>
                  )}
              </>
            )}
          </div>
        ) : (
          <div className='bg-background/85 text-muted-foreground rounded-[16px] px-4 py-3.5 text-xs leading-relaxed dark:bg-white/[0.04]'>
            {t(
              'Online topup is not enabled. Please use redemption code or contact administrator.'
            )}
          </div>
        )}

        {/* Creem Products Section */}
        {enableCreemTopup &&
          Array.isArray(creemProducts) &&
          creemProducts.length > 0 &&
          onCreemProductSelect && (
            <div className='border-border/50 space-y-2.5 border-t pt-5'>
              <Label className='text-muted-foreground text-xs font-medium'>
                {t('Creem Payment')}
              </Label>
              <CreemProductsSection
                products={creemProducts}
                onProductSelect={onCreemProductSelect}
              />
            </div>
          )}
      </div>

      {/* Redemption Code Section */}
      {redemptionEnabled ? (
        <div className='border-border/50 space-y-3 border-t pt-5'>
          <Label
            htmlFor='redemption-code'
            className='text-foreground flex items-center gap-1.5 text-xs font-medium'
          >
            <Gift className='text-primary size-3.5 shrink-0' />
            <span>{t('Have a Code?')}</span>
          </Label>
          <div className='flex items-center gap-2.5'>
            <Input
              id='redemption-code'
              value={redemptionCode}
              onChange={(e) => onRedemptionCodeChange(e.target.value)}
              placeholder={t('Enter your redemption code')}
              className='bg-background/90 h-10 min-w-0 flex-1 rounded-full border-0 px-4 text-sm ring-1 ring-black/[0.08] dark:bg-white/[0.05] dark:ring-white/[0.12]'
            />
            <Button
              type='button'
              onClick={onRedeem}
              disabled={redeeming}
              className='h-10 shrink-0 rounded-full px-5 text-xs font-medium shadow-none'
            >
              {redeeming && <Loader2 className='mr-1.5 h-3.5 w-3.5 animate-spin' />}
              {t('Redeem')}
            </Button>
          </div>
          {topupLink && (
            <p className='text-muted-foreground text-xs'>
              {t('Need a redemption code?')}{' '}
              <a
                href={topupLink}
                target='_blank'
                rel='noopener noreferrer'
                className='text-primary inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline'
              >
                {t('Get one here')}
                <ExternalLink className='h-3 w-3' />
              </a>
            </p>
          )}
        </div>
      ) : (
        <div className='bg-background/85 text-muted-foreground rounded-[16px] px-4 py-3 text-xs dark:bg-white/[0.04]'>
          {t(
            'Redemption codes are disabled until the administrator confirms compliance terms.'
          )}
        </div>
      )}
    </section>
  )
}
