// The threads feature's requests to their hosts (plan step L16, decision D8): what a thread asks of its
// daemon, and the writes to the thread itself that go with it. Reactions across features (a status
// change reported, the front tab moving, terminals closing with a thread) are app/thread-actions'.

import { HARNESS_METHODS } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'

/** Tells the thread's host to close it; the window has already let it go. */
export function requestCloseThread(sessionId: string, hostId: string): void {
  void harnessRequest(HARNESS_METHODS.sessionClose, { sessionId }, hostId).catch(() => undefined)
}
