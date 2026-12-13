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
import { Crown, RefreshCw, Sparkles, Check } from 'lucide-react'
import { useState, useEffect, useMemo, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import {
  StatusBadge,
  dotColorMap,
  textColorMap,
} from '@/components/status-badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  getPublicPlans,
  getSelfSubscriptionFull,
  updateBillingPreference,
} from '@/features/subscriptions/api'
import { SubscriptionPurchaseDialog } from '@/features/subscriptions/components/dialogs/subscription-purchase-dialog'
import { formatDuration, formatResetPeriod } from '@/features/subscriptions/lib'
import type {
  PlanRecord,
  UserSubscriptionRecord,
} from '@/features/subscriptions/types'
import { formatQuota } from '@/lib/format'
import { cn } from '@/lib/utils'

import type { PaymentMethod, TopupInfo } from '../types'

interface SubscriptionPlansCardProps {
  topupInfo: TopupInfo | null
  onAvailabilityChange?: (available: boolean) => void
  userQuota?: number
  onPurchaseSuccess?: () => void | Promise<void>
}

function getEpayMethods(payMethods: PaymentMethod[] = []): PaymentMethod[] {
  return payMethods.filter(
    (m) => m?.type && m.type !== 'stripe' && m.type !== 'creem'
  )
}

function getBillingPreferenceLabel(
  preference: string,
  t: (key: string) => string
): string {
  switch (preference) {
    case 'subscription_first':
      return t('Subscription First')
    case 'wallet_first':
      return t('Wallet First')
    case 'subscription_only':
      return t('Subscription Only')
    case 'wallet_only':
      return t('Wallet Only')
    default:
      return preference
  }
}

