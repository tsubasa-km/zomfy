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
} from '@/features/layout'
import { type SplitSide } from '@/features/layout'
import { getState, openEditorTab } from '@/session-store'
import { startTabOf } from '@/app/start-tabs'
import { layoutKeyOf, layoutSplits } from '@/lib/layout-key'
import { getThreads } from '@/features/threads'
import { latestProjectThread, type ProjectOnHost } from '@/lib/project-drop'
import { closeTabs, syncFrontTab, type Tab } from './tab-model'
import type { TabDropTarget } from './tab-drag'

// Layout commands that also move the app-wide focused tab, so the two stores never disagree.

export function focusGroup(layoutKey: string, groupId: string): void {
  focusLayoutGroup(layoutKey, groupId)
  syncFrontTab(layoutKey)
}

export function splitTabTo(layoutKey: string, tabId: string, groupId: string, side: SplitSide): void {
  if (!layoutSplits(layoutKeyOf(layoutKey))) return
  splitWithTab(layoutKeyOf(layoutKey), tabId, groupId, side)
  syncFrontTab(layoutKey)
}

export function moveTabTo(layoutKey: string, tabId: string, groupId: string, index: number): void {
  moveTab(layoutKeyOf(layoutKey), tabId, groupId, index)
  syncFrontTab(layoutKey)
}

/**
 * Files dragged from the explorer onto a pane, as onto an editor group in VS Code: dropped on the
 * tab row they open at that place, on the pane's edge in a new split beside it, elsewhere at the end
 * of that pane's tabs. A file already open moves there. Tabs opened this way are kept, not previews.
 */
export function openFilesAt(layoutKey: string, fileWorkspaceId: string, paths: string[], target: TabDropTarget): void {
  placeTabsAt(layoutKey, target, (path) => {
    openEditorTab({ workspaceId: fileWorkspaceId, kind: 'file', path, staged: false })
    return getState().editorTabs.find((t) => t.workspaceId === fileWorkspaceId && t.kind === 'file' && t.path === path && !t.staged)?.id ?? null
  }, paths)
}

/** A thread dragged from the left sidebar onto a pane: its tab opens there as a file's does. */
export function openChatAt(layoutKey: string, sessionId: string, target: TabDropTarget): void {
  placeTabsAt(layoutKey, target, (id) => {
    showChat(id)
    return id
  }, [sessionId])
}

/**
 * A project card dragged from the left sidebar onto a pane (docs/specs/project-drag-to-panes.md):
 * its most recent thread opens there as a dragged thread would, or, with none, the New thread
 * screen with the project picked.
 */
export function openProjectAt(layoutKey: string, members: ProjectOnHost[], target: TabDropTarget): void {
  const chat = latestProjectThread(getThreads(), members)
  if (chat) return openChatAt(layoutKey, chat.id, target)
  const [first] = members
  if (!first) return
  const project = { hostId: first.hostId, projectId: first.projectId }
  placeTabsAt(layoutKey, target, () => startTabOf(target.kind === 'none' ? '' : target.groupId, { project }), [project])
}

/** A drawer's tab dragged onto a pane leaves the drawer for the place the drop says. */
export function openDrawerTabAt(layoutKey: string, tabId: string, target: TabDropTarget): void {
  placeTabsAt(layoutKey, target, (id) => {
    setTabMeta(id, { drawer: undefined, drawerRank: undefined })
    return id
  }, [tabId])
}

/** Puts the tabs `open` gives for `items` where a drop on a pane says, the first one splitting. */
function placeTabsAt<T>(layoutKey: string, target: TabDropTarget, open: (item: T) => string | null, items: T[]): void {
  if (target.kind === 'none') return
  let groupId = target.groupId
  let index = target.kind === 'insert' ? target.index : Number.MAX_SAFE_INTEGER
  for (const [i, item] of items.entries()) {
    const tabId = open(item)
    if (!tabId) continue
    keepTab(tabId)
    placeTab(layoutKeyOf(layoutKey), tabId, groupId, index)
    if (target.kind === 'split' && i === 0 && layoutSplits(layoutKeyOf(layoutKey))) {
      splitWithTab(layoutKeyOf(layoutKey), tabId, groupId, target.side)
      // The rest follow the first into the new pane.
      groupId = layoutFor(layoutKeyOf(layoutKey)).focusedGroupId
    }
    if (index !== Number.MAX_SAFE_INTEGER) index += 1
  }
  syncFrontTab(layoutKey)
}

/** Orca's "Close split pane": the pane's tabs close with it. */
export function closeGroup(layoutKey: string, groupId: string, groupTabs: Tab[]): void {
  if (groupTabs.length > 0 && !closeTabs(layoutKey, groupTabs)) return
  closeGroupLayout(layoutKeyOf(layoutKey), groupId)
  syncFrontTab(layoutKey)
}
