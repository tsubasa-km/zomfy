// The stored state carried over once when the folder record was renamed (rename step R1a,
// docs/refactor/plan/thread-place.md): `state.json`'s `workspaces` become `folders` and each one's
// `parentWorkspaceId` its `parentFolderId`; `worktree-sizes.json`'s entries name `folderId`. Each file
// is rewritten once, its old form kept beside it; nothing reads the old names afterwards.

import { constants } from 'node:fs'
import { copyFile, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

type Json = Record<string, unknown>

function renamed(record: Json, from: string, to: string): Json {
  if (!(from in record)) return record
  const { [from]: value, ...rest } = record
  return { ...rest, [to]: value }
}

/** `state.json` in its new form; null when it already is. */
export function folderState(state: Json): Json | null {
  // The old key, by its stored name.
  const OLD = 'workspaces'
  if (!(OLD in state)) return null
  const { [OLD]: old, ...rest } = state
  const folders = Array.isArray(old) ? old.map((w) => renamed(w as Json, 'parentWorkspaceId', 'parentFolderId')) : []
  return { ...rest, folders }
}

/** `worktree-sizes.json` in its new form; null when it already is. */
export function folderSizes(stored: Json): Json | null {
  const sizes = (stored.sizes ?? {}) as Record<string, Json>
  if (!Object.values(sizes).some((size) => 'workspaceId' in size)) return null
  return { ...stored, sizes: Object.fromEntries(Object.entries(sizes).map(([id, size]) => [id, renamed(size, 'workspaceId', 'folderId')])) }
}

async function migrateFile(path: string, migrate: (stored: Json) => Json | null, log: (line: string) => void): Promise<void> {
  const text = await readFile(path, 'utf8').catch(() => null)
  if (text === null) return
  const next = migrate(JSON.parse(text) as Json)
  if (!next) return
  await copyFile(path, `${path}.before-folder-rename`, constants.COPYFILE_EXCL).catch(() => undefined)
  await writeFile(path, JSON.stringify(next, null, 2))
  log(`${path}: folder record renamed (the old form is kept beside it)`)
}

/** Before any store loads: the files under `home` that still name the folder record the old way. */
export async function migrateFolderRecord(home: string, log: (line: string) => void): Promise<void> {
  await migrateFile(join(home, 'state.json'), folderState, log)
  await migrateFile(join(home, 'worktree-sizes.json'), folderSizes, log)
}
