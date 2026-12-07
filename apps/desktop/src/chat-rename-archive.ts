import { layoutKeyOf } from "@/lib/layout-key";
import { toast } from 'sonner'
import { getThread, overlayThread, placeOfThread, requestArchived, requestPinned, requestRename } from '@/features/threads'
import { hideChats, removeTabsFromLayout, showChat } from '@/features/layout'
import { selectLayoutTab } from '@/components/tab-layout/tab-model'
import { t } from '@/i18n/i18n'

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Renames a chat on its daemon, shown at once and reverted if the daemon refuses. */
export async function renameChat(sessionId: string, title: string): Promise<'ok' | 'failed'> {
  const before = getThread(sessionId)
  const next = title.replace(/\s+/g, ' ').trim()
  if (!before || !next) return 'failed'
  if (next === before.title) return 'ok'
  overlayThread(sessionId, { title: next })
  try {
    await requestRename(sessionId, next)
    return 'ok'
  } catch (error) {
    overlayThread(sessionId, { title: before.title })
    toast.error(t("Couldn't rename the thread"), { description: describe(error) })
    return 'failed'
  }
}

/** Archiving takes the chat out of the sidebar and closes its tab; the chat and its transcript stay. */
export async function setChatArchived(sessionId: string, archived: boolean): Promise<void> {
  const before = getThread(sessionId)
  if (!before || Boolean(before.archived) === archived) return
  overlayThread(sessionId, { archived })
  if (archived) {
    const { folderId } = placeOfThread(before)
    const next = removeTabsFromLayout(layoutKeyOf(folderId), [sessionId])
    hideChats([sessionId])
    selectLayoutTab(next, folderId)
  }
  try {
    await requestArchived(sessionId, archived)
  } catch (error) {
    overlayThread(sessionId, { archived: before.archived })
    if (archived) showChat(sessionId)
    toast.error(archived ? t("Couldn't archive the thread") : t("Couldn't unarchive the thread"), { description: describe(error) })
  }
}

/** Keeps a thread at the top of its card, below those pinned before it, or lets it go. */
export async function setChatPinned(sessionId: string, pinned: boolean): Promise<void> {
  const before = getThread(sessionId)
  if (!before || Boolean(before.pinnedAt) === pinned) return
  overlayThread(sessionId, { pinnedAt: pinned ? Date.now() : null })
  try {
    await requestPinned(sessionId, pinned)
  } catch {
    // Its row goes back to how it was, which says so.
    overlayThread(sessionId, { pinnedAt: before.pinnedAt })
  }
}
