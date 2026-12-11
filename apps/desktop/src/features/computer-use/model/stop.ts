import { toast } from 'sonner'
import { getThreads } from '@/features/threads'
import { t } from '@/i18n/i18n'
import { requestStop } from '../api/computer-use'
import { operatingThreads } from './selectors'

// Stop (docs/specs/computer-use.md, "What the person sees"): one chat's running call, its cards and
// its turn, or every operating chat's on every host.

export function stopChat(hostId: string, sessionId: string): void {
  void requestStop(hostId, sessionId).catch(() => toast.error(t("Couldn't stop computer use")))
}

export function stopAllComputerUse(): void {
  const hosts = new Set(operatingThreads(getThreads()).map((thread) => thread.hostId))
  for (const hostId of hosts) void requestStop(hostId).catch(() => toast.error(t("Couldn't stop computer use")))
}
