import type { WorkspaceTab } from './workspace-tab-model'

/**
 * How many chats a pane keeps mounted, the one in front included. Going back to one of these (a
 * tab of the same set, or a set brought back) shows it at once; mounting a long chat's transcript
 * again stalls the window for a few hundred milliseconds.
 */
export const KEPT_CHATS_PER_PANE = 5

/** Only chats are kept: terminals keep their xterm elsewhere, and other kinds are cheap to mount. */
function keepable(tab: WorkspaceTab): boolean {
  return tab.kind === 'chat'
}

/**
 * The chats a pane keeps mounted, most recently shown first: the tab in front (when it is a chat)
 * moves to the head, tabs no longer in the pane drop out, and the list keeps at most `limit`.
 * Returns `previous` itself when nothing changed, so it can sit in React state.
 */
export function keptChatIds(
  previous: readonly string[],
  activeId: string | null,
  tabs: readonly WorkspaceTab[],
  limit = KEPT_CHATS_PER_PANE
): readonly string[] {
  const present = new Set(tabs.filter(keepable).map((tab) => tab.id))
  const head = activeId !== null && present.has(activeId) ? [activeId] : []
  const next = [...head, ...previous.filter((id) => id !== activeId && present.has(id))].slice(0, limit)
  return next.length === previous.length && next.every((id, i) => id === previous[i]) ? previous : next
}

/**
 * The tabs whose bodies a pane renders: the one in front and the kept chats, in an order that
 * does not depend on which is in front. A body that moved among its siblings would be taken out of
 * the document and put back, which loses its scroll position and costs a layout.
 */
export function mountedTabs(tabs: readonly WorkspaceTab[], activeId: string | null, kept: readonly string[]): WorkspaceTab[] {
  const wanted = new Set(kept)
  if (activeId !== null) wanted.add(activeId)
  return tabs.filter((tab) => wanted.has(tab.id)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
}
