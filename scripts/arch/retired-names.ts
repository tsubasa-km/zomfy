// The names rule TP3 retires: the meaning-1 rows of the Workspace rename table (the folder record,
// renamed Folder in plan steps R1-R3; docs/refactor/plan/workspace-rename.md), and the wire methods
// under `_harness/workspaces/`. Meaning-2 rows are the pane lane's (V1) and meaning-3 rows are kept.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

interface Row {
  old: string
  where: string
  meaning: number
}

const TABLE = join(import.meta.dir, '..', 'codemods', 'workspace-rename-table.json')
const rows = (JSON.parse(readFileSync(TABLE, 'utf8')) as { identifiers: Row[] }).identifiers

/** Meaning-1 names, wherever they are declared. */
export const RETIRED_NAMES: ReadonlySet<string> = new Set(rows.filter((r) => r.meaning === 1).map((r) => r.old))

/**
 * Files where `workspaceId` is a layout key (meaning 2, renamed by the pane lane in V1), not a folder:
 * the name is not counted there, so TP3 never asks for a layout key to be called folderId.
 */
const LAYOUT_KEY_FILES = [/^apps\/desktop\/src\/stores\/tab-layout-store\.ts$/, /^apps\/desktop\/src\/stores\/layout-tree\.ts$/, /^apps\/desktop\/src\/components\/tab-layout\//]

/** Whether `name` in file `path` is a retired folder-record name. */
export function isRetiredName(path: string, name: string): boolean {
  if (!RETIRED_NAMES.has(name)) return false
  return !(name === 'workspaceId' && LAYOUT_KEY_FILES.some((re) => re.test(path)))
}

/** The retired wire methods. */
export const RETIRED_METHOD_PREFIX = '_harness/workspaces/'
