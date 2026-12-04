import { useCallback, useEffect, useRef, useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'
import type { ContextUsage } from '@/stores/chat-store'
import type { HostId } from '@/features/projects'
import { useUsageLimits } from '@/stores/usage-limits-store'
import { requestDrawer } from '@/stores/drawer-request-store'
import { ProviderLimits } from '@/components/right-sidebar/session-panel/UsageLimitsSection'
import { signInToClaude } from '@/chat-actions'
import { Loader2, PanelRight, Shrink } from 'lucide-react'
import type { ThreadRecord } from '@/features/threads'
import { useCompact } from './use-compact'
import { t } from '@/i18n/i18n'

// Ported from Orca's NativeChatContextUsageRing and native-chat-context-usage-summary.

const RING_SIZE = 16
const RING_STROKE = 2
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS
/** Past this the window is nearly spent; the ring turns destructive to say so. */
const CRITICAL_PERCENTAGE = 90
const HOVER_OPEN_DELAY_MS = 150
const HOVER_CLOSE_DELAY_MS = 100

/** `18.6k`, `981.4k`, `1M`: capital M, since a lowercase one reads as minutes. */
export function formatContextTokenCount(tokens: number): string {
  const safe = Math.max(0, tokens)
  if (Math.round(safe / 100) >= 10_000) return `${trimZero((safe / 1_000_000).toFixed(1))}M`
  if (safe >= 1_000) return `${trimZero((safe / 1_000).toFixed(1))}k`
  return String(Math.round(safe))
}

function trimZero(value: string): string {
  return value.endsWith('.0') ? value.slice(0, -2) : value
}

function rowPercentage(tokens: number, windowTokens: number): number {
  return windowTokens > 0 ? Math.round((tokens / windowTokens) * 1000) / 10 : 0
}

/** Card open state where only mouse hover waits; any explicit change drops a pending hover. */
function useContextCardOpen() {
  const [open, setOpenState] = useState(false)
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null)
  const drop = useCallback(() => {
    if (pending.current) clearTimeout(pending.current)
    pending.current = null
  }, [])
  useEffect(() => drop, [drop])
  const setOpen = useCallback(
    (next: boolean) => {
      drop()
      setOpenState(next)
    },
    [drop]
  )
  const setOpenAfterHover = useCallback(
    (next: boolean) => {
      drop()
      pending.current = setTimeout(() => setOpen(next), next ? HOVER_OPEN_DELAY_MS : HOVER_CLOSE_DELAY_MS)
    },
    [drop, setOpen]
  )
  return { open, setOpen, setOpenAfterHover }
}

/** Where the chat runs, for the account's usage limits and the Session panel link. */
export interface ContextRingChat {
  hostId: HostId
  sessionId: string
  workspaceId: string
}

/**
 * The account's usage limits under the context numbers, as the Session panel shows them. Mounted
 * only while the card is open, so a closed ring asks for nothing.
 */
function ContextCardUsageLimits({ chat, onOpenPanel }: { chat: ContextRingChat; onOpenPanel: () => void }) {
  const limits = useUsageLimits(chat.hostId, chat.sessionId)
  return (
    <div className="mt-3 border-t border-border pt-3 text-xs" data-context-usage-limits>
      <div className="mb-2 font-medium text-foreground">{t('Usage limits')}</div>
      <div className="space-y-3">
        {limits.providers.map((provider) => (
          <ProviderLimits key={provider.provider} provider={provider} onSignIn={() => void signInToClaude(chat.sessionId)} />
        ))}
        {limits.providers.length === 0 && (
          <p className="text-muted-foreground">{limits.loading ? t('Reading the limits…') : (limits.error ?? t('No limits to show.'))}</p>
        )}
      </div>
      <button
        type="button"
        className="mt-3 flex items-center gap-1 text-xs text-muted-foreground outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        onMouseDown={(event) => event.preventDefault()}
        onClick={onOpenPanel}
        data-context-open-session-panel
      >
        <PanelRight className="size-3" />
        {t('Open the Session panel')}
      </button>
    </div>
  )
}

