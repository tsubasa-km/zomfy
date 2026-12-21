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
import { type SplitMode, type SplitSide } from '@/features/layout'
import { getState, openEditorTab } from '@/session-store'
import { holdsProjectPanes, layoutKeyOf, layoutSplits } from '@/lib/layout-key'
import { dropProjectOnPane, dropThreadOnPane, splitPaneRight, switchPaneProject } from '@/app/pane-projects'
import type { ProjectRef } from '@/features/projects'
import { closeTabs, syncFrontTab, type Tab } from './tab-model'
import type { TabDropTarget } from './tab-drag'

// Layout commands that also move the app-wide focused tab, so the two stores never disagree.

export function focusGroup(layoutKey: string, groupId: string): void {
  focusLayoutGroup(layoutKey, groupId)
  syncFrontTab(layoutKey)
}

/**
 * Runs `split`; when it made a new pane, the focus moves there (docs/specs/project-panes.md, "The model"): its
 * tab, or none, is the one in front, and the keys leave what had them in the old pane.
 */
export function splitAndFocus(layoutKey: string, split: () => void): void {
  const focused = layoutFor(layoutKeyOf(layoutKey)).focusedGroupId
  split()
  if (layoutFor(layoutKeyOf(layoutKey)).focusedGroupId !== focused && document.activeElement instanceof HTMLElement) document.activeElement.blur()
  syncFrontTab(layoutKey)
}

export function splitTabTo(layoutKey: string, tabId: string, groupId: string, side: SplitSide, mode: SplitMode = 'auto'): void {
  if (!layoutSplits(layoutKeyOf(layoutKey))) return
  splitAndFocus(layoutKey, () => splitWithTab(layoutKeyOf(layoutKey), tabId, groupId, side, mode))
}

/** The header menu's `Split right`. */
export function splitProjectRight(layoutKey: string, groupId: string): void {
  splitAndFocus(layoutKey, () => splitPaneRight(groupId))
}

/** The header menu's projects: the pane opens `project`, whose front tab, or none, comes to the front. */
export function openProjectIn(layoutKey: string, groupId: string, project: ProjectRef | null): void {
  switchPaneProject(groupId, project)
  syncFrontTab(layoutKey)
}

/** A project card dropped on a pane (docs/specs/project-drag-to-panes.md); `split` null for its middle. */
export function dropProjectAt(layoutKey: string, groupId: string, project: ProjectRef, split: { side: SplitSide; mode: SplitMode } | null): void {
  splitAndFocus(layoutKey, () => dropProjectOnPane(groupId, project, split))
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
export function openFilesAt(layoutKey: string, fileFolderId: string, paths: string[], target: TabDropTarget): void {
  placeTabsAt(layoutKey, target, (path) => {
    openEditorTab({ folderId: fileFolderId, kind: 'file', path, staged: false })
    return getState().editorTabs.find((t) => t.folderId === fileFolderId && t.kind === 'file' && t.path === path && !t.staged)?.id ?? null
  }, paths)
}

/**
 * A thread dragged from the left sidebar onto a pane. Onto a window pane's edge or onto an empty window pane it
 * opens its project there, the thread in front and the project's other threads beside it
 * (docs/specs/project-opens-its-threads.md); elsewhere its tab opens there as a file's does.
 */
export function openChatAt(layoutKey: string, sessionId: string, target: TabDropTarget): void {
  const scope = layoutKeyOf(layoutKey)
  if (holdsProjectPanes(scope) && target.kind === 'split') return splitAndFocus(layoutKey, () => dropThreadOnPane(target.groupId, sessionId, target))
  if (holdsProjectPanes(scope) && target.kind !== 'none' && layoutFor(scope).groups[target.groupId]?.tabOrder.length === 0) {
    dropThreadOnPane(target.groupId, sessionId, null)
    return syncFrontTab(layoutKey)
  }
  placeTabsAt(layoutKey, target, (id) => {
    showChat(id)
    return id
  }, [sessionId])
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
  if (target.kind === 'split') return splitAndFocus(layoutKey, () => placeTabs(layoutKey, target, open, items))
  placeTabs(layoutKey, target, open, items)
  syncFrontTab(layoutKey)
}

function placeTabs<T>(layoutKey: string, target: TabDropTarget, open: (item: T) => string | null, items: T[]): void {
  if (target.kind === 'none') return
  let groupId = target.groupId
  let index = target.kind === 'insert' ? target.index : Number.MAX_SAFE_INTEGER
  for (const [i, item] of items.entries()) {
    const tabId = open(item)
    if (!tabId) continue
    keepTab(tabId)
    placeTab(layoutKeyOf(layoutKey), tabId, groupId, index)
    if (target.kind === 'split' && i === 0 && layoutSplits(layoutKeyOf(layoutKey))) {
      splitWithTab(layoutKeyOf(layoutKey), tabId, groupId, target.side, target.mode)
      // The rest follow the first into the new pane.
      groupId = layoutFor(layoutKeyOf(layoutKey)).focusedGroupId
    }
    if (index !== Number.MAX_SAFE_INTEGER) index += 1
  }
}

/** Orca's "Close split pane": the pane's tabs close with it. */
export function closeGroup(layoutKey: string, groupId: string, groupTabs: Tab[]): void {
  if (groupTabs.length > 0 && !closeTabs(layoutKey, groupTabs)) return
  closeGroupLayout(layoutKeyOf(layoutKey), groupId)
  syncFrontTab(layoutKey)
}
