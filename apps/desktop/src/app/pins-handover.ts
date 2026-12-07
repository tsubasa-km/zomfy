// Tells each thread's host of the pins this window kept before hosts did, once
// (shared/persistence/pins-handover.ts). A host not connected yet is told when it is.

import { getThread, requestPinned, subscribeThreads } from '@/features/threads'
import { pinsWaiting, setPinsWaiting } from '@/shared/persistence/pins-handover'

export function startPinsHandover(): void {
  if (pinsWaiting().length === 0) return
  let sending = false
  const send = async (): Promise<void> => {
    if (sending) return
    sending = true
    const left: string[] = []
    // In order: the order they are pinned in is the order they show in.
    for (const id of pinsWaiting()) if (!getThread(id) || !(await requestPinned(id, true).then(() => true, () => false))) left.push(id)
    setPinsWaiting(left)
    if (left.length === 0) stop()
    sending = false
  }
  const stop = subscribeThreads(() => void send())
  void send()
}