/** Compacts the conversation from the context card: the Session panel's Compact, at hand where the window fills up. */
function ContextCardCompact({ session }: { session: ThreadRecord }) {
  const compact = useCompact(session)
  return (
    <button
      type="button"
      disabled={compact.disabled}
      title={compact.title}
      onMouseDown={(event) => event.preventDefault()}
      onClick={compact.compact}
      data-context-compact={compact.state}
      className="flex h-6 shrink-0 items-center gap-1 rounded-md whitespace-nowrap border border-border px-2 text-[11px] text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
    >
      {compact.busy ? <Loader2 className="size-3 animate-spin" /> : <Shrink className="size-3" />}
      {compact.label}
    </button>
  )
}

/** Composer ring for context-window usage; hover, click, or Enter shows the breakdown, Compact and the account's limits. */
export function NativeChatContextUsageRing({ usage, chat, session }: { usage: ContextUsage; chat?: ContextRingChat; session?: ThreadRecord }) {
  const percentage = usage.size > 0 ? Math.round((usage.used / usage.size) * 100) : 0
  const filled = Math.min(Math.max(percentage, 0), 100)
  const critical = percentage >= CRITICAL_PERCENTAGE
  const used = formatContextTokenCount(usage.used)
  const window = formatContextTokenCount(usage.size)
  const label = t('Context {used} of {window} tokens, {percentage}% used', { used, window, percentage })
  const { open, setOpen, setOpenAfterHover } = useContextCardOpen()
  const rows = usage.categories
    // Free space and deferred tools are not what fills the window.
    .filter((row) => row.tokens > 0 && (row.kind === undefined || row.kind === 'used' || row.kind === 'buffer'))
    .map((row) => ({ ...row, percentage: rowPercentage(row.tokens, usage.size) }))
    .sort((a, b) => b.tokens - a.tokens)
  return (
    <div
      className="flex"
      onPointerEnter={(event) => event.pointerType === 'mouse' && setOpenAfterHover(true)}
      onPointerLeave={(event) => event.pointerType === 'mouse' && setOpenAfterHover(false)}
    >
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={label}
            aria-expanded={open}
            data-native-chat-context-usage={percentage}
            className={cn(
              'flex size-7 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring',
              critical && 'text-destructive'
            )}
            // A read-only readout: clicking it must not pull focus out of the composer.
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.preventDefault()
              setOpen(true)
            }}
          >
            <svg width={RING_SIZE} height={RING_SIZE} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`} aria-hidden className="-rotate-90">
              <circle cx={RING_SIZE / 2} cy={RING_SIZE / 2} r={RING_RADIUS} fill="none" stroke="currentColor" strokeWidth={RING_STROKE} className="opacity-25" />
              <circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_RADIUS}
                fill="none"
                stroke="currentColor"
                className={cn(!critical && 'text-highlight')}
                strokeWidth={RING_STROKE}
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={RING_CIRCUMFERENCE * (1 - filled / 100)}
              />
            </svg>
          </button>
        </PopoverTrigger>
        <PopoverContent
          aria-label={label}
          side="top"
          align="end"
          sideOffset={8}
          className="w-80 select-none"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <div className="p-4">
            <div className="flex items-center gap-2 text-sm">
              <span className="shrink-0 font-medium whitespace-nowrap text-foreground">{t('Context')}</span>
              <span className="mr-auto shrink-0 text-xs text-muted-foreground tabular-nums">
                {used}/{window}
              </span>
              {session ? <ContextCardCompact session={session} /> : null}
            </div>
            <Progress value={filled} aria-label={label} className="mt-2 h-1.5 bg-highlight/20" indicatorClassName={critical ? 'bg-destructive' : 'bg-highlight'} />
            {rows.length > 0 ? (
              <ul className="mt-3 space-y-1 text-xs">
                {rows.map((row, index) => (
                  <li key={`${index}:${row.name}`} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-foreground">{row.name}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">{row.percentage}%</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {usage.costUsd !== null ? (
              <p className="mt-3 text-xs text-muted-foreground tabular-nums">{t('Session cost ${cost}', { cost: usage.costUsd.toFixed(2) })}</p>
            ) : null}
            {usage.estimated ? <p className="mt-3 text-2xs text-muted-foreground">{t('Estimated from the last response.')}</p> : null}
            {chat ? (
              <ContextCardUsageLimits
                chat={chat}
                onOpenPanel={() => {
                  setOpen(false)
                  requestDrawer(chat.workspaceId, 'panel:agent', 'show')
                }}
              />
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
