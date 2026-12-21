import { useMemo } from 'react'
import { isPaneWindowKey } from '@/lib/layout-key'
import { adoptsNewTabs, usePaneWindows } from '@/stores/pane-windows-store'
import { useTabLayout, type WindowLayout } from '@/features/layout'
import { WINDOW_TABS } from '@/lib/window-role'
import { floatingFolderIdsKey, useStore } from '@/session-store'

// Which window holds which tab (docs/specs/open-in-new-window.md; plan leaf W4): a tab placed in a window's
// layout is that window's; a new one no window holds yet goes to the focused window, else the main window
// (decided 2026-12-06).

/**
 * Whether a tab is the window `key`'s, for the main window and pane windows: placed in its layout (a pane
 * window's over the main window's if both have it), or placed in no window's while this window takes new
 * tabs. A tab of a floating folder (`floating`, every host's) is the floating panel's: no window takes it in
 * as new, it is a window's only once placed in its layout. Other layouts (a pop-out the old way, the floating
 * panel) hold their folders' tabs: every tab passes.
 */
export function windowHolds(
  key: string,
  layouts: Readonly<Record<string, WindowLayout>>,
  adopts: boolean,
  floating: readonly string[]
): (tab: { id: string; folderId?: string | null }) => boolean {
  if (key !== WINDOW_TABS && !isPaneWindowKey(key)) return () => true
  const owner = new Map<string, string>()
  for (const [layoutKey, layout] of Object.entries(layouts)) {
    if (layoutKey !== WINDOW_TABS && !isPaneWindowKey(layoutKey)) continue
    for (const group of Object.values(layout.groups)) for (const id of group.tabOrder) if (!owner.has(id) || isPaneWindowKey(layoutKey)) owner.set(id, layoutKey)
  }
  return (tab) => {
    const holder = owner.get(tab.id)
    if (holder !== undefined) return holder === key
    return adopts && !floating.includes(tab.folderId ?? '')
  }
}

/**
 * Whether a pane of any window (the main one or a pane window) holds `tabId`, the pane `except` of the layout
 * `except.key` left out (a pane about to give its tabs up).
 */
export function heldInAnyWindow(layouts: Readonly<Record<string, WindowLayout>>, tabId: string, except?: { key: string; groupId: string }): boolean {
  return Object.entries(layouts).some(
    ([key, layout]) =>
      (key === WINDOW_TABS || isPaneWindowKey(key)) &&
      Object.values(layout.groups).some((group) => !(except && key === except.key && group.id === except.groupId) && group.tabOrder.includes(tabId))
  )
}

/** windowHolds for the window `key`, kept while the layouts, the focus and every host's floating folder do. */
export function useWindowHolds(key: string): (tab: { id: string; folderId?: string | null }) => boolean {
  const layouts = useTabLayout((s) => s.layouts)
  const adopts = usePaneWindows((s) => adoptsNewTabs(s, key, WINDOW_TABS))
  const floating = useStore((s) => floatingFolderIdsKey(s))
  return useMemo(() => windowHolds(key, layouts, adopts, floating.split(' ').filter(Boolean)), [key, layouts, adopts, floating])
}
