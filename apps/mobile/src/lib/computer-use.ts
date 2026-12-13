// A chat's computer use as the phone shows it (docs/specs/mobile/catch-up-2026-12.md, change 10; the
// desktop's docs/specs/computer-use.md, "What the person sees"): a screen mark while the chat
// operates its window, and Stop beside the target's name. Picking the window stays on the desktop.
// No React Native imports, so it is tested with bun.

import type { ComputerUseActivity, SessionInfo } from '@zomfy/protocol'

/** What the chat's computer use is doing that the person should see: a call running, or a card waiting; null when idle. */
export function operating(info: Pick<SessionInfo, 'computerUse'> | null | undefined): Exclude<ComputerUseActivity, 'idle'> | null {
  const activity = info?.computerUse?.activity
  return activity === 'acting' || activity === 'asking' ? activity : null
}

/** The target window's name, as the desktop's chip shows it: its title, else its program. */
export function targetName(info: Pick<SessionInfo, 'computerUse'> | null | undefined): string | null {
  const target = info?.computerUse?.target
  if (!target) return null
  return target.title.trim() || target.app || null
}
