import { inWindowTabs } from '@/session-store'
import { WINDOW_ID, WINDOW_TABS } from '@/lib/window-role'

// Which tab layout a workspace's tabs live in (plan leaves W3a and W4, docs/refactor/plan/project-panes.md):
// this window's. The main window keeps one layout (WINDOW_TABS) for the tabs of every folder shown there; a
// pane window keeps its own, under its id; the floating panel keeps its folder's. The tab layout store's
// actions take this key; a layout key passed in comes back.

/** The key of this window's own layout: the main window's, or a pane window's id. */
export const THIS_WINDOW: string = WINDOW_ID ?? WINDOW_TABS

/** Whether a layout key is a pane window's (docs/specs/open-in-new-window.md). */
export const isPaneWindowKey = (key: string): boolean => key.startsWith('pane-')

/** Whether a layout holds project panes: the main window's or a pane window's. */
export const holdsProjectPanes = (key: string): boolean => key === WINDOW_TABS || isPaneWindowKey(key)

/**
 * Whether a layout splits: a window's project panes do; the floating panel, the one layout keyed by its folder,
 * is one pane that does not split (docs/specs/project-panes.md, "The floating panel"; plan leaf W6).
 */
export const layoutSplits = (key: string): boolean => holdsProjectPanes(key)

/**
 * The layout key a tab layout's caller names, given a layout key (it comes back) or a folder (the layout its
 * tabs live in: this window's, or the floating panel's for its folder).
 */
export function layoutKeyOf(workspaceId: string): string {
  if (WINDOW_ID) return WINDOW_ID
  return workspaceId === WINDOW_TABS || inWindowTabs(workspaceId) ? WINDOW_TABS : workspaceId
}
