// What the window shows in front (plan leaves A2 and A4, docs/refactor/as-is/panes-and-windows.md, "The
// window's front workspace"), as pure functions: the window's own front tab, which is its focused pane's
// (session-store keeps it under the window's layout key as the tab comes to the front, before the layout
// has redrawn), and the folder that tab is in. lib/front-tab.ts reads them from the stores.

export interface FrontTab {
  /** The tab in front; null with none. */
  tabId: string | null
  /** The folder it is in; null for a tab of no folder (the New thread tab, a browser tab of none) or none. */
  folderId: string | null
}

/** The id of the New thread tab (session-store's START_TAB), which belongs to no folder. */
const START = 'start'

/** The window's front tab (`frontByKey`: each layout key's or folder's front tab, `key`: the window's); null for none. */
export function frontTabIdOf(frontByKey: Readonly<Record<string, string>>, key: string): string | null {
  return frontByKey[key] || null
}

/** What is on screen: the tab in front and its folder (`folderOf`: the folder of a tab by id). */
export function frontTabOf(tabId: string | null, folderOf: (tabId: string) => string | null): FrontTab {
  return { tabId, folderId: tabId && tabId !== START ? folderOf(tabId) : null }
}
