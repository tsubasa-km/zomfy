// When the window replays a thread's transcript (plan step L16, decision D8): the first time its tab is
// shown, again on request (a rewind), and after a reconnect. The link (daemon-connection replaySession)
// collects the replay and publishes it; this module keeps which replays are under way or failed.

import { replaySession } from '@/daemon-connection'
import { getThread, getThreads, isTranscriptLoaded } from '../model'

const loading = new Map<string, Promise<void>>()
/** Sessions whose replay failed (the link dropped); a reconnect replays them again. */
const staleTranscripts = new Set<string>()

/** Replays a restored session's transcript the first time its tab is shown. */
export function ensureSessionLoaded(sessionId: string): Promise<void> {
  const session = getThread(sessionId)
  if (!session || isTranscriptLoaded(sessionId)) return Promise.resolve()
  return loading.get(sessionId) ?? loadTranscript(sessionId)
}

/** Replays the transcript again (a rewind, a reconnect), swapping it in once it has all arrived. */
export function reloadSessionTranscript(sessionId: string): Promise<void> {
  const pending = loading.get(sessionId)
  // A replay already under way may predate the change; a fresh one follows it.
  return pending ? pending.catch(() => undefined).then(() => loadTranscript(sessionId)) : loadTranscript(sessionId)
}

/** After a reconnect: whatever happened while the link was down reached no window, so replay again. */
export function resyncTranscripts(hostId: string): void {
  for (const s of getThreads()) {
    if (s.hostId === hostId && (isTranscriptLoaded(s.id) || staleTranscripts.has(s.id))) void reloadSessionTranscript(s.id).catch(() => undefined)
  }
}

function loadTranscript(sessionId: string): Promise<void> {
  const session = getThread(sessionId)
  if (!session) return Promise.resolve()
  const pending = replaySession(session.hostId, sessionId, session.cwd)
    .then(
      () => {
        staleTranscripts.delete(sessionId)
      },
      (error: unknown) => {
        // A partial replay would show a transcript with holes; keep what was shown until a full one.
        staleTranscripts.add(sessionId)
        throw error
      }
    )
    .finally(() => {
      if (loading.get(sessionId) === pending) loading.delete(sessionId)
    })
  loading.set(sessionId, pending)
  return pending
}
