import { useEffect, useState } from 'react'
import type { SessionInfo } from '@zomfy/protocol'

// docs/specs/composer-waiting-glow.md, "The glow ends with the agent's prompt cache": a thread glows
// only while the agent's cache is warm. The views wake once, at the soonest expiry they show.

type Warmth = Pick<SessionInfo, 'cacheWarmUntil'>

/** Whether the session's prompt cache is still warm; one before its first turn ended, or mid-turn (null), always is. */
export function cacheWarm(session: Warmth, now = Date.now()): boolean {
  const until = session.cacheWarmUntil
  return until === undefined || until === null || now < until
}

/** The soonest of `times` still ahead of `now`; null when none is. */
export function nextExpiry(times: readonly (number | null | undefined)[], now: number): number | null {
  let soonest: number | null = null
  for (const at of times) {
    if (typeof at === 'number' && at > now && (soonest === null || at < soonest)) soonest = at
  }
  return soonest
}

/**
 * The time, read again when the soonest of `times` passes, so a glow stops on time without a
 * ticking clock. Re-renders for other reasons read the time afresh too.
 */
export function useNowAtExpiry(times: readonly (number | null | undefined)[]): number {
  const [, wake] = useState(0)
  const now = Date.now()
  const next = nextExpiry(times, now)
  useEffect(() => {
    if (next === null) return
    // A little after the moment, so the render that follows sees it passed.
    const timer = setTimeout(() => wake((n) => n + 1), Math.max(0, next - Date.now()) + 50)
    return () => clearTimeout(timer)
  }, [next])
  return now
}
