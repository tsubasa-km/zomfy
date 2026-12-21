import { floatingFolderId, getState, inWindowTabs, isFloating, type StoreState } from '@/session-store'
import { FLOATING_TABS, WINDOW_ID, WINDOW_TABS } from '@/lib/window-role'

// Which tab layout a workspace's tabs live in (plan leaves W3a and W4, docs/refactor/plan/project-panes.md):
// this window's. The main window keeps one layout (WINDOW_TABS) for the tabs of every folder shown there; a
// pane window keeps its own, under its id; the floating panel keeps one (FLOATING_TABS) for every host's
// floating folder. The tab layout store's actions take this key; a layout key passed in comes back.

/** The key of this window's own layout: the main window's, or a pane window's id. */
export const THIS_WINDOW: string = WINDOW_ID ?? WINDOW_TABS

/** Whether a layout key is a pane window's (docs/specs/open-in-new-window.md). */
export const isPaneWindowKey = (key: string): boolean => key.startsWith('pane-')

/** Whether a layout holds project panes: the main window's or a pane window's. */
export const holdsProjectPanes = (key: string): boolean => key === WINDOW_TABS || isPaneWindowKey(key)

/**
 * Whether a layout splits: a window's project panes do; the floating panel is one pane that does not split (docs/specs/project-panes.md, "The floating panel"; plan leaf W6).
 */
export const layoutSplits = (key: string): boolean => holdsProjectPanes(key)

/**
 * Whether a tab of the layout `keyOrFolder` can open in a new window (or move to another one): a window's project
 * panes' tabs can; the floating panel's cannot, as the tab would stay in the panel too (docs/specs/open-in-new-window.md,
 * decided by the person 2026-12-15).
 */
export const tabsOpenInNewWindow = (keyOrFolder: string): boolean => holdsProjectPanes(layoutKeyOf(keyOrFolder))

/**
 * The layout key a tab layout's caller names, given a layout key (it comes back) or a folder (the layout its
 * tabs live in: this window's, or the floating panel's for any host's floating folder).
 */
export function layoutKeyOf(keyOrFolder: string): string {
  if (WINDOW_ID) return WINDOW_ID
  if (keyOrFolder === FLOATING_TABS || isFloating(keyOrFolder)) return FLOATING_TABS
  return keyOrFolder === WINDOW_TABS || inWindowTabs(keyOrFolder) ? WINDOW_TABS : keyOrFolder
}

/**
 * Whether the layout `key` takes in the tabs of `folderId`: a pane window's, any folder's (its layout says
 * which); the main window's, those not in the floating panel; the floating panel's, every host's floating
 * folder's; a pop-out window's (the old way), its own folder's.
 */
export function layoutTakesFolder(key: string, folderId: string, s: StoreState = getState()): boolean {
  if (isPaneWindowKey(key)) return true
  if (key === WINDOW_TABS) return inWindowTabs(folderId, s)
  if (key === FLOATING_TABS) return isFloating(folderId, s)
  return folderId === key
}

/**
 * The folder a one-folder layout's tools act on (its `+`, its pages, its drawer) when no tab says otherwise:
 * the floating panel's is this computer's floating folder; a pop-out window's (the old way) is its own.
 */
export function ownFolderOf(key: string): string | null {
  return key === FLOATING_TABS ? floatingFolderId() : key
}
