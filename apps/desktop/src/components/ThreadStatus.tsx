import { useEffect, useState } from 'react'
import { AlarmClock } from 'lucide-react'
import type { ThreadRecord } from '@/features/threads'
import { nextWakeUpAt } from '@zomfy/protocol'
import { t } from '@/i18n/i18n'
import { backgroundSummary, backgroundTasksLabel, wakeTime } from '@/lib/turn-phase'
import { AgentStateDot } from '@/components/AgentStateDot'

/**
 * The thread's state while its turn has ended and background work goes on: the Activity mark, what
 * runs, and an alarm clock with the time it wakes. No words: the mark is the state.
 */
export function BackgroundWorkStatus({ session }: { session: ThreadRecord }) {
  const tasks = backgroundTasksLabel(session)
  const at = nextWakeUpAt(session)
  return (
    <div className="bg-chat-canvas" data-thread-background-status title={backgroundSummary(session) || t('Background work running')}>
      <div className="mx-auto flex w-full max-w-(--chat-content-max-width) items-center gap-1.5 px-4 pt-1.5 text-xs text-chat-foreground-faint sm:px-5">
        <AgentStateDot state="monitoring" size="sm" title={null} />
        {tasks && <span className="min-w-0 truncate font-mono text-[11px]">{tasks}</span>}
        {at !== null && (
          <span className="inline-flex shrink-0 items-center gap-1 text-yellow-700 tabular-nums dark:text-yellow-400">
            <AlarmClock className="size-3" aria-hidden="true" />
            {wakeTime(at)}
          </span>
        )}
      </div>
    </div>
  )
}

export function WorkingStatus({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000))
  return (
    <div className="flex min-h-8 items-center gap-1 border-b border-border text-sm text-chat-foreground-faint tabular-nums select-none">
      <span>{t('Working for {seconds}s', { seconds })}</span>
    </div>
  )
}

/**
 * Where a chat's history goes while it is replayed from its host: the shape of a question and an
 * answer, so the pane is not blank and the history takes the place this held.
 */
export function TranscriptLoading() {
  return (
    <div data-native-chat-loading aria-busy="true" aria-label={t('Loading the thread…')} className="flex animate-pulse flex-col gap-3 py-4">
      <div className="ml-auto h-9 w-2/5 rounded-2xl bg-muted" />
      <div className="h-3 w-11/12 rounded bg-muted" />
      <div className="h-3 w-4/5 rounded bg-muted" />
      <div className="h-3 w-3/5 rounded bg-muted" />
      <div className="mt-2 h-20 w-full rounded-lg bg-muted/70" />
      <div className="h-3 w-2/3 rounded bg-muted" />
    </div>
  )
}
