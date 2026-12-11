// The stored state carried over once when the folder record was renamed (rename steps R1a and R1c,
// docs/refactor/plan/thread-place.md): `state.json`'s `workspaces` become `folders` and each one's
// `parentWorkspaceId` its `parentFolderId`; `worktree-sizes.json`'s entries name `folderId`; a workflow
// step's `workspace` setting is its `folder` (`workflows.json`, and the copy each run keeps in
// `workflow-runs.json`, where a run's `workspaceId` is its `folderId`). R1d: a bot's `homeWorkspaceId` is its
// `homeFolderId` (`bots.json`); automations, their runs and an `agent-finished` trigger name `folderId`
// (`automations/automations.json`), and so do a todo's link (`todos.json`) and a saved inline terminal
// (`inline-terminals/*.json`); a phone's `workspaces:operate` scope is `folders:operate` (`devices.json`).
// R2: a split's worktrees and kept parts name `folderId` (`splits.json`).
// Each file is rewritten once, its old form kept beside it; nothing reads the old names afterwards.

import { constants } from 'node:fs'
import { copyFile, readdir, readFile, writeFile } from 'node:fs/promises'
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

/** A workflow with each step's `workspace` setting renamed `folder`; the same object when none had it. */
function folderWorkflow(workflow: Json): Json {
  const nodes = Array.isArray(workflow.nodes) ? (workflow.nodes as Json[]) : []
  if (!nodes.some((n) => typeof n.config === 'object' && n.config !== null && 'workspace' in (n.config as Json))) return workflow
  return { ...workflow, nodes: nodes.map((n) => (n.config ? { ...n, config: renamed(n.config as Json, 'workspace', 'folder') } : n)) }
}

/** `workflows.json` (each project's workflows) in its new form; null when it already is. */
export function folderWorkflows(stored: Json): Json | null {
  let changed = false
  const next = Object.fromEntries(
    Object.entries(stored).map(([project, list]) => {
      const workflows = Array.isArray(list) ? (list as Json[]).map((w) => folderWorkflow(w)) : list
      if (Array.isArray(list) && (workflows as Json[]).some((w, i) => w !== list[i])) changed = true
      return [project, workflows]
    })
  )
  return changed ? next : null
}

/** `workflow-runs.json` (the runs) in its new form; null when it already is. */
export function folderRuns(stored: Json[]): Json[] | null {
  let changed = false
  const next = stored.map((run) => {
    const workflow = typeof run.workflow === 'object' && run.workflow !== null ? folderWorkflow(run.workflow as Json) : run.workflow
    const out = renamed(workflow === run.workflow ? run : { ...run, workflow }, 'workspaceId', 'folderId')
    if (out !== run) changed = true
    return out
  })
  return changed ? next : null
}

/** Each record of `list` through `migrate`; null when none changed. */
function eachRecord(list: unknown, migrate: (record: Json) => Json): Json[] | null {
  if (!Array.isArray(list)) return null
  const next = (list as Json[]).map((record) => (typeof record === 'object' && record !== null ? migrate(record) : record))
  return next.some((record, i) => record !== list[i]) ? next : null
}

/** `bots.json` in its new form; null when it already is. */
export function folderBots(stored: Json): Json | null {
  const bots = eachRecord(stored.bots, (bot) => renamed(bot, 'homeWorkspaceId', 'homeFolderId'))
  return bots ? { ...stored, bots } : null
}

/** An automation, its trigger included, naming `folderId`. */
function folderAutomation(automation: Json): Json {
  const trigger = automation.trigger as Json | undefined
  const nextTrigger = typeof trigger === 'object' && trigger !== null ? renamed(trigger, 'workspaceId', 'folderId') : trigger
  return renamed(nextTrigger === trigger ? automation : { ...automation, trigger: nextTrigger }, 'workspaceId', 'folderId')
}

