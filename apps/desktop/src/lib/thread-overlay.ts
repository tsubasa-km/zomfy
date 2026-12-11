import type { ThreadRecord } from '@/features/threads'

/**
 * What this window changed on a thread before its host confirmed it (decision D1 of the threads-store
 * plan): a rename, archiving, pinning, composer or agent options, having seen it. Kept apart from the host's
 * record and shown over it until the host reports the thread again, which states every field.
 */
export type ThreadOverlay = Partial<Pick<ThreadRecord, 'title' | 'archived' | 'pinnedAt' | 'options' | 'agentState' | 'seenAt'>>

/** A thread as shown: its record with the window's unconfirmed changes over it. */
export function withOverlay<T extends ThreadRecord>(record: T, overlay: ThreadOverlay | undefined): T {
  return overlay ? { ...record, ...overlay } : record
}

/** The host reported these threads: their overlays go. The same object when none had one. */
export function afterReported(
  overlays: Readonly<Record<string, ThreadOverlay>>,
  reported: readonly { id: string }[]
): Readonly<Record<string, ThreadOverlay>> {
  if (!reported.some((r) => r.id in overlays)) return overlays
  const ids = new Set(reported.map((r) => r.id))
  return Object.fromEntries(Object.entries(overlays).filter(([id]) => !ids.has(id)))
}
