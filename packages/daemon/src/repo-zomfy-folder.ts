import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import type { ProjectHooks, RepoQuickCommand, RepoQuickCommandEntry } from '@zomfy/protocol'
import { Document, isMap, isScalar, isSeq, parseDocument, type YAMLMap, type YAMLSeq } from 'yaml'
import { log } from './log.ts'

// A repository's `.zomfy/` folder (docs/specs/repo-zomfy-folder.md): what everyone working in it
// shares, committed at its root. Read from the folder the pane's tools act on, each time it is
// needed; never copied anywhere. Unknown keys are ignored; a bad entry is dropped with its reason.

export const REPO_QUICK_COMMANDS_FILE = '.zomfy/quick-commands.yaml'
export const REPO_SCRIPTS_FILE = '.zomfy/scripts.yaml'

/** A folder that is the host's home directory: its `.zomfy` is Zomfy's own data, never a repository's. */
export function isHomeFolder(folder: string, home = homedir()): boolean {
  const norm = (p: string) => {
    const full = resolve(p).replace(/[\\/]+$/, '')
    return process.platform === 'win32' ? full.toLowerCase() : full
  }
  return norm(folder) === norm(home)
}

export interface RepoQuickCommandsRead {
  commands: RepoQuickCommand[]
  /** The file exists but cannot be read as a list of commands: the parser's (or the shape's) message. */
  error?: { file: string; message: string }
  /** Entries left out, each with why. */
  dropped: string[]
}

const NONE: RepoQuickCommandsRead = { commands: [], dropped: [] }

/** Parsed files by path, kept while their size and modification time stay the same. */
const cache = new Map<string, { key: string; read: RepoQuickCommandsRead }>()

/** The commands of `folder`'s `.zomfy/quick-commands.yaml`; none when there is no file or the folder is home. */
export async function readRepoQuickCommands(folder: string, home = homedir()): Promise<RepoQuickCommandsRead> {
  if (isHomeFolder(folder, home)) return NONE
  const file = join(folder, REPO_QUICK_COMMANDS_FILE)
  const info = await stat(file).catch(() => null)
  if (!info?.isFile()) {
    cache.delete(file)
    return NONE
  }
  const key = `${info.size}:${info.mtimeMs}`
  const cached = cache.get(file)
  if (cached?.key === key) return cached.read
  let read: RepoQuickCommandsRead
  try {
    read = parseRepoQuickCommands(await readFile(file, 'utf8'), file)
  } catch (error) {
    read = { commands: [], dropped: [], error: { file, message: error instanceof Error ? error.message : String(error) } }
  }
  if (read.error) log(`${file}: ${read.error.message}`)
  for (const reason of read.dropped) log(`${file}: ${reason}`)
  cache.set(file, { key, read })
  return read
}

