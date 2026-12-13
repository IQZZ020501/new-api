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
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  Copy,
  CreditCard,
  FileText,
  KeyRound,
  ListChecks,
  RadioTower,
  ShieldCheck,
  TerminalSquare,
  Timer,
  type LucideIcon,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import type { IconBadgeTone } from '@/components/ui/icon-badge'
import { fetchTokenKey, getApiKeys } from '@/features/keys/api'
import type { ApiKey } from '@/features/keys/types'
import { useCopyToClipboard } from '@/hooks/use-copy-to-clipboard'
import { getUserModels } from '@/lib/api'
import { ROLE } from '@/lib/roles'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/stores/auth-store'

import {
  useApiInfo,
  useDashboardContentVisibility,
} from '../../hooks/use-status-data'
import { AnnouncementsPanel } from './announcements-panel'
import { ApiInfoPanel } from './api-info-panel'
import { FAQPanel } from './faq-panel'
import { PerformanceHealthPanel } from './performance-health-panel'
import { SummaryCards } from './summary-cards'
import { UptimePanel } from './uptime-panel'

const SETUP_GUIDE_VISIBILITY_STORAGE_KEY =
  'dashboard_overview_setup_guide_expanded'

type DashboardActionPath =
  | '/keys'
  | '/wallet'
  | '/playground'
  | '/channels'
  | '/usage-logs'
  | '/pricing'

interface StartStep {
  title: string
  description: string
  to: DashboardActionPath
  icon: LucideIcon
  completed: boolean
}

interface QuickAction {
  title: string
  description: string
  to: DashboardActionPath
  icon: LucideIcon
  adminOnly?: boolean
}

interface RequestExample {
  endpoint: string
  model: string
  keyName: string
  keyId?: number
  displayKey: string
  ready: boolean
}

interface HeroSignal {
  label: string
  value: string
  icon: LucideIcon
  tone: IconBadgeTone
}

function getSavedSetupGuideExpanded(): boolean | null {
  if (typeof window === 'undefined') return null
  const saved = window.localStorage.getItem(SETUP_GUIDE_VISIBILITY_STORAGE_KEY)
  if (saved === 'expanded') return true
  if (saved === 'collapsed') return false
  return null
}

function saveSetupGuideExpanded(expanded: boolean): void {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(
    SETUP_GUIDE_VISIBILITY_STORAGE_KEY,
    expanded ? 'expanded' : 'collapsed'
  )
}

function getCurrentOrigin(): string {
  if (typeof window === 'undefined') return ''
  return window.location.origin
}

function normalizeEndpoint(sourceUrl?: string): string {
  const fallback = `${getCurrentOrigin()}/v1/chat/completions`
  const trimmed = sourceUrl?.trim()
  if (!trimmed) return fallback

  const withoutTrailingSlash = trimmed.replace(/\/+$/, '')
  if (withoutTrailingSlash.endsWith('/v1/chat/completions')) {
    return withoutTrailingSlash
  }
  if (withoutTrailingSlash.endsWith('/v1')) {
    return `${withoutTrailingSlash}/chat/completions`
  }
  return `${withoutTrailingSlash}/v1/chat/completions`
}

function getPreferredKey(keys: ApiKey[]): ApiKey | null {
  return keys.find((item) => item.status === 1) ?? keys[0] ?? null
}

function formatDisplayKey(key?: string): string {
  if (!key) return 'sk-...'
  if (key.length <= 14) return key
  return `${key.slice(0, 7)}...${key.slice(-4)}`
}

function buildCurlCommand(args: {
  endpoint: string
  apiKey: string
  model: string
}): string {
  return [
    `curl ${args.endpoint} \\`,
    '  -H "Content-Type: application/json" \\',
    `  -H "Authorization: Bearer ${args.apiKey}" \\`,
    `  -d '{"model":"${args.model}","messages":[{"role":"user","content":"Say hello in one sentence."}]}'`,
  ].join('\n')
}

