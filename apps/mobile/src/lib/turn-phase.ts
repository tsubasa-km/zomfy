import { nextWakeUpAt, turnPhase, type SessionInfo, type TurnPhase } from '@zomfy/protocol'
import type { Translate } from './i18n'

// docs/specs/turn-taking-states.md: the same five states as the desktop, for the thread list and the
// chat screen. A row shows the state's mark, not its name (docs/specs/ui-principles.md); the name is
// for screen readers. No React Native imports, so it is tested with bun.

export type { TurnPhase }

type PhaseFields = Parameters<typeof turnPhase>[0]

export function phaseOf(info: PhaseFields, now = Date.now()): TurnPhase {
  return turnPhase(info, now)
}

/** The state's name, for a screen reader; Quiet says nothing. */
export function phaseText(info: PhaseFields & Pick<SessionInfo, 'background'>, t: Translate, now = Date.now()): string | null {
  switch (phaseOf(info, now)) {
    case 'needs-answer':
      return info.status === 'error' ? t('Error') : t('Needs your answer')
    case 'working':
      return t('Working')
    case 'background': {
      if ((info.background?.tasks.length ?? 0) > 0) return t('Background work running')
      const at = nextWakeUpAt(info)
      return at === null
        ? t('Background work running')
        : t('Wakes {time}', { time: new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) })
    }
    case 'your-turn':
      return t('Your turn')
    case 'quiet':
      return null
  }
}

/** A phase's name with nothing more known (a thread lifted by a helper under it); Quiet says nothing. */
export function phaseTextOf(phase: TurnPhase, t: Translate): string | null {
  switch (phase) {
    case 'needs-answer':
      return t('Needs your answer')
    case 'working':
      return t('Working')
    case 'background':
      return t('Background work running')
    case 'your-turn':
      return t('Your turn')
    case 'quiet':
      return null
  }
}

/**
 * Whether showing the chat should tell its host it was seen: it is the person's turn and the host has
 * not heard they looked since (the desktop's noteChatSeen; docs/specs/turn-taking-states.md).
 */
export function needsMarkSeen(info: Pick<SessionInfo, 'yourTurnSince' | 'seenAt'>): boolean {
  const since = info.yourTurnSince
  return since != null && !(info.seenAt != null && info.seenAt >= since)
}

/** "1:05", "12:00", "1:02:03": a running turn's elapsed time. */
export function elapsedText(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

/**
 * The line at the end of an open chat while it is not the person's turn: a running turn's elapsed
 * time, or what runs in the background (its first task, else when it wakes); null otherwise.
 */
export function workingLine(
  info: PhaseFields & Pick<SessionInfo, 'background' | 'turnStartedAt'>,
  now = Date.now()
): { kind: 'working'; elapsed: string | null } | { kind: 'background'; task: string | null; wakesAt: number | null } | null {
  switch (phaseOf(info, now)) {
    case 'working':
      return { kind: 'working', elapsed: info.turnStartedAt ? elapsedText(now - info.turnStartedAt) : null }
    case 'background':
      return { kind: 'background', task: info.background?.tasks[0] ?? null, wakesAt: nextWakeUpAt(info) }
    default:
      return null
  }
}

/** The one value a row shows beside its mark: when background work wakes ("14:30"); else null. */
export function phaseValue(info: PhaseFields & Pick<SessionInfo, 'background'>, now = Date.now()): string | null {
  if (phaseOf(info, now) !== 'background' || (info.background?.tasks.length ?? 0) > 0) return null
  const at = nextWakeUpAt(info)
  return at === null ? null : new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
}
