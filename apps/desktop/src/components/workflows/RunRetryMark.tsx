import { Hourglass } from 'lucide-react'
import { t } from '@/i18n/i18n'

/** "15:42" today, "12/3 15:42" on another day. */
function goesOnAt(at: number): string {
  const when = new Date(at)
  const time = when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return when.toDateString() === new Date().toDateString() ? time : `${when.toLocaleDateString([], { month: 'numeric', day: 'numeric' })} ${time}`
}

/** A run waiting to try a step again (docs/specs/workflows-recover.md): an hourglass and when, in place of its status. */
export function RunRetryMark({ at }: { at: number }) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1 text-status-warning tabular-nums" aria-label={t('Goes on at {time}', { time: goesOnAt(at) })} data-run-retry>
      <Hourglass className="size-3" />
      {goesOnAt(at)}
    </span>
  )
}