function StartStepItem(props: { step: StartStep; index: number }) {
  const Icon = props.step.icon
  const StatusIcon = props.step.completed ? Check : Circle

  return (
    <li>
      <Link
        to={props.step.to}
        className='hover:bg-muted/40 focus-visible:ring-ring group flex items-center justify-between gap-4 px-6 py-3.5 text-left transition-colors outline-none focus-visible:ring-2'
      >
        <span className='flex min-w-0 items-center gap-3.5'>
          <span
            className={cn(
              'flex size-7 shrink-0 items-center justify-center rounded-full',
              props.step.completed
                ? 'bg-success/15 text-success'
                : 'bg-muted text-muted-foreground'
            )}
          >
            <StatusIcon className='size-3.5' aria-hidden='true' />
          </span>
          <span className='flex min-w-0 flex-col gap-0.5'>
            <span className='text-foreground flex items-center gap-1.5 text-[14px] font-medium'>
              <Icon
                className='text-muted-foreground size-3.5 shrink-0'
                aria-hidden='true'
              />
              <span className='truncate'>{props.step.title}</span>
            </span>
            <span className='text-muted-foreground truncate text-xs'>
              {props.step.description}
            </span>
          </span>
        </span>
        <ArrowRight
          className='text-muted-foreground/60 group-hover:text-primary size-4 shrink-0 transition-transform group-hover:translate-x-0.5'
          aria-hidden='true'
        />
      </Link>
    </li>
  )
}

type SnippetLang = 'curl' | 'python' | 'node'

const SNIPPET_LANG_LABELS: Record<SnippetLang, string> = {
  curl: 'cURL',
  python: 'Python',
  node: 'Node',
}

function getBaseUrlFromEndpoint(endpoint: string): string {
  return endpoint.replace(/\/chat\/completions$/, '')
}

function buildQuickSnippet(args: {
  lang: SnippetLang
  endpoint: string
  apiKey: string
  model: string
}): string {
  const baseUrl = getBaseUrlFromEndpoint(args.endpoint)
  if (args.lang === 'python') {
    return [
      'from openai import OpenAI',
      `client = OpenAI(base_url="${baseUrl}", api_key="${args.apiKey}")`,
      `res = client.chat.completions.create(model="${args.model}", messages=[{"role": "user", "content": "Hello"}])`,
      'print(res.choices[0].message.content)',
    ].join('\n')
  }
  if (args.lang === 'node') {
    return [
      'import OpenAI from "openai";',
      `const client = new OpenAI({ baseURL: "${baseUrl}", apiKey: "${args.apiKey}" });`,
      `const res = await client.chat.completions.create({ model: "${args.model}", messages: [{ role: "user", content: "Hello" }] });`,
      'console.log(res.choices[0].message.content);',
    ].join('\n')
  }
  return buildCurlCommand(args)
}

