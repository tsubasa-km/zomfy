// What the window shows in front and where something new goes (plan leaf A2,
// docs/refactor/as-is/panes-and-windows.md, "The window's front workspace"), as pure functions of the
// window's focus as session-store keeps it. lib/front-tab.ts reads them from the store; leaf A4 answers
// them from the focused pane instead and the window's front workspace goes.

/** The part of the window's state these answer from. */
export interface WindowFocus {
  /** The folder of the tab in front (session-store's activeWorkspaceId); null with none, or the New thread tab. */
  activeWorkspaceId: string | null
  /** Each folder's tab last in front, and the window's own (`window`) for a tab of no folder. */
  activeSessionByWorkspace: Record<string, string>
}

export interface FrontTab {
  /** The tab in front; null with none. */
  tabId: string | null
  /** The folder it is in; null for a tab of no folder (the New thread tab) or none. */
  folderId: string | null
}

/** The window's key for its own front tab in activeSessionByWorkspace (stores/tab-layout-store's WINDOW_TABS). */
const WINDOW = 'window'

/** What is on screen: the tab in front and its folder. */
export function frontTabOf(focus: WindowFocus): FrontTab {
  const folderId = focus.activeWorkspaceId
  const tabId = folderId ? (focus.activeSessionByWorkspace[folderId] ?? null) : (focus.activeSessionByWorkspace[WINDOW] ?? null)
  return { tabId, folderId }
}

/** Where something new goes by default (a dialog's folder, a link's): today the folder on screen. */
export function placeForNewOf(focus: WindowFocus): string | null {
  return focus.activeWorkspaceId
}
