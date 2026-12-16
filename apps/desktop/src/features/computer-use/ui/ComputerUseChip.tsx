import { useState } from 'react'
import { Crosshair, Monitor, Square } from 'lucide-react'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'
import { useChatComputerUse } from '../model/selectors'
import { stopChat } from '../model/stop'
import { WindowPicker } from './WindowPicker'

// A chat's computer use above its composer (docs/specs/computer-use.md, "What the person sees"): a
// dashed screen while the chat has it off, the target's title once a window is picked, filled solid
// while the chat has the whole screen, a blue glow
// while a call runs and the question colour while a card waits, with Stop beside it then. It opens
// the window picker. Absent where the host does not allow it or the project has it off.

type ChipState = 'off' | 'empty' | 'target' | 'whole' | 'acting' | 'asking'

export function ComputerUseChip({ sessionId }: { sessionId: string }) {
  const view = useChatComputerUse(sessionId)
  const [open, setOpen] = useState(false)
  if (!view || !view.hostReady || view.mode === 'off') return null
  const target = view.chat.target ?? null
  const whole = view.on && view.chat.wholeScreen === true
  const state: ChipState = !view.on ? 'off' : view.activity !== 'idle' ? view.activity : whole ? 'whole' : target ? 'target' : 'empty'
  const driverMissing = view.host !== null && view.host.driver.state !== 'installed' && view.host.driver.state !== 'path'
  const busy = state === 'acting' || state === 'asking'
  const name = whole ? t('Whole screen') : target ? target.title || target.app : null
  return (
    <span className="inline-flex min-w-0 items-center gap-1" data-computer-use={state} data-whole-screen={whole || undefined}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t('Computer use')}
        title={whole ? t('Whole screen') : target ? `${target.app} · ${target.title}` : t('Computer use')}
        className={cn(
          'inline-flex h-6 max-w-56 min-w-0 items-center gap-1.5 rounded-full border px-2 text-xs transition-[color,background-color,border-color,box-shadow]',
          state === 'off' && 'border-dashed border-border text-muted-foreground/70 hover:text-foreground',
          state === 'empty' && 'border-sky-500/60 text-foreground hover:bg-sky-500/10',
          state === 'target' && 'border-sky-500/50 bg-sky-500/10 text-foreground hover:bg-sky-500/15',
          state === 'whole' && 'border-sky-700 bg-sky-700 text-white hover:bg-sky-600',
          state === 'acting' && (whole ? 'border-sky-700 bg-sky-700 text-white' : 'border-sky-500 bg-sky-500/15 text-foreground'),
          state === 'acting' && 'shadow-[0_0_0_3px_rgb(14_165_233/0.25)] motion-safe:animate-pulse',
          state === 'asking' && 'border-agent-question bg-agent-question/15 text-agent-question-text shadow-[0_0_0_3px] shadow-agent-question/25'
        )}
      >
        <Monitor className="size-3.5 shrink-0" aria-hidden="true" />
        {state === 'empty' && <Crosshair className="size-3 shrink-0 text-sky-600 dark:text-sky-400" aria-hidden="true" />}
        {view.on && name && <span className="truncate">{name}</span>}
      </button>
      {busy && (
        <button
          type="button"
          onClick={() => stopChat(view.hostId, sessionId)}
          aria-label={t('Stop computer use')}
          title={t('Stop computer use')}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-border text-foreground hover:border-destructive hover:text-destructive"
          data-computer-use-stop
        >
          <Square className="size-2.5 fill-current" aria-hidden="true" />
        </button>
      )}
      {driverMissing && view.on && <span className="truncate text-xs text-destructive">{t('Cua Driver is not installed on this host')}</span>}
      <WindowPicker open={open} onOpenChange={setOpen} sessionId={sessionId} view={view} />
    </span>
  )
}
