// What the window does when a host's own state changes (plan step L16a): the daemon link publishes on
// the typed bus (daemon/events.ts) and this coordinator applies it through app/host-reactions, which
// also prunes the threads of a forgotten host or a deleted worktree.

import { HARNESS_NOTIFICATIONS } from '@zomfy/protocol'
import { on } from '@/daemon/events'
import { forgetHost, setHarnessState } from '@/app/host-reactions'

/** Subscribes the window's hosts to the daemon link's events; returns the function that stops it. */
export function startHostEvents(): () => void {
  const stops = [
    on(HARNESS_NOTIFICATIONS.stateChanged, ({ hostId, harness }) => setHarnessState(hostId, harness)),
    on('host/forgotten', ({ hostId }) => forgetHost(hostId))
  ]
  return () => {
    for (const stop of stops) stop()
  }
}