/** `automations/automations.json` in its new form; null when it already is. */
export function folderAutomations(stored: Json): Json | null {
  const automations = eachRecord(stored.automations, folderAutomation)
  const runs = eachRecord(stored.runs, (run) => renamed(run, 'workspaceId', 'folderId'))
  if (!automations && !runs) return null
  return { ...stored, ...(automations ? { automations } : {}), ...(runs ? { runs } : {}) }
}

/** `todos.json` (the list) in its new form; null when it already is. */
export function folderTodos(stored: Json[]): Json[] | null {
  return eachRecord(stored, (todo) => {
    const link = todo.link as Json | undefined
    if (typeof link !== 'object' || link === null) return todo
    const next = renamed(link, 'workspaceId', 'folderId')
    return next === link ? todo : { ...todo, link: next }
  })
}

/** A saved inline terminal (`inline-terminals/<id>.json`) in its new form; null when it already is. */
export function folderInlineTerminal(stored: Json): Json | null {
  const info = stored.info as Json | undefined
  if (typeof info !== 'object' || info === null) return null
  const next = renamed(info, 'workspaceId', 'folderId')
  return next === info ? null : { ...stored, info: next }
}

/** `devices.json` in its new form; null when it already is. */
export function folderDevices(stored: Json): Json | null {
  // The old scope, by its stored name.
  const OLD = 'workspaces:operate'
  const devices = eachRecord(stored.devices, (device) =>
    Array.isArray(device.scopes) && device.scopes.includes(OLD)
      ? { ...device, scopes: device.scopes.map((scope: unknown) => (scope === OLD ? 'folders:operate' : scope)) }
      : device
  )
  return devices ? { ...stored, devices } : null
}

/** `splits.json` in its new form; null when it already is. */
export function folderSplits(stored: Json): Json | null {
  const running = eachRecord(stored.running, (split) => {
    const worktrees = eachRecord(split.worktrees, (w) => renamed(w, 'workspaceId', 'folderId'))
    return worktrees ? { ...split, worktrees } : split
  })
  const kept = eachRecord(stored.kept, (part) => renamed(part, 'workspaceId', 'folderId'))
  if (!running && !kept) return null
  return { ...stored, ...(running ? { running } : {}), ...(kept ? { kept } : {}) }
}

async function migrateFile<T>(path: string, migrate: (stored: T) => T | null, log: (line: string) => void): Promise<void> {
  const text = await readFile(path, 'utf8').catch(() => null)
  if (text === null) return
  const next = migrate(JSON.parse(text) as T)
  if (!next) return
  await copyFile(path, `${path}.before-folder-rename`, constants.COPYFILE_EXCL).catch(() => undefined)
  await writeFile(path, JSON.stringify(next, null, 2))
  log(`${path}: folder record renamed (the old form is kept beside it)`)
}

/** Before any store loads: the files under `home` that still name the folder record the old way. */
export async function migrateFolderRecord(home: string, log: (line: string) => void): Promise<void> {
  await migrateFile(join(home, 'state.json'), folderState, log)
  await migrateFile(join(home, 'worktree-sizes.json'), folderSizes, log)
  await migrateFile(join(home, 'workflows.json'), folderWorkflows, log)
  await migrateFile(join(home, 'workflow-runs.json'), folderRuns, log)
  await migrateFile(join(home, 'bots.json'), folderBots, log)
  await migrateFile(join(home, 'automations', 'automations.json'), folderAutomations, log)
  await migrateFile(join(home, 'todos.json'), folderTodos, log)
  await migrateFile(join(home, 'devices.json'), folderDevices, log)
  await migrateFile(join(home, 'splits.json'), folderSplits, log)
  const terminals = join(home, 'inline-terminals')
  for (const name of await readdir(terminals).catch(() => [] as string[])) {
    if (name.endsWith('.json')) await migrateFile(join(terminals, name), folderInlineTerminal, log)
  }
}
