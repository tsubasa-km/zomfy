// Pins were this window's own, kept with the sidebar's view; the hosts keep them now
// (docs/specs/archive-finished-helpers.md). The old ones move once to a key of their own, where they wait
// until each thread's host has been told (app/pins-handover.ts).

import { readStored, removeStored, writeStored } from './index'

const SIDEBAR = 'zomfy.sidebar.v1'
const WAITING = 'zomfy.pins-handover'

export function movePins(): void {
  const { pinnedChats, ...view } = readStored<Record<string, unknown>>(SIDEBAR, {})
  if (!Array.isArray(pinnedChats)) return
  if (pinnedChats.length > 0) writeStored(WAITING, pinnedChats)
  writeStored(SIDEBAR, view)
}

/** Pinned threads whose hosts have still to be told, in the order they were pinned. */
export const pinsWaiting = (): string[] => readStored<string[]>(WAITING, [])

export function setPinsWaiting(ids: string[]): void {
  if (ids.length > 0) writeStored(WAITING, ids)
  else removeStored(WAITING)
}