export function SubscriptionPlansCard({
  topupInfo,
  onAvailabilityChange,
  userQuota,
  onPurchaseSuccess,
}: SubscriptionPlansCardProps) {
  const { t } = useTranslation()

  const [plans, setPlans] = useState<PlanRecord[]>([])
  const [activeSubscriptions, setActiveSubscriptions] = useState<
    UserSubscriptionRecord[]
  >([])
  const [allSubscriptions, setAllSubscriptions] = useState<
    UserSubscriptionRecord[]
  >([])
  const [billingPreference, setBillingPreference] =
    useState('subscription_first')
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)

  const [purchaseOpen, setPurchaseOpen] = useState(false)
  const [selectedPlan, setSelectedPlan] = useState<PlanRecord | null>(null)

  const enableStripe = !!topupInfo?.enable_stripe_topup
  const enableCreem = !!topupInfo?.enable_creem_topup
  const enableWaffoPancake = !!topupInfo?.enable_waffo_pancake_topup
  const enableOnlineTopUp = !!topupInfo?.enable_online_topup
  const epayMethods = useMemo(
    () => getEpayMethods(topupInfo?.pay_methods),
    [topupInfo?.pay_methods]
  )

  const fetchPlans = useCallback(async () => {
    try {
      const res = await getPublicPlans()
      if (res.success) {
        setPlans(res.data || [])
      }
    } catch {
      setPlans([])
    }
  }, [])

  const fetchSelfSubscription = useCallback(async () => {
    try {
      const res = await getSelfSubscriptionFull()
      if (res.success && res.data) {
        setBillingPreference(
          res.data.billing_preference || 'subscription_first'
        )
        setActiveSubscriptions(res.data.subscriptions || [])
        setAllSubscriptions(res.data.all_subscriptions || [])
      }
    } catch {
      // ignore
    }
  }, [])

  useEffect(() => {
    const init = async () => {
      setLoading(true)
      await Promise.all([fetchPlans(), fetchSelfSubscription()])
      setLoading(false)
    }
    init()
  }, [fetchPlans, fetchSelfSubscription])

  const handleRefresh = async () => {
    setRefreshing(true)
    try {
      await fetchSelfSubscription()
    } finally {
      setRefreshing(false)
    }
  }

  const handlePreferenceChange = async (pref: string) => {
    const previous = billingPreference
    setBillingPreference(pref)
    try {
      const res = await updateBillingPreference(pref)
      if (res.success) {
        toast.success(t('Updated successfully'))
        const normalized = res.data?.billing_preference || pref
        setBillingPreference(normalized)
      } else {
        toast.error(res.message || t('Update failed'))
        setBillingPreference(previous)
      }
    } catch {
      toast.error(t('Request failed'))
      setBillingPreference(previous)
    }
  }

  const hasActive = activeSubscriptions.length > 0
  const hasAny = allSubscriptions.length > 0
  const isAvailable = loading || plans.length > 0 || hasAny
  const disablePref = !hasActive
  const isSubPref =
    billingPreference === 'subscription_first' ||
    billingPreference === 'subscription_only'
  const displayPref =
    disablePref && isSubPref ? 'wallet_first' : billingPreference

  const planPurchaseCountMap = useMemo(() => {
    const map = new Map<number, number>()
    for (const sub of allSubscriptions) {
      const planId = sub?.subscription?.plan_id
      if (!planId) continue
      map.set(planId, (map.get(planId) || 0) + 1)
    }
    return map
  }, [allSubscriptions])

  useEffect(() => {
    onAvailabilityChange?.(isAvailable)
  }, [isAvailable, onAvailabilityChange])

  const planTitleMap = useMemo(() => {
    const map = new Map<number, string>()
    for (const p of plans) {
      if (p?.plan?.id) {
        map.set(p.plan.id, p.plan.title || '')
      }
    }
    return map
  }, [plans])

  const getRemainingDays = (sub: UserSubscriptionRecord) => {
    const endTime = sub?.subscription?.end_time || 0
    if (!endTime) return 0
    const now = Date.now() / 1000
    return Math.max(0, Math.ceil((endTime - now) / 86400))
  }

  const getUsagePercent = (sub: UserSubscriptionRecord) => {
    const total = Number(sub?.subscription?.amount_total || 0)
    const used = Number(sub?.subscription?.amount_used || 0)
    if (total <= 0) return 0
    return Math.round((used / total) * 100)
  }

  if (loading) {
    return (
      <section className='bg-card space-y-5 rounded-[24px] p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] sm:p-7 dark:ring-white/[0.08]'>
        <div className='flex items-center justify-between'>
          <Skeleton className='h-5 w-32' />
          <Skeleton className='h-8 w-36 rounded-full' />
        </div>
        <Skeleton className='h-20 w-full rounded-[18px]' />
        <div className='grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3'>
          {['first', 'second', 'third'].map((key) => (
            <Skeleton key={key} className='h-48 w-full rounded-[20px]' />
          ))}
        </div>
      </section>
    )
  }

  if (plans.length === 0 && !hasAny) {
    return null
  }

  let planGridClass = 'grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3'
  if (plans.length === 1) {
    planGridClass = 'grid grid-cols-1 gap-4'
  } else if (plans.length === 2) {
    planGridClass = 'grid grid-cols-1 gap-4 md:grid-cols-2'
  }

  return (
    <>
      <section className='bg-card space-y-6 rounded-[24px] p-6 shadow-[0_1px_2px_rgba(0,0,0,0.03),0_8px_24px_rgba(0,0,0,0.035)] ring-1 ring-black/[0.045] sm:p-7 dark:ring-white/[0.08]'>
        {/* Top bar: Title + Active count + Billing preference & refresh */}
        <div className='flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between'>
          <div className='min-w-0'>
            <div className='flex flex-wrap items-center gap-2.5'>
              <h2 className='text-foreground flex items-center gap-2 text-[17px] font-semibold tracking-[-0.02em]'>
                <Crown className='text-primary size-4.5 shrink-0' />
                <span>{t('Subscription Plans')}</span>
              </h2>
              <span className='bg-background/85 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium dark:bg-white/[0.06]'>
                <span
                  className={cn(
                    'size-1.5 shrink-0 rounded-full',
                    hasActive ? dotColorMap.success : dotColorMap.neutral
                  )}
                  aria-hidden='true'
                />
                {hasActive ? (
                  <span className={cn(textColorMap.success)}>
                    {activeSubscriptions.length} {t('active')}
                  </span>
                ) : (
                  <span className='text-muted-foreground'>
                    {t('No Active')}
                  </span>
                )}
                {allSubscriptions.length > activeSubscriptions.length && (
                  <>
                    <span className='text-muted-foreground/40'>·</span>
                    <span className='text-muted-foreground'>
                      {allSubscriptions.length - activeSubscriptions.length}{' '}
                      {t('expired')}
                    </span>
                  </>
                )}
              </span>
            </div>
            <p className='text-muted-foreground mt-1 text-xs'>
              {t('Subscribe to a plan for model access')}
            </p>
          </div>

          <div className='flex items-center gap-2'>
            <Select
              items={[
                {
                  value: 'subscription_first',
                  label: (
                    <>
                      {getBillingPreferenceLabel('subscription_first', t)}
                      {disablePref ? ` (${t('No Active')})` : ''}
                    </>
                  ),
                },
                {
                  value: 'wallet_first',
                  label: getBillingPreferenceLabel('wallet_first', t),
                },
                {
                  value: 'subscription_only',
                  label: (
                    <>
                      {getBillingPreferenceLabel('subscription_only', t)}
                      {disablePref ? ` (${t('No Active')})` : ''}
                    </>
                  ),
                },
                {
                  value: 'wallet_only',
                  label: getBillingPreferenceLabel('wallet_only', t),
                },
              ]}
              value={displayPref}
              onValueChange={(v) => v !== null && handlePreferenceChange(v)}
            >
              <SelectTrigger className='bg-background/90 h-8.5 w-[150px] rounded-full border-0 px-3.5 text-xs ring-1 ring-black/[0.08] dark:bg-white/[0.06] dark:ring-white/[0.12]'>
                <SelectValue>
                  {getBillingPreferenceLabel(displayPref, t)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                <SelectGroup>
                  <SelectItem
                    value='subscription_first'
                    disabled={disablePref}
                  >
                    {getBillingPreferenceLabel('subscription_first', t)}
                    {disablePref ? ` (${t('No Active')})` : ''}
                  </SelectItem>
                  <SelectItem value='wallet_first'>
                    {getBillingPreferenceLabel('wallet_first', t)}
                  </SelectItem>
                  <SelectItem value='subscription_only' disabled={disablePref}>
                    {getBillingPreferenceLabel('subscription_only', t)}
                    {disablePref ? ` (${t('No Active')})` : ''}
                  </SelectItem>
                  <SelectItem value='wallet_only'>
                    {getBillingPreferenceLabel('wallet_only', t)}
                  </SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
            <Button
              type='button'
              variant='ghost'
              size='icon'
              className='bg-background/90 hover:bg-muted size-8.5 rounded-full dark:bg-white/[0.06]'
              onClick={handleRefresh}
              disabled={refreshing}
              aria-label={t('Refresh')}
            >
              <RefreshCw
                className={cn('size-3.5', refreshing && 'animate-spin')}
              />
            </Button>
          </div>
        </div>

        {disablePref && isSubPref && (
          <p className='bg-background/85 text-muted-foreground rounded-[14px] px-4 py-2.5 text-xs dark:bg-white/[0.04]'>
            {t(
              'Preference saved as {{pref}}, but no active subscription. Wallet will be used automatically.',
              {
                pref:
                  billingPreference === 'subscription_only'
                    ? t('Subscription Only')
                    : t('Subscription First'),
              }
            )}
          </p>
        )}

        {/* Active / Past Subscriptions (Flat single-layer recessed ceramic rows — no nested borders!) */}
        {hasAny && (
          <div className='space-y-2.5'>
            <div className='text-muted-foreground text-xs font-medium'>
              {t('My Subscriptions')}
            </div>
            <div className='max-h-72 space-y-2.5 overflow-y-auto'>
              {allSubscriptions.map((sub) => {
                const subscription = sub.subscription
                const totalAmount = Number(subscription?.amount_total || 0)
                const usedAmount = Number(subscription?.amount_used || 0)
                const remainAmount =
                  totalAmount > 0 ? Math.max(0, totalAmount - usedAmount) : 0
                const planTitle = planTitleMap.get(subscription?.plan_id) || ''
                const remainDays = getRemainingDays(sub)
                const usagePercent = getUsagePercent(sub)
                const now = Date.now() / 1000
                const isExpired = (subscription?.end_time || 0) < now
                const isCancelled = subscription?.status === 'cancelled'
                const isActive =
                  subscription?.status === 'active' && !isExpired
                const nextResetTime = subscription?.next_reset_time ?? 0
                let statusBadge = (
                  <StatusBadge
                    label={t('Expired')}
                    variant='neutral'
                    copyable={false}
                  />
                )
                if (isActive) {
                  statusBadge = (
                    <StatusBadge
                      label={t('Active')}
                      variant='success'
                      copyable={false}
                    />
                  )
                } else if (isCancelled) {
                  statusBadge = (
                    <StatusBadge
                      label={t('Cancelled')}
                      variant='neutral'
                      copyable={false}
                    />
                  )
                }

                let endTimeLabel = t('Expired at')
                if (isActive) {
                  endTimeLabel = t('Until')
                } else if (isCancelled) {
                  endTimeLabel = t('Cancelled at')
                }

                return (
                  <div
                    key={subscription?.id}
                    className='bg-background/85 rounded-[18px] px-5 py-4 text-xs dark:bg-white/[0.04]'
                  >
                    <div className='flex flex-wrap items-center justify-between gap-2'>
                      <div className='flex flex-wrap items-center gap-2'>
                        <span className='text-foreground text-[13.5px] font-semibold'>
                          {planTitle
                            ? `${planTitle} · ${t('Subscription')} #${subscription?.id}`
                            : `${t('Subscription')} #${subscription?.id}`}
                        </span>
                        {statusBadge}
                      </div>
                      {isActive && (
                        <span className='text-muted-foreground font-medium tabular-nums'>
                          {t('{{count}} days remaining', {
                            count: remainDays,
                          })}
                        </span>
                      )}
                    </div>

                    <div className='text-muted-foreground mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-1'>
                      <div className='flex flex-wrap items-center gap-x-4 gap-y-1'>
                        <span>
                          {endTimeLabel}{' '}
                          {new Date(
                            (subscription?.end_time || 0) * 1000
                          ).toLocaleString()}
                        </span>
                        {isActive && nextResetTime > 0 && (
                          <span>
                            {t('Next reset')}:{' '}
                            {new Date(nextResetTime * 1000).toLocaleString()}
                          </span>
                        )}
                      </div>

                      <div className='flex flex-wrap items-center gap-2 tabular-nums'>
                        <span>
                          {t('Total Quota')}:{' '}
                          {totalAmount > 0 ? (
                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <span className='text-foreground/90 cursor-help font-mono font-medium' />
                                }
                              >
                                {formatQuota(usedAmount)}/
                                {formatQuota(totalAmount)} · {t('Remaining')}{' '}
                                {formatQuota(remainAmount)}
                              </TooltipTrigger>
                              <TooltipContent>
                                {t('Raw Quota')}: {usedAmount}/{totalAmount} ·{' '}
                                {t('Remaining')} {remainAmount}
                              </TooltipContent>
                            </Tooltip>
                          ) : (
                            t('Unlimited')
                          )}
                        </span>
                        {totalAmount > 0 && (
                          <span className='text-muted-foreground/80 font-mono'>
                            {t('Used')} {usagePercent}%
                          </span>
                        )}
                      </div>
                    </div>

                    {totalAmount > 0 && isActive && (
                      <Progress value={usagePercent} className='mt-3 h-1.5' />
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Available plans: horizontal Apple showcase for 1 plan, spacious 2-3 col grid for multiple */}
        {plans.length > 0 ? (
          <div className={planGridClass}>
            {plans.map((p, index) => {
              const plan = p?.plan
              if (!plan) return null
              const totalAmount = Number(plan.total_amount || 0)
              const price = Number(plan.price_amount || 0).toFixed(2)
              const isPopular = index === 0 && plans.length > 1
              const isSinglePlan = plans.length === 1
              const limit = Number(plan.max_purchase_per_user || 0)
              const count = planPurchaseCountMap.get(plan.id) || 0
              const reached = limit > 0 && count >= limit

              const benefits = [
                `${t('Validity Period')}: ${formatDuration(plan, t)}`,
                formatResetPeriod(plan, t) !== t('No Reset')
                  ? `${t('Quota Reset')}: ${formatResetPeriod(plan, t)}`
                  : null,
                totalAmount > 0
                  ? `${t('Total Quota')}: ${formatQuota(totalAmount)}`
                  : `${t('Total Quota')}: ${t('Unlimited')}`,
                limit > 0 ? `${t('Purchase Limit')}: ${limit}` : null,
                plan.upgrade_group
                  ? `${t('Upgrade Group')}: ${plan.upgrade_group}`
                  : null,
              ].filter(Boolean) as string[]

              const actionButton = reached ? (
                <Tooltip>
                  <TooltipTrigger render={<div />}>
                    <Button
                      type='button'
                      variant='ghost'
                      className={cn(
                        'bg-muted text-muted-foreground h-9.5 rounded-full px-6 text-xs font-medium',
                        !isSinglePlan && 'w-full'
                      )}
                      disabled
                    >
                      {t('Limit Reached')}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {t('Purchase limit reached')} ({count}/{limit})
                  </TooltipContent>
                </Tooltip>
              ) : (
                <Button
                  type='button'
                  className={cn(
                    'h-9.5 rounded-full px-6 text-xs font-medium shadow-none',
                    !isSinglePlan && 'w-full'
                  )}
                  onClick={() => {
                    setSelectedPlan(p)
                    setPurchaseOpen(true)
                  }}
                >
                  {t('Subscribe Now')}
                </Button>
              )

              if (isSinglePlan) {
                return (
                  <div
                    key={plan.id}
                    className='bg-background/85 flex flex-col justify-between gap-5 rounded-[20px] p-5 sm:flex-row sm:items-center sm:p-6 dark:bg-white/[0.04]'
                  >
                    <div className='min-w-0 space-y-3'>
                      <div>
                        <h4 className='text-foreground text-[17px] font-semibold tracking-[-0.015em]'>
                          {plan.title || t('Subscription Plans')}
                        </h4>
                        {plan.subtitle && (
                          <p className='text-muted-foreground mt-0.5 text-xs'>
                            {plan.subtitle}
                          </p>
                        )}
                      </div>
                      <div className='flex flex-wrap items-center gap-x-5 gap-y-1.5'>
                        {benefits.map((label) => (
                          <span
                            key={label}
                            className='text-muted-foreground inline-flex items-center gap-1.5 text-xs'
                          >
                            <Check className='text-primary size-3.5 shrink-0' />
                            <span>{label}</span>
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className='flex shrink-0 items-center justify-between gap-5 sm:justify-end'>
                      <span className='text-foreground font-mono text-[28px] font-semibold tracking-tight tabular-nums'>
                        ${price}
                      </span>
                      {actionButton}
                    </div>
                  </div>
                )
              }

              return (
                <div
                  key={plan.id}
                  className={cn(
                    'bg-background/85 flex h-full flex-col justify-between rounded-[20px] p-5 dark:bg-white/[0.04]',
                    isPopular && 'ring-primary/40 ring-1'
                  )}
                >
                  <div>
                    <div className='flex items-start justify-between gap-3'>
                      <div className='min-w-0'>
                        <h4 className='text-foreground truncate text-[16px] font-semibold tracking-[-0.015em]'>
                          {plan.title || t('Subscription Plans')}
                        </h4>
                        {plan.subtitle && (
                          <p className='text-muted-foreground mt-0.5 truncate text-xs'>
                            {plan.subtitle}
                          </p>
                        )}
                      </div>
                      {isPopular && (
                        <StatusBadge
                          variant='info'
                          copyable={false}
                          className='shrink-0'
                        >
                          <Sparkles className='h-3 w-3' />
                          {t('Recommended')}
                        </StatusBadge>
                      )}
                    </div>

                    <div className='mt-3.5 pb-4'>
                      <span className='text-foreground font-mono text-[28px] font-semibold tracking-tight tabular-nums'>
                        ${price}
                      </span>
                    </div>

                    <div className='space-y-2 pb-5'>
                      {benefits.map((label) => (
                        <div
                          key={label}
                          className='text-muted-foreground flex items-center gap-2 text-xs'
                        >
                          <Check className='text-primary size-3.5 shrink-0' />
                          <span>{label}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className='mt-auto'>{actionButton}</div>
                </div>
              )
            })}
          </div>
        ) : (
          <p className='text-muted-foreground py-4 text-center text-sm'>
            {t('No plans available')}
          </p>
        )}
      </section>

      <SubscriptionPurchaseDialog
        open={purchaseOpen}
        onOpenChange={(open) => {
          setPurchaseOpen(open)
          if (!open) {
            fetchSelfSubscription()
          }
        }}
        plan={selectedPlan}
        enableStripe={enableStripe}
        enableCreem={enableCreem}
        enableWaffoPancake={enableWaffoPancake}
        enableOnlineTopUp={enableOnlineTopUp}
        epayMethods={epayMethods}
        userQuota={userQuota}
        onPurchaseSuccess={onPurchaseSuccess}
        purchaseLimit={
          selectedPlan?.plan?.max_purchase_per_user
            ? Number(selectedPlan.plan.max_purchase_per_user)
            : undefined
        }
        purchaseCount={
          selectedPlan?.plan?.id
            ? planPurchaseCountMap.get(selectedPlan.plan.id)
            : undefined
        }
      />
    </>
  )
}
