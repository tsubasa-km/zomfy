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
 * Whether `name` in file `path` is a retired folder-record name. Every file counts: a layout key is called
 * `layoutKey` since the pane lane's V1, so no file is left out for one (the person's decision, 2026-12-07).
 */
export function isRetiredName(_path: string, name: string): boolean {
  return RETIRED_NAMES.has(name)
}

/** The retired wire methods. */
export const RETIRED_METHOD_PREFIX = '_harness/workspaces/'