/** Validates the text of a `quick-commands.yaml`; throws when it is no YAML or not a list of commands. */
export function parseRepoQuickCommands(text: string, file: string): RepoQuickCommandsRead {
  const doc: unknown = Bun.YAML.parse(text)
  if (doc === null || doc === undefined) return { commands: [], dropped: [] }
  if (!Array.isArray(doc)) throw new Error('The file is not a list of quick commands')
  const commands: RepoQuickCommand[] = []
  const dropped: string[] = []
  doc.forEach((entry: unknown, index: number) => {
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
    // Any agent is listed; the window runs only Zomfy's chat agents and greys the others (agents-only-as-chats.md).
    const agent = text(entry.agent)
    if (!agent) return 'it has no "agent"'
    const prompt = text(entry.prompt)
    if (!prompt) return 'it has no "prompt"'
    return { ...base, action: 'agent-prompt', agent, prompt }
  }
  return 'it has neither "run" nor "agent"'
}

// Writing (docs/specs/quick-command-destinations.md). `yaml`'s Document finds the entry; only that
// entry's own lines are edited, as a document of their own, and spliced back, so the other entries,
// their order, comments and blank lines stay byte for byte (a whole-document `toString()` would
// respace them). The change is left in the working tree: Zomfy never commits it.

const STRINGIFY = { lineWidth: 0 } as const

/** Writes are queued per file, so two at once never write over each other. */
const writing = new Map<string, Promise<unknown>>()

/**
 * Adds `entry` to `folder`'s `.zomfy/quick-commands.yaml`, or replaces the entry with its id in place;
 * creates the folder and the file when they are missing. Throws, writing nothing, when the file cannot
 * be read or the folder is home.
 */
export function saveRepoQuickCommand(folder: string, entry: RepoQuickCommandEntry, home = homedir()): Promise<RepoQuickCommandsRead> {
  return editRepoQuickCommands(folder, home, (source) => saveEntry(source, entry))
}

/** Removes the entry with `id` from `folder`'s file; nothing changes when there is none. */
export function removeRepoQuickCommand(folder: string, id: string, home = homedir()): Promise<RepoQuickCommandsRead> {
  return editRepoQuickCommands(folder, home, (source) => removeEntry(source, id))
}

function editRepoQuickCommands(folder: string, home: string, edit: (source: Source) => string | null): Promise<RepoQuickCommandsRead> {
  if (isHomeFolder(folder, home)) return Promise.reject(new Error("The home directory is not a repository: its .zomfy folder is Zomfy's own"))
  const file = join(folder, REPO_QUICK_COMMANDS_FILE)
  const task = async () => {
    const text = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return ''
      throw error
    })
    const next = edit(readSource(text, file))
    if (next !== null && next !== text) {
      await mkdir(dirname(file), { recursive: true })
      const temp = `${file}.tmp`
      await writeFile(temp, next)
      await rename(temp, file)
      cache.delete(file)
    }
    return readRepoQuickCommands(folder, home)
  }
  const run = (writing.get(file) ?? Promise.resolve()).then(task, task)
  writing.set(file, run.catch(() => undefined))
  return run
}

interface Source {
  text: string
  eol: string
  /** The file's list; null when the file is empty or only comments. */
  seq: YAMLSeq | null
  /** Each entry's id (its `id`, else its `label`), by position. */
  ids: (string | undefined)[]
}

/** The file as a list to edit; throws when it cannot be read, so such a file is never written. */
function readSource(text: string, file: string): Source {
  parseRepoQuickCommands(text, file)
  const doc = parseDocument(text)
  const [error] = doc.errors
  if (error) throw new Error(error.message)
  if (doc.contents !== null && !isSeq(doc.contents)) throw new Error('The file is not a list of quick commands')
  const seq = doc.contents
  const ids = seq ? seq.items.map((item) => (isMap(item) ? entryId(item.toJSON()) : undefined)) : []
  return { text, eol: text.includes('\r\n') ? '\r\n' : '\n', seq, ids }
}

function entryId(entry: unknown): string | undefined {
  return isRecord(entry) ? (text(entry.id) ?? text(entry.label)) : undefined
}

function saveEntry(source: Source, entry: RepoQuickCommandEntry): string {
  const label = text(entry.label)
  if (!label) throw new Error('A quick command needs a label')
  const index = entry.id === undefined ? -1 : source.ids.indexOf(entry.id)
  const id = entry.id ?? freeId(label, source.ids)
  const wanted = entryFields(entry, label, id)
  if (index === -1) return appendEntry(source, wanted)
  const region = entryRegion(source, index)
  const doc = parseDocument(dedent(source.text.slice(region.start, region.end), region.column))
  const item = (doc.contents as YAMLSeq).items[0]
  if (isMap(item)) updateEntry(doc, item, wanted)
  else (doc.contents as YAMLSeq).items[0] = doc.createNode(Object.fromEntries(wanted))
  let replaced = indent(doc.toString(STRINGIFY), region.column, source.eol)
  if (!/\n$/.test(source.text.slice(region.start, region.end))) replaced = replaced.replace(/\r?\n$/, '')
  return source.text.slice(0, region.start) + replaced + source.text.slice(region.end)
}

/** `label` when no entry has it as its id, else `label 2`, `label 3`… */
function freeId(label: string, ids: (string | undefined)[]): string {
  let id = label
  for (let n = 2; ids.includes(id); n++) id = `${label} ${n}`
  return id
}

