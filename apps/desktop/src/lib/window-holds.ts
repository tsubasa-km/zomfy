import { useMemo } from 'react'
import { isPaneWindowKey } from '@/lib/layout-key'
import { adoptsNewTabs, usePaneWindows } from '@/stores/pane-windows-store'
import { START_TAB } from '@/session-store'
import { useTabLayout, WINDOW_TABS, type WorkspaceLayout } from '@/stores/tab-layout-store'

// Which window holds which tab (docs/specs/open-in-new-window.md; plan leaf W4): a tab placed in a window's
// layout is that window's; a new one no window holds yet goes to the focused window, else the main window
// (decided 2026-12-06).

/**
 * Whether a tab is the window `key`'s, for the main window and pane windows: placed in its layout (a pane
 * window's over the main window's if both have it), or placed in no window's while this window takes new
 * tabs. Other layouts (a pop-out the old way, the floating panel) hold their folder's tabs: every tab passes.
 */
export function windowHolds(key: string, layouts: Readonly<Record<string, WorkspaceLayout>>, adopts: boolean): (tab: { id: string }) => boolean {
  if (key !== WINDOW_TABS && !isPaneWindowKey(key)) return () => true
  const owner = new Map<string, string>()
  for (const [layoutKey, layout] of Object.entries(layouts)) {
    if (layoutKey !== WINDOW_TABS && !isPaneWindowKey(layoutKey)) continue
    for (const group of Object.values(layout.groups)) for (const id of group.tabOrder) if (!owner.has(id) || isPaneWindowKey(layoutKey)) owner.set(id, layoutKey)
  }
  return (tab) => {
    // The New thread tab is the main window's (one per pane: plan leaf P10).
    if (tab.id === START_TAB) return key === WINDOW_TABS
    const holder = owner.get(tab.id)
    return holder === undefined ? adopts : holder === key
  }
}

/** windowHolds for the window `key`, kept while the layouts and the focus do. */
export function useWindowHolds(key: string): (tab: { id: string }) => boolean {
  const layouts = useTabLayout((s) => s.layouts)
  const adopts = usePaneWindows((s) => adoptsNewTabs(s, key, WINDOW_TABS))
  return useMemo(() => windowHolds(key, layouts, adopts), [key, layouts, adopts])
}