function RequestPreview(props: {
  example: RequestExample
  signals: HeroSignal[]
}) {
  const { t } = useTranslation()
  const [lang, setLang] = useState<SnippetLang>('curl')
  const [isCopying, setIsCopying] = useState(false)
  const { copyToClipboard } = useCopyToClipboard({ notify: false })
  const baseUrl = getBaseUrlFromEndpoint(props.example.endpoint)
  const previewCode = buildQuickSnippet({
    lang,
    endpoint: props.example.endpoint,
    apiKey: props.example.displayKey,
    model: props.example.model,
  })
  const previewLines = previewCode.split('\n')

  const handleCopyBaseUrl = async () => {
    const copied = await copyToClipboard(baseUrl)
    if (copied) {
      toast.success(t('Copied to clipboard'))
    } else {
      toast.error(t('Failed to copy to clipboard'))
    }
  }

  const handleCopyRequest = async () => {
    if (!props.example.keyId || isCopying) return

    setIsCopying(true)
    try {
      const result = await fetchTokenKey(props.example.keyId)
      const key = result.success && result.data?.key ? result.data.key : ''
      if (!key) {
        toast.error(result.message || t('Failed to copy to clipboard'))
        return
      }

      const realSnippet = buildQuickSnippet({
        lang,
        endpoint: props.example.endpoint,
        apiKey: `sk-${key}`,
        model: props.example.model,
      })
      const copied = await copyToClipboard(realSnippet)
      if (copied) {
        toast.success(t('Copied to clipboard'))
      } else {
        toast.error(t('Failed to copy to clipboard'))
      }
    } finally {
      setIsCopying(false)
    }
  }

  return (
    <div className='bg-card flex h-full flex-col justify-between gap-4 rounded-[24px] p-6 shadow-[0_2px_20px_rgba(0,0,0,0.04)] dark:ring-1 dark:ring-white/[0.08]'>
      <div className='space-y-3.5'>
        {/* Header with Apple Segmented Control */}
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <div className='flex items-center gap-2'>
            <TerminalSquare
              className='text-primary size-4'
              aria-hidden='true'
            />
            <span className='text-[15px] font-semibold tracking-[-0.015em]'>
              {t('First API request')}
            </span>
          </div>
          <div className='bg-muted/80 inline-flex items-center gap-0.5 rounded-full p-0.5'>
            {(['curl', 'python', 'node'] as const).map((item) => (
              <button
                key={item}
                type='button'
                onClick={() => setLang(item)}
                className={cn(
                  'rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors',
                  lang === item
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {SNIPPET_LANG_LABELS[item]}
              </button>
            ))}
          </div>
        </div>

        {/* Copyable Base URL Pill Bar */}
        <div className='bg-background/90 flex items-center justify-between gap-2 rounded-2xl px-3.5 py-2 dark:bg-white/[0.04]'>
          <div className='flex min-w-0 items-center gap-2 text-xs'>
            <span className='text-muted-foreground shrink-0 text-[11px] font-medium'>
              BASE URL
            </span>
            <span
              className='text-foreground truncate font-mono text-[11.5px]'
              title={baseUrl}
            >
              {baseUrl}
            </span>
          </div>
          <button
            type='button'
            onClick={() => void handleCopyBaseUrl()}
            className='text-primary hover:bg-primary/10 inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors'
          >
            <Copy className='size-3' />
            {t('Copy')}
          </button>
        </div>

        {/* Xcode-inspired Dark Code Well */}
        <div className='rounded-2xl bg-[#1d1d1f] p-4 font-mono text-[11.5px] leading-5.5 text-[#f5f5f7] dark:bg-black/60 dark:ring-1 dark:ring-white/[0.08]'>
          <div className='flex flex-col gap-0.5'>
            {previewLines.map((line, idx) => (
              <code
                key={`${lang}-${line}`}
                className='break-all whitespace-pre-wrap text-[#f5f5f7]/90'
              >
                <span className='mr-2.5 inline-block w-3 text-right text-[#86868b] select-none'>
                  {idx + 1}
                </span>
                {line}
              </code>
            ))}
          </div>
        </div>
      </div>

      {/* Footer CTA */}
      <div className='flex flex-wrap items-center justify-between gap-2 pt-1'>
        <div className='text-muted-foreground flex min-w-0 items-center gap-2 text-xs'>
          <span className='truncate'>
            {props.example.ready ? props.example.keyName : t('No API key yet')}
          </span>
          {props.signals[2] && (
            <span className='text-muted-foreground/70 hidden truncate font-mono text-[11px] sm:inline'>
              · {props.signals[2].value}
            </span>
          )}
        </div>
        {props.example.ready ? (
          <Button
            size='sm'
            className='h-8 gap-1.5 rounded-full px-4 text-xs font-medium shadow-none'
            disabled={isCopying}
            onClick={() => void handleCopyRequest()}
            aria-label={t('Copy ready-to-run curl')}
          >
            <Copy className='size-3' />
            {isCopying ? t('Loading') : t('Copy')}
          </Button>
        ) : (
          <Button
            size='sm'
            className='h-8 rounded-full px-4 text-xs font-medium shadow-none'
            render={<Link to='/keys' />}
          >
            {t('Create API Key')}
          </Button>
        )}
      </div>
    </div>
  )
}

type PlatformFeedTab = 'health' | 'apiInfo' | 'announcements' | 'faq' | 'uptime'

function QuickActionPill(props: { action: QuickAction }) {
  const Icon = props.action.icon

  return (
    <Link
      to={props.action.to}
      className='bg-background/90 text-foreground hover:bg-muted inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors dark:bg-white/[0.06] dark:hover:bg-white/[0.1]'
    >
      <Icon className='text-primary size-3.5 shrink-0' aria-hidden='true' />
      <span>{props.action.title}</span>
    </Link>
  )
}

export function OverviewDashboard() {
  const { t } = useTranslation()
  const user = useAuthStore((state) => state.auth.user)
  const { items: apiInfoItems } = useApiInfo()
  const {
    apiInfo: showApiInfoPanel,
    announcements: showAnnouncementsPanel,
    faq: showFAQPanel,
    uptimeKuma: showUptimePanel,
  } = useDashboardContentVisibility()
  const [manualSetupGuideExpanded, setManualSetupGuideExpanded] = useState<
    boolean | null
  >(() => getSavedSetupGuideExpanded())

  const requestCount = Number(user?.request_count ?? 0)
  const remainQuota = Number(user?.quota ?? 0)
  const usedQuota = Number(user?.used_quota ?? 0)
  const isAdmin = Boolean(user?.role && user.role >= ROLE.ADMIN)

  const apiKeysQuery = useQuery({
    queryKey: ['dashboard', 'overview', 'api-keys'],
    queryFn: async () => {
      const result = await getApiKeys({ p: 1, size: 10 })
      return result.success ? (result.data?.items ?? []) : []
    },
    staleTime: 60 * 1000,
  })

  const modelsQuery = useQuery({
    queryKey: ['dashboard', 'overview', 'user-models'],
    queryFn: async () => {
      const result = await getUserModels()
      return result.success ? (result.data ?? []) : []
    },
    staleTime: 5 * 60 * 1000,
  })

  const preferredKey = useMemo(
    () => getPreferredKey(apiKeysQuery.data ?? []),
    [apiKeysQuery.data]
  )

  const startSteps = useMemo<StartStep[]>(
    () => [
      {
        title: t('Create API Key'),
        description: t('Create a key for your app or service'),
        to: '/keys',
        icon: KeyRound,
        completed: Boolean(preferredKey),
      },
      {
        title: t('Add credits'),
        description: t('Keep enough balance before production traffic'),
        to: '/wallet',
        icon: CreditCard,
        completed: remainQuota > 0 || usedQuota > 0,
      },
      {
        title: t('Send a request'),
        description: t('Verify routing with Playground or your client'),
        to: '/playground',
        icon: TerminalSquare,
        completed: requestCount > 0,
      },
    ],
    [preferredKey, remainQuota, requestCount, t, usedQuota]
  )

  const quickActions = useMemo<QuickAction[]>(
    () => [
      {
        title: t('API Keys'),
        description: t('Create a key for your app or service'),
        to: '/keys',
        icon: KeyRound,
      },
      {
        title: t('Channels'),
        description: t('Configure upstream providers and routing.'),
        to: '/channels',
        icon: RadioTower,
        adminOnly: true,
      },
      {
        title: t('Usage Logs'),
        description: t('Inspect requests, errors, and billing details'),
        to: '/usage-logs',
        icon: FileText,
      },
      {
        title: t('Pricing'),
        description: t('Review model rates before scaling traffic'),
        to: '/pricing',
        icon: BookOpen,
      },
    ],
    [t]
  )

  const visibleQuickActions = useMemo(
    () => quickActions.filter((action) => !action.adminOnly || isAdmin),
    [isAdmin, quickActions]
  )

  const heroSignals = useMemo<HeroSignal[]>(
    () => [
      {
        label: t('Route active'),
        value: apiInfoItems.length > 0 ? t('Online') : t('Current domain'),
        icon: RadioTower,
        tone: 'info',
      },
      {
        label: t('Auth configured'),
        value: preferredKey ? t('Secured') : t('Needs API key'),
        icon: ShieldCheck,
        tone: 'success',
      },
      {
        label: t('Model selected'),
        value: modelsQuery.data?.[0] ?? t('Loading'),
        icon: Timer,
        tone: 'chart-4',
      },
    ],
    [apiInfoItems.length, modelsQuery.data, preferredKey, t]
  )

  const requestExample = useMemo<RequestExample>(() => {
    const endpoint = normalizeEndpoint(apiInfoItems[0]?.url)
    const model = modelsQuery.data?.[0] ?? 'gpt-4o-mini'
    const keyName = preferredKey?.name ?? t('No API key yet')
    const ready = Boolean(preferredKey?.id && model)

    return {
      endpoint,
      model,
      keyName,
      keyId: preferredKey?.id,
      displayKey: preferredKey
        ? formatDisplayKey(`sk-${preferredKey.key}`)
        : 'sk-...',
      ready,
    }
  }, [apiInfoItems, modelsQuery.data, preferredKey, t])

  const completedStepCount = startSteps.filter((step) => step.completed).length
  const setupComplete = completedStepCount === startSteps.length
  const setupStatusReady = apiKeysQuery.isFetched && Boolean(user)
  const setupGuideExpanded =
    manualSetupGuideExpanded ?? (setupStatusReady && !setupComplete)

  const feedTabs = useMemo(() => {
    const tabs: { id: PlatformFeedTab; label: string }[] = []
    if (isAdmin) {
      tabs.push({ id: 'health', label: t('Performance health') })
    }
    if (showApiInfoPanel) {
      tabs.push({ id: 'apiInfo', label: t('API Info') })
    }
    if (showAnnouncementsPanel) {
      tabs.push({ id: 'announcements', label: t('Announcements') })
    }
    if (showFAQPanel) {
      tabs.push({ id: 'faq', label: t('FAQ') })
    }
    if (showUptimePanel) {
      tabs.push({ id: 'uptime', label: t('Uptime') })
    }
    return tabs
  }, [
    isAdmin,
    showAnnouncementsPanel,
    showApiInfoPanel,
    showFAQPanel,
    showUptimePanel,
    t,
  ])

  const [selectedFeedTab, setSelectedFeedTab] =
    useState<PlatformFeedTab | null>(null)
  const activeFeedTab =
    selectedFeedTab && feedTabs.some((tab) => tab.id === selectedFeedTab)
      ? selectedFeedTab
      : (feedTabs[0]?.id ?? null)

  const handleSetupGuideToggle = () => {
    const nextExpanded = !setupGuideExpanded
    setManualSetupGuideExpanded(nextExpanded)
    saveSetupGuideExpanded(nextExpanded)
  }

  return (
    <div className='mx-auto flex w-full max-w-6xl flex-col gap-5'>
      {/* Row 1: Apple 2-Column Bento Split */}
      <div className='grid items-stretch gap-5 xl:grid-cols-12'>
        <div className='xl:col-span-7'>
          <SummaryCards />
        </div>
        <div className='xl:col-span-5'>
          <RequestPreview example={requestExample} signals={heroSignals} />
        </div>
      </div>

      {/* Row 2: Apple Settings Grouped Onboarding Card */}
      <div className='bg-card overflow-hidden rounded-[24px] shadow-[0_2px_20px_rgba(0,0,0,0.04)] dark:ring-1 dark:ring-white/[0.08]'>
        <div className='flex flex-wrap items-center justify-between gap-3 px-6 py-4'>
          <div className='flex min-w-0 items-center gap-2.5'>
            {setupComplete ? (
              <Check
                className='text-success size-4 shrink-0'
                aria-hidden='true'
              />
            ) : (
              <ListChecks
                className='text-primary size-4 shrink-0'
                aria-hidden='true'
              />
            )}
            <h3 className='truncate text-[15px] font-semibold tracking-[-0.015em]'>
              {setupComplete
                ? t('Setup guide complete')
                : t('Build on your API gateway in minutes')}
            </h3>
            <span className='bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums'>
              {completedStepCount}/{startSteps.length}
            </span>
          </div>

          <div className='flex flex-wrap items-center gap-2'>
            {visibleQuickActions.map((action) => (
              <QuickActionPill key={action.title} action={action} />
            ))}
            <button
              type='button'
              onClick={handleSetupGuideToggle}
              className='text-primary inline-flex items-center gap-1 px-2 py-1 text-xs font-medium hover:underline'
            >
              {setupGuideExpanded
                ? t('Hide setup guide')
                : t('Show setup guide')}
              {setupGuideExpanded ? (
                <ChevronUp className='size-3.5' />
              ) : (
                <ChevronDown className='size-3.5' />
              )}
            </button>
          </div>
        </div>

        {setupGuideExpanded && (
          <ol className='border-border/60 divide-border/50 divide-y border-t'>
            {startSteps.map((step, index) => (
              <StartStepItem key={step.title} step={step} index={index} />
            ))}
          </ol>
        )}
      </div>

      {/* Row 3: Single Floating Tabbed Apple Card */}
      {feedTabs.length > 0 && activeFeedTab && (
        <div className='bg-card overflow-hidden rounded-[24px] shadow-[0_2px_20px_rgba(0,0,0,0.04)] dark:ring-1 dark:ring-white/[0.08]'>
          <div className='border-border/60 flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3.5'>
            <div className='bg-muted/80 inline-flex flex-wrap items-center gap-0.5 rounded-full p-1'>
              {feedTabs.map((tab) => (
                <button
                  key={tab.id}
                  type='button'
                  onClick={() => setSelectedFeedTab(tab.id)}
                  className={cn(
                    'rounded-full px-3.5 py-1 text-xs font-medium transition-colors',
                    activeFeedTab === tab.id
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className='[&>div]:rounded-none [&>div]:border-0 [&>div]:bg-transparent [&>div]:shadow-none [&>div>div:first-child]:hidden [&>section]:rounded-none [&>section]:border-0 [&>section]:bg-transparent [&>section]:shadow-none [&>section>div:first-child]:hidden'>
            {activeFeedTab === 'health' && <PerformanceHealthPanel />}
            {activeFeedTab === 'apiInfo' && <ApiInfoPanel />}
            {activeFeedTab === 'announcements' && <AnnouncementsPanel />}
            {activeFeedTab === 'faq' && <FAQPanel />}
            {activeFeedTab === 'uptime' && <UptimePanel />}
          </div>
        </div>
      )}
    </div>
  )
}