/** The keys an entry is written with, in order; `id` only when the label alone would not give it. */
function entryFields(entry: RepoQuickCommandEntry, label: string, id: string): [string, unknown][] {
  const fields: [string, unknown][] = [['label', label]]
  if (id !== label) fields.push(['id', id])
  if (entry.action === 'terminal-command') {
    const run = text(entry.command)
    if (!run) throw new Error('A quick command needs a command to run')
    fields.push(['run', run])
    if (!entry.appendEnter) fields.push(['enter', false])
  } else {
    const prompt = text(entry.prompt)
    if (!prompt) throw new Error('An agent quick command needs a prompt')
    fields.push(['agent', entry.agent], ['prompt', prompt])
  }
  return fields
}

/** Sets the wanted keys on an existing entry, keeping its comments, its other keys' order and an explicit `enter: true`. */
function updateEntry(doc: Document, map: YAMLMap, wanted: [string, unknown][]): void {
  if (wanted.some(([key]) => key === 'run') && !wanted.some(([key]) => key === 'enter') && map.has('enter')) wanted.push(['enter', true])
  const keys = new Set(wanted.map(([key]) => key))
  for (const key of ['id', 'run', 'enter', 'agent', 'prompt']) if (!keys.has(key)) map.delete(key)
  let after = -1
  for (const [key, value] of wanted) {
    const at = map.items.findIndex((pair) => isScalar(pair.key) && pair.key.value === key)
    if (at === -1) {
      map.items.splice(after + 1, 0, doc.createPair(key, value))
      after++
      continue
    }
    const node = map.items[at]!.value
    if (isScalar(node)) {
      if (node.value !== value) node.value = value
    } else map.items[at]!.value = doc.createNode(value)
    after = at
  }
}

function appendEntry(source: Source, wanted: [string, unknown][]): string {
  const created = new Document([Object.fromEntries(wanted)]).toString(STRINGIFY)
  if (!source.seq) {
    const lead = source.text && !source.text.endsWith('\n') ? source.eol : ''
    return source.text + lead + indent(created, 0, source.eol)
  }
  const at = source.seq.range?.[2] ?? source.text.length
  const before = source.text.slice(0, at)
  const lead = before.endsWith('\n') ? '' : source.eol
  return before + lead + indent(created, entryRegion(source, 0).column, source.eol) + source.text.slice(at)
}

function removeEntry(source: Source, id: string): string | null {
  const index = source.ids.indexOf(id)
  if (index === -1) return null
  const region = entryRegion(source, index)
  let before = source.text.slice(0, region.start)
  let after = source.text.slice(region.end)
  // A blank line on each side of the removed entry would leave two in a row: one goes.
  const blankAfter = /^[ \t]*\r?\n/.test(after) || after.trim() === ''
  if (/(^|\n)[ \t]*\r?\n$/.test(before) && blankAfter && before.trim() !== '') before = before.replace(/[ \t]*\r?\n$/, '')
  else if (before.trim() === '' && /^[ \t]*\r?\n/.test(after)) after = after.replace(/^[ \t]*\r?\n/, '')
  return before + after
}

/** Where entry `index` is written: from the start of its `-` line to its end, and the `-`'s column. */
function entryRegion(source: Source, index: number): { start: number; end: number; column: number } {
  const item = source.seq?.items[index] as { range?: [number, number, number] } | undefined
  const range = item?.range
  if (!range) throw new Error('The entry has no place in the file')
  let dash = range[0] - 1
  while (dash >= 0 && /\s/.test(source.text[dash]!)) dash--
  if (source.text[dash] !== '-') throw new Error('The list is not written one entry per "-": edit the file by hand')
  const start = source.text.lastIndexOf('\n', dash) + 1
  if (source.text.slice(start, dash).trim()) throw new Error('The list is not written one entry per "-": edit the file by hand')
  return { start, end: range[2], column: dash - start }
}

function dedent(lines: string, column: number): string {
  return lines
    .split('\n')
    .map((line) => line.slice(Math.min(column, line.length - line.trimStart().length)))
    .join('\n')
}

function indent(lines: string, column: number, eol: string): string {
  const pad = ' '.repeat(column)
  return lines
    .split('\n')
    .map((line) => (line ? pad + line : line))
    .join(eol)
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
