import { getState, useStore } from '@/session-store'
import { getThread, placeOfThread, useThreads } from '@/features/threads'
import { useTabLayout } from '@/stores/tab-layout-store'
import { getBrowserTabs } from '@/stores/browser-tab-store'
import { getPanelTabs } from '@/stores/panel-tab-store'
import { THIS_WINDOW } from '@/lib/layout-key'
import { focusedPaneToolsFolder } from '@/app/pane-projects'
import { frontTabIdOf, frontTabOf, type FrontTab } from './front-tab-of'

// The window's front tab and the place for something new (plan leaf A4): the focused pane's front tab, as
// session-store keeps it for this window, and the focused pane's tools' folder (docs/specs/project-panes.md). Neither reads a
// front workspace of the window.

export type { FrontTab }

/** The folder of a tab of the window, by id: a thread's, a terminal's, an editor, browser or panel tab's. */
function folderOfTab(tabId: string): string | null {
  const thread = getThread(tabId)
  if (thread) return placeOfThread(thread).folderId
  const s = getState()
  return (
    s.terminals.find((x) => x.id === tabId)?.workspaceId ??
    s.editorTabs.find((x) => x.id === tabId)?.workspaceId ??
    getBrowserTabs().find((x) => x.id === tabId)?.workspaceId ??
    getPanelTabs().find((x) => x.id === tabId)?.workspaceId ??
    null
  )
}

/** What is on screen: the tab in front and its folder. */
export function frontTab(): FrontTab {
  return frontTabOf(frontTabIdOf(getState().activeSessionByWorkspace, THIS_WINDOW), folderOfTab)
}

/** The id of the tab in front, as a hook; it redraws only when that tab changes. */
export function useFrontTabId(): string | null {
  return useStore((s) => frontTabIdOf(s.activeSessionByWorkspace, THIS_WINDOW))
}

/**
 * `read` as a hook that redraws when its answer changes: it subscribes to each store the answers here read
 * (the window's layout, session-store, the threads) and keeps the answer only while it is the same.
 */
function useFromStores(read: () => string | null): string | null {
  useTabLayout(read)
  useStore(read)
  useThreads(read)
  return read()
}

/** frontTab as a hook; it redraws only when the tab or its folder changes. */
export function useFrontTab(): FrontTab {
  const tabId = useFrontTabId()
  const folderId = useFromStores(() => frontTabOf(tabId, folderOfTab).folderId)
  return { tabId, folderId }
}

/** Where something new goes by default (a dialog's folder, a link's): the focused pane's tools' folder. */
export function placeForNew(): string | null {
  return focusedPaneToolsFolder()
}

/** placeForNew as a hook; it redraws when the focused pane, its tabs or their threads change. */
export function usePlaceForNew(): string | null {
  return useFromStores(focusedPaneToolsFolder)
}
