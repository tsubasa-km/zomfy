import { inWindowTabs } from '@/session-store'
import { WINDOW_TABS } from '@/stores/tab-layout-store'

// Which tab layout a workspace's tabs live in (plan leaf W3a, docs/refactor/plan/project-panes.md): the
// main window's, or the workspace's own while it is a pop-out window or the floating panel. The tab layout
// store's actions take this key; a layout key passed in comes back as it is.

export function layoutKeyOf(workspaceId: string): string {
  return workspaceId === WINDOW_TABS || inWindowTabs(workspaceId) ? WINDOW_TABS : workspaceId
}
