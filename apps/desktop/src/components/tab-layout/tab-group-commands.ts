import {
  closeGroupLayout,
  focusGroup as focusLayoutGroup,
  keepTab,
  layoutFor,
  moveTab,
  placeTab,
  setTabMeta,
  showChat,
  splitWithTab
} from '@/stores/tab-layout-store'
import { type SplitSide } from '@/stores/layout-tree'
import { allWorkspaces, getState, openEditorTab, openStartTab, START_TAB } from '@/session-store'
import { layoutKeyOf, layoutSplits } from '@/lib/layout-key'
import { getThreads } from '@/features/threads'
import { setStartProject } from '@/stores/sidebar-store'
import { latestProjectThread, type ProjectOnHost } from '@/lib/project-drop'
import { closeWorkspaceTabs, syncWorkspaceFocus, type WorkspaceTab } from './workspace-tab-model'
import type { TabDropTarget } from './tab-drag'

// Layout commands that also move the app-wide focused tab, so the two stores never disagree.

export function focusGroup(workspaceId: string, groupId: string): void {
  focusLayoutGroup(workspaceId, groupId)
  syncWorkspaceFocus(workspaceId)
}

export function splitTabTo(workspaceId: string, tabId: string, groupId: string, side: SplitSide): void {
  if (!layoutSplits(layoutKeyOf(workspaceId))) return
  splitWithTab(layoutKeyOf(workspaceId), tabId, groupId, side)
  syncWorkspaceFocus(workspaceId)
}

export function moveTabTo(workspaceId: string, tabId: string, groupId: string, index: number): void {
  moveTab(layoutKeyOf(workspaceId), tabId, groupId, index)
  syncWorkspaceFocus(workspaceId)
}

/**
 * Files dragged from the explorer onto a pane, as onto an editor group in VS Code: dropped on the
 * tab row they open at that place, on the pane's edge in a new split beside it, elsewhere at the end
 * of that pane's tabs. A file already open moves there. Tabs opened this way are kept, not previews.
 */
export function openFilesAt(layoutWorkspaceId: string, fileWorkspaceId: string, paths: string[], target: TabDropTarget): void {
  placeTabsAt(layoutWorkspaceId, target, (path) => {
    openEditorTab({ workspaceId: fileWorkspaceId, kind: 'file', path, staged: false })
    return getState().editorTabs.find((t) => t.workspaceId === fileWorkspaceId && t.kind === 'file' && t.path === path && !t.staged)?.id ?? null
  }, paths)
}

/** A thread dragged from the left sidebar onto a pane: its tab opens there as a file's does. */
export function openChatAt(layoutWorkspaceId: string, sessionId: string, target: TabDropTarget): void {
  placeTabsAt(layoutWorkspaceId, target, (id) => {
    showChat(id)
    return id
  }, [sessionId])
}

/**
 * A project card dragged from the left sidebar onto a pane (docs/specs/project-drag-to-panes.md):
 * its most recent thread opens there as a dragged thread would, or, with none, the New thread
 * screen with the project picked.
 */
export function openProjectAt(layoutWorkspaceId: string, members: ProjectOnHost[], target: TabDropTarget): void {
  const chat = latestProjectThread(getThreads(), allWorkspaces(), members)
  if (chat) return openChatAt(layoutWorkspaceId, chat.id, target)
  const [first] = members
  if (!first) return
  placeTabsAt(layoutWorkspaceId, target, () => {
    setStartProject(`${first.hostId}:${first.projectId}`)
    openStartTab(null)
    return START_TAB
  }, [START_TAB])
}

/** A drawer's tab dragged onto a pane leaves the drawer for the place the drop says. */
export function openDrawerTabAt(layoutWorkspaceId: string, tabId: string, target: TabDropTarget): void {
  placeTabsAt(layoutWorkspaceId, target, (id) => {
    setTabMeta(id, { drawer: undefined, drawerRank: undefined })
    return id
  }, [tabId])
}

/** Puts the tabs `open` gives for `items` where a drop on a pane says, the first one splitting. */
function placeTabsAt<T>(layoutWorkspaceId: string, target: TabDropTarget, open: (item: T) => string | null, items: T[]): void {
  if (target.kind === 'none') return
  let groupId = target.groupId
  let index = target.kind === 'insert' ? target.index : Number.MAX_SAFE_INTEGER
  for (const [i, item] of items.entries()) {
    const tabId = open(item)
    if (!tabId) continue
    keepTab(tabId)
    placeTab(layoutKeyOf(layoutWorkspaceId), tabId, groupId, index)
    if (target.kind === 'split' && i === 0 && layoutSplits(layoutKeyOf(layoutWorkspaceId))) {
      splitWithTab(layoutKeyOf(layoutWorkspaceId), tabId, groupId, target.side)
      // The rest follow the first into the new pane.
      groupId = layoutFor(layoutKeyOf(layoutWorkspaceId)).focusedGroupId
    }
    if (index !== Number.MAX_SAFE_INTEGER) index += 1
  }
  syncWorkspaceFocus(layoutWorkspaceId)
}

/** Orca's "Close split pane": the pane's tabs close with it. */
export function closeGroup(workspaceId: string, groupId: string, groupTabs: WorkspaceTab[]): void {
  if (groupTabs.length > 0 && !closeWorkspaceTabs(workspaceId, groupTabs)) return
  closeGroupLayout(layoutKeyOf(workspaceId), groupId)
  syncWorkspaceFocus(workspaceId)
}
