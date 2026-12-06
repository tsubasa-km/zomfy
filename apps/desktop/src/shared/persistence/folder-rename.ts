// The window's stored state carried over once when a folder's id was renamed `folderId` (rename step R3,
// docs/refactor/plan/thread-place.md): the editor tabs in the window layout, the panel and browser tabs,
// the review notes and the start tabs named it `workspaceId`. Each key is rewritten once, before any store
// reads it, its old form kept under `<key>.before-folder-rename`; nothing reads the old name afterwards.

import { readStored, writeStored } from './index'

type Json = Record<string, unknown>
/** The old field, by its stored name. */
const OLD = 'workspaceId'

/** `record` with `workspaceId` renamed `folderId`; the same object when it has none. */
function renamed(record: unknown): unknown {
  if (typeof record !== 'object' || record === null || !(OLD in record)) return record
  const { [OLD]: folderId, ...rest } = record as Json
  return { ...rest, folderId }
}

/** Each of `list`'s records renamed; null when none changed. */
function eachRenamed(list: unknown): unknown[] | null {
  if (!Array.isArray(list)) return null
  const next = list.map(renamed)
  return next.some((r, i) => r !== list[i]) ? next : null
}

/** The window layout (`zomfy.layout.v1`): its editor tabs. */
export function folderLayout(stored: Json): Json | null {
  const editorTabs = eachRenamed(stored.editorTabs)
  return editorTabs ? { ...stored, editorTabs } : null
}

/** A list of records: the panel tabs, the browser tabs. */
export const folderList = (stored: unknown): unknown[] | null => eachRenamed(stored)

/** Records by id, or lists of them by folder: the start tabs, the review notes. */
export function folderValues(stored: Json): Json | null {
  let changed = false
  const next = Object.fromEntries(
    Object.entries(stored).map(([key, value]) => {
      const out = Array.isArray(value) ? (eachRenamed(value) ?? value) : renamed(value)
      if (out !== value) changed = true
      return [key, out]
    })
  )
  return changed ? next : null
}

function migrate<T>(key: string, fallback: T, rewrite: (stored: T) => T | null): void {
  const stored = readStored<T | null>(key, null)
  if (stored === null) return
  const next = rewrite(stored ?? fallback)
  if (next === null) return
  writeStored(`${key}.before-folder-rename`, stored)
  writeStored(key, next)
}

/** Every stored key that still names a folder `workspaceId`. */
export function migrateFolderRename(): void {
  migrate<Json>('zomfy.layout.v1', {}, folderLayout)
  migrate<unknown>('zomfy.panel-tabs.v1', [], folderList)
  migrate<unknown>('zomfy.browser-tabs.v1', [], folderList)
  migrate<Json>('zomfy.review-notes.v1', {}, folderValues)
  migrate<Json>('zomfy.start-tabs.v1', {}, folderValues)
}
