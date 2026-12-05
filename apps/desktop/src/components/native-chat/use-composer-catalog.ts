import { placeOfThread, type ThreadRecord } from '@/features/threads'
import { allWorkspaces, useStore } from '@/session-store'
import { useChatStore } from '@/stores/chat-store'

/**
 * What the composer offers for a chat: its workspace's catalog (commands, models), and models to fall
 * back on when this folder's probe found none.
 */
export function useComposerCatalog(session: ThreadRecord) {
  const { folderId, hostId } = placeOfThread(session)
  const catalog = useChatStore((s) => s.catalogs[folderId])
  // Models are the account's, not the folder's: when this folder's probe failed, another folder's list on the host serves.
  const hostWorkspaces = useStore((s) => allWorkspaces(s).filter((w) => w.hostId === hostId).map((w) => w.id).join(','))
  const fallbackModels = useChatStore(
    (s) =>
      hostWorkspaces
        .split(',')
        .map((id) => s.catalogs[id]?.value?.models)
        .find((m) => m && m.length > 0) ??
      Object.values(s.catalogs)
        .map((c) => c.value?.models)
        .find((m) => m && m.length > 0) ??
      null
  )
  return { catalog, fallbackModels }
}
