// Whether the open chat follows what grows at its end (docs/specs/fast-switching-and-chat-bottom.md,
// docs/specs/mobile/catch-up-2026-12.md change 2): it follows while the person is within a few px of
// the end, and stops only when they scroll up. A scroll event the list fires on its own (a jump to
// the end that lands before layout settles, a clamp when content shrinks) never moves the offset up
// past where it was, so it never stops the following. No React Native imports, so it is tested with bun.

/** How far above the end still counts as reading the end, in px. */
export const FOLLOW_SLACK = 24

export interface FollowState {
  following: boolean
  offset: number
}

export const startFollowing = (): FollowState => ({ following: true, offset: 0 })

/** The state after a scroll event: `offset` from the top, `distance` from the end. */
export function afterScroll(state: FollowState, offset: number, distance: number): FollowState {
  if (distance <= FOLLOW_SLACK) return { following: true, offset }
  if (offset < state.offset - 1) return { following: false, offset }
  return { following: state.following, offset }
}
