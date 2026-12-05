import { floatingWorkspaceId } from '@/session-store'
import { LOCAL_HOST } from '@/daemon/hosts'
import { selectSession } from '@/app/thread-navigation'
import { getThreads, createSession, placeOfThread } from '@/features/threads'

/**
 * Focuses the Manager chat, starting one on first use. It lives in this computer's floating
 * workspace (no project of its own) and reaches every host through this window.
 */
export async function openManager(): Promise<boolean> {
  const floating = floatingWorkspaceId()
  if (!floating) return false
  const existing = getThreads().find((s) => s.role === 'manager' && placeOfThread(s).hostId === LOCAL_HOST)
  const id = existing?.id ?? (await createSession(floating, undefined, { hostId: LOCAL_HOST, role: 'manager' }))
  selectSession(id)
  return true
}
