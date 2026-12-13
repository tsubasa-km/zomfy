// A chat stopped by its agent's usage limit, as the phone shows it (docs/specs/mobile/catch-up-2026-12.md,
// change 11; the desktop's NativeChatUsageLimitBanner and docs/specs/auto-resume-by-default.md): the
// time it resumes beside its row's mark, and in the chat a line saying when, with the switch that
// says whether the daemon resumes it by itself. No React Native imports, so it is tested with bun.

import type { AutoResumeState, SessionInfo, TurnEndMeta } from '@zomfy/protocol'
import type { Translate } from './i18n'
import type { TranscriptItem } from './transcript'

/** How the chat's last turn ended, when the notices at the end of its transcript say; null otherwise. */
export function latestTurnEnd(items: readonly TranscriptItem[]): TurnEndMeta | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!
    if (item.kind !== 'notice') return null
    if (item.turnEnd) return item.turnEnd
    if (item.severity === 'error') return null
  }
  return null
}

export type LimitStatus =
  | { kind: 'resuming-in'; ms: number }
  | { kind: 'retrying-in'; ms: number }
  | { kind: 'resuming' }
  | { kind: 'resets-at'; at: number; ms: number }
  | { kind: 'reset-passed' }
  | { kind: 'reset-unknown' }

export interface LimitView {
  /** The limit's reset from the turn that hit it; null when it gave none. */
  resetsAt: number | null
  autoResume: AutoResumeState | null
  status: LimitStatus
}

/** The chat's limit line while it is stopped by a usage limit or the daemon will resume it; null otherwise. */
export function limitView(info: Pick<SessionInfo, 'status' | 'autoResume'>, items: readonly TranscriptItem[], now = Date.now()): LimitView | null {
  if (info.status === 'working') return null
  const end = latestTurnEnd(items)
  const autoResume = info.autoResume ?? null
  if (end?.reason !== 'usage-limit' && !autoResume) return null
  const resetsAt = end?.reason === 'usage-limit' ? end.resetsAt : null
  const status: LimitStatus = autoResume
    ? autoResume.fireAt > now
      ? { kind: autoResume.resetKnown ? 'resuming-in' : 'retrying-in', ms: autoResume.fireAt - now }
      : { kind: 'resuming' }
    : resetsAt !== null
      ? resetsAt > now
        ? { kind: 'resets-at', at: resetsAt, ms: resetsAt - now }
        : { kind: 'reset-passed' }
      : { kind: 'reset-unknown' }
  return { resetsAt, autoResume, status }
}

/** "4:05", "2h 05m", "1d 3h": the desktop's countdown. */
export function countdown(ms: number, t: Translate): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const pad = (n: number) => String(n).padStart(2, '0')
  if (hours >= 24) return t('{d}d {h}h', { d: Math.floor(hours / 24), h: hours % 24 })
  return hours > 0 ? t('{h}h {m}m', { h: hours, m: pad(minutes) }) : `${minutes}:${pad(total % 60)}`
}

/** A time of day ("17:00"), with the date in front when it is not today. */
export function clock(at: number, now = Date.now()): string {
  const date = new Date(at)
  const time = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  return date.toDateString() === new Date(now).toDateString() ? time : `${date.toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })} ${time}`
}

/** The limit line's words, the desktop's. */
export function limitText(status: LimitStatus, agentName: string, t: Translate, now = Date.now()): string {
  switch (status.kind) {
    case 'resuming-in':
      return t('Resuming automatically in {time}', { time: countdown(status.ms, t) })
    case 'retrying-in':
      return t('Reset time unknown: trying again in {time} (every 15–60 min)', { time: countdown(status.ms, t) })
    case 'resuming':
      return t('Resuming…')
    case 'resets-at':
      return t('Resets at {clock} (in {time})', { clock: clock(status.at, now), time: countdown(status.ms, t) })
    case 'reset-passed':
      return t('The limit should have reset by now')
    case 'reset-unknown':
      return t('{agent} did not say when the limit resets', { agent: agentName })
  }
}

/**
 * The time a row shows beside its mark while the daemon will resume the chat: when it resumes, with
 * "~" in front when the limit gave no reset and the daemon is only trying again then. Null otherwise.
 */
export function resumeValue(info: Pick<SessionInfo, 'autoResume'>, now = Date.now()): string | null {
  const state = info.autoResume
  if (!state) return null
  return `${state.resetKnown ? '' : '~'}${clock(state.fireAt, now)}`
}
