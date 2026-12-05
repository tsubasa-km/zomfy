// Editor tabs and their place in the tab layout (plan leaf P1a, docs/refactor/plan/project-panes.md): a
// preview tab that the next file picked replaces, a new untitled file, a tab kept once it is edited.
// These write the editor tabs through session-store and the layout through tab-layout-store, so they live
// in this coordinator rather than in session-store, which then needs no layout store.

import { closeEditorTab, findEditorTab, getState, openEditorTab, writeEditorDirty, type EditorTab } from '@/session-store'
import { layoutKeyOf } from '@/lib/layout-key'
import { groupOfTab, keepTab, layoutFor, placeTab, previewTabOf, removeTabsFromLayout, setPreviewTab } from '@/stores/tab-layout-store'
import { nextUntitledName } from '@/lib/untitled-files'

/**
 * Opens a file picked in the explorer as VS Code does: in a preview tab, which the next file picked
 * there takes the place of. A file that already has a tab just comes to the front, and a preview tab
 * the person keeps (a double click, an edit, a move) stays for good.
 */
export function previewEditorFile(workspaceId: string, path: string): void {
  previewEditorTab({ workspaceId, kind: 'file', path, staged: false })
}

/** The same for any editor tab: a search hit, a change's diff. */
export function previewEditorTab(spec: Omit<EditorTab, 'id' | 'createdAt'>): void {
  const { workspaceId } = spec
  if (findEditorTab(spec)) return openEditorTab(spec)
  const oldId = previewTabOf(layoutKeyOf(workspaceId))
  const old = oldId ? getState().editorTabs.find((t) => t.id === oldId && !t.dirty) : undefined
  const slot = old ? groupOfTab(layoutFor(layoutKeyOf(workspaceId)), old.id) : null
  openEditorTab(spec)
  const opened = findEditorTab(spec)
  if (!opened) return
  if (old && slot) {
    placeTab(layoutKeyOf(workspaceId), opened.id, slot.id, slot.tabOrder.indexOf(old.id))
    removeTabsFromLayout(layoutKeyOf(workspaceId), [old.id])
    closeEditorTab(old.id)
  }
  setPreviewTab(layoutKeyOf(workspaceId), opened.id)
}

/** A double click on what opened a preview tab keeps that tab. */
export function keepEditorTab(spec: Omit<EditorTab, 'id' | 'createdAt'>): void {
  const tab = findEditorTab(spec)
  if (tab) keepTab(tab.id)
}

/** "+" › File: a new untitled tab in `workspaceId`, named Untitled-N, in front. Returns its id. */
export function openUntitledEditor(workspaceId: string): string {
  const name = nextUntitledName(getState().editorTabs.filter((t) => t.untitled).map((t) => t.path))
  openEditorTab({ workspaceId, kind: 'file', path: name, staged: false, untitled: true })
  const opened = findEditorTab({ workspaceId, kind: 'file', path: name, staged: false, untitled: true })!
  keepTab(opened.id)
  return opened.id
}

/** An editor tab's unsaved edits changed; an edited file's preview tab stays, as in VS Code. */
export function setEditorDirty(id: string, dirty: boolean): void {
  if (dirty) keepTab(id)
  writeEditorDirty(id, dirty)
}
