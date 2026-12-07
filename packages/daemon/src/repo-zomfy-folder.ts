import { readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { isTuiAgentId, type ProjectHooks, type RepoQuickCommand } from '@zomfy/protocol'
import { log } from './log.ts'

// A repository's `.zomfy/` folder (docs/specs/repo-zomfy-folder.md): what everyone working in it
// shares, committed at its root. Read from the folder the pane's tools act on, each time it is
// needed; never copied anywhere. Unknown keys are ignored; a bad entry is dropped with its reason.

export const REPO_COMMANDS_FILE = '.zomfy/commands.yaml'
export const REPO_SCRIPTS_FILE = '.zomfy/scripts.yaml'

/** A folder that is the host's home directory: its `.zomfy` is Zomfy's own data, never a repository's. */
export function isHomeFolder(folder: string, home = homedir()): boolean {
  const norm = (p: string) => {
    const full = resolve(p).replace(/[\\/]+$/, '')
    return process.platform === 'win32' ? full.toLowerCase() : full
  }
  return norm(folder) === norm(home)
}

export interface RepoCommandsRead {
  commands: RepoQuickCommand[]
  /** The file exists but cannot be read as a list of commands: the parser's (or the shape's) message. */
  error?: { file: string; message: string }
  /** Entries left out, each with why. */
  dropped: string[]
}

const NONE: RepoCommandsRead = { commands: [], dropped: [] }

/** Parsed files by path, kept while their size and modification time stay the same. */
const cache = new Map<string, { key: string; read: RepoCommandsRead }>()

/** The commands of `folder`'s `.zomfy/commands.yaml`; none when there is no file or the folder is home. */
export async function readRepoCommands(folder: string, home = homedir()): Promise<RepoCommandsRead> {
  if (isHomeFolder(folder, home)) return NONE
  const file = join(folder, REPO_COMMANDS_FILE)
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) {
    cache.delete(file)
    return NONE
  }
  const key = `${info.size}:${info.mtimeMs}`
  const cached = cache.get(file)
  if (cached?.key === key) return cached.read
  let read: RepoCommandsRead
  try {
    read = parseRepoCommands(await readFile(file, 'utf8'), file)
  } catch (error) {
    read = { commands: [], dropped: [], error: { file, message: error instanceof Error ? error.message : String(error) } }
  }
  if (read.error) log(`${file}: ${read.error.message}`)
  for (const reason of read.dropped) log(`${file}: ${reason}`)
  cache.set(file, { key, read })
  return read
}

/** Validates the text of a `commands.yaml`; throws when it is no YAML or not a list of commands. */
export function parseRepoCommands(text: string, file: string): RepoCommandsRead {
  const doc: unknown = Bun.YAML.parse(text)
  if (doc === null || doc === undefined) return { commands: [], dropped: [] }
  if (!isRecord(doc)) throw new Error('The file is not a mapping with a "commands" list')
  if (doc.commands === undefined || doc.commands === null) return { commands: [], dropped: [] }
  if (!Array.isArray(doc.commands)) throw new Error('"commands" is not a list')
  const commands: RepoQuickCommand[] = []
  const dropped: string[] = []
  doc.commands.forEach((entry: unknown, index: number) => {
    const result = parseEntry(entry, file)
    const at = `command ${index + 1}`
    if (typeof result === 'string') dropped.push(`${at} dropped: ${result}`)
    else if (commands.some((c) => c.id === result.id)) dropped.push(`${at} dropped: the id "${result.id}" is used twice`)
    else commands.push(result)
  })
  return { commands, dropped }
}

/** One entry as a command, or why it cannot be one. */
function parseEntry(entry: unknown, file: string): RepoQuickCommand | string {
  if (!isRecord(entry)) return 'it is not a mapping'
  const label = text(entry.label)
  if (!label) return 'it has no "label"'
  if (entry.id !== undefined && !text(entry.id)) return '"id" is not a text'
  const id = text(entry.id) ?? label
  const base = { id, label, source: 'repo' as const, file }
  const hasRun = entry.run !== undefined
  const hasAgent = entry.agent !== undefined || entry.prompt !== undefined
  if (hasRun && hasAgent) return 'it has both "run" and "agent"'
  if (hasRun) {
    const command = text(entry.run)
    if (!command) return '"run" is empty or not a text'
    if (entry.enter !== undefined && typeof entry.enter !== 'boolean') return '"enter" is not true or false'
    return { ...base, action: 'terminal-command', command, appendEnter: entry.enter !== false }
  }
  if (hasAgent) {
    if (!isTuiAgentId(entry.agent)) return `"agent" is not an agent Zomfy knows (${String(entry.agent)})`
    const prompt = text(entry.prompt)
    if (!prompt) return 'it has no "prompt"'
    return { ...base, action: 'agent-prompt', agent: entry.agent, prompt }
  }
  return 'it has neither "run" nor "agent"'
}

/**
 * `folder`'s `.zomfy/scripts.yaml` (top-level `setup` and `archive`), or null when there is none or
 * the folder is home. A file that cannot be parsed is logged and counts as one with no scripts.
 */
export async function readRepoScripts(folder: string, home = homedir()): Promise<ProjectHooks | null> {
  if (isHomeFolder(folder, home)) return null
  const file = join(folder, REPO_SCRIPTS_FILE)
  const content = await readFile(file, 'utf8').catch(() => null)
  if (content === null) return null
  try {
    const doc: unknown = Bun.YAML.parse(content)
    const scripts = isRecord(doc) ? doc : {}
    return { setup: text(scripts.setup), archive: text(scripts.archive) }
  } catch (error) {
    log(`could not parse ${file}: ${String(error)}`)
    return {}
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}
