import type { ChatCommand, ChatCommandKind, ChatMcpServer, WorkflowRunStatus } from '@zomfy/protocol'

// What the composer's menus list, and in which order; kept apart from the drawing so it can be
// tested (composer-skills-and-connectors.md, mention-sigils.md). `/` commands, `$` skills and
// connectors, `@` files and folders, `#` Zomfy things.

const MAX_FILE_MATCHES = 50

/** The menu a sigil opens. */
export type MentionMode = 'file' | 'ability' | 'zomfy'

const SIGIL_MODE: Record<string, MentionMode> = { '@': 'file', $: 'ability', '#': 'zomfy' }

/** What may follow `$` and still be a name: not a sum (`$5`) nor an environment variable (`$PATH`). */
function opensAbilities(query: string): boolean {
  return !/^\d/.test(query) && !/^[A-Z][A-Z0-9_]*$/.test(query)
}

/** What the caret sits in: a leading `/command`, a word after `@`, `$` or `#`, or none. */
export function composerAutocompleteQuery(
  text: string,
  caret: number
): { mode: 'slash' | MentionMode; query: string; start: number; end: number } | null {
  const before = text.slice(0, caret)
  const slash = /^\/(\S*)$/.exec(before)
  if (slash) return { mode: 'slash', query: slash[1] ?? '', start: 0, end: caret }
  const mention = /(^|\s)([@$#])([^\s@$#]*)$/.exec(before)
  if (!mention) return null
  const sigil = mention[2]!
  const query = mention[3] ?? ''
  if (sigil === '$' && !opensAbilities(query)) return null
  return { mode: SIGIL_MODE[sigil]!, query, start: caret - query.length - 1, end: caret }
}

/** A row's kind; a row from an older daemon or another agent says none and is a command. */
export function commandKindOf(command: ChatCommand): ChatCommandKind {
  return command.kind ?? 'command'
}

const GROUP_ORDER: readonly ChatCommandKind[] = ['command', 'skill', 'mcp-prompt']

/** The `/` menu's groups, in the order drawn: commands (Claude Code's own first), skills, MCP prompts. */
export function slashGroups(items: readonly ChatCommand[]): { kind: ChatCommandKind; items: ChatCommand[] }[] {
  return GROUP_ORDER.map((kind) => {
    const inGroup = items.filter((c) => commandKindOf(c) === kind)
    // Within commands, Claude Code's own come first, as before skills had a group of their own.
    const sorted = kind === 'command' ? [...inGroup.filter((c) => c.builtin), ...inGroup.filter((c) => !c.builtin)] : inGroup
    return { kind, items: sorted }
  }).filter((group) => group.items.length > 0)
}

/** The commands in the order the menu draws them, so the active index means the same row. */
export function slashMenuOrder(items: readonly ChatCommand[]): ChatCommand[] {
  return slashGroups(items).flatMap((group) => group.items)
}

/** Name matches that start with the query before those that contain it, in the menu's order. */
export function matchCommands(commands: readonly ChatCommand[], query: string): ChatCommand[] {
  const q = query.toLowerCase()
  const starts = commands.filter((c) => c.name.toLowerCase().startsWith(q))
  const contains = commands.filter((c) => !c.name.toLowerCase().startsWith(q) && c.name.toLowerCase().includes(q))
  return slashMenuOrder([...starts, ...contains])
}

/** The skills among a command list, for the + menu's Skill list, filtered by name or description. */
export function matchSkills(commands: readonly ChatCommand[], query: string): ChatCommand[] {
  const skills = commands.filter((c) => commandKindOf(c) === 'skill')
  const q = query.trim().toLowerCase()
  if (!q) return skills
  const starts = skills.filter((c) => c.name.toLowerCase().startsWith(q))
  const rest = skills.filter(
    (c) => !c.name.toLowerCase().startsWith(q) && (c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q))
  )
  return [...starts, ...rest]
}

/** How much of the draft a leading `/command` and the spaces after it take; 0 without one. */
export function leadingCommandLength(draft: string): number {
  return /^\/\S*[^\S\n]*/.exec(draft)?.[0].length ?? 0
}

/** The draft with `/name ` at its start, in place of a leading `/command` already there. */
export function withLeadingCommand(draft: string, name: string): string {
  return `/${name} ${draft.slice(leadingCommandLength(draft))}`
}

/** Filename matches before path matches, shorter paths first, like Orca's quick open. */
export function matchFiles(files: readonly string[], query: string): string[] {
  const q = query.toLowerCase().replaceAll('\\', '/')
  if (!q) return files.slice(0, MAX_FILE_MATCHES)
  const scored: { path: string; score: number }[] = []
  for (const path of files) {
    const lower = path.toLowerCase()
    const name = lower.slice(lower.lastIndexOf('/') + 1)
    const score = name.startsWith(q) ? 0 : name.includes(q) ? 1 : lower.includes(q) ? 2 : -1
    if (score >= 0) scored.push({ path, score })
  }
  return scored
    .sort((a, b) => a.score - b.score || a.path.length - b.path.length)
    .slice(0, MAX_FILE_MATCHES)
    .map((s) => s.path)
}

/** The servers a composer may offer: connected, and not the harness's own. */
export function offeredConnectors(servers: readonly ChatMcpServer[]): ChatMcpServer[] {
  return servers.filter((s) => s.status === 'connected' && !s.harness)
}

/** The most rows of one kind the `#` menu lists before anything is typed. */
const MAX_KIND_ROWS = 8

/** A workflow of the chat's project, as the menu lists it. */
export interface MentionWorkflow {
  id: string
  name: string
}

/** A run of the chat's project, as the menu lists it. */
export interface MentionRun {
  id: string
  workflowName: string
  status: WorkflowRunStatus
  /** The step it is on, while it runs or waits. */
  step: string | null
  createdAt: number
}

/** What the `#` menu can offer (docs/specs/mention-sigils.md). */
export interface ZomfySources {
  threads: { id: string; title: string; place: string }[]
  projects: { name: string }[]
  workflows: MentionWorkflow[]
  runs: MentionRun[]
  worktrees: { id: string; name: string; branch: string | null }[]
  /** Local branches; those in a worktree name it. */
  branches: { name: string; worktree: string | null }[]
}

export type MentionOption =
  | { kind: 'file'; path: string }
  | { kind: 'folder'; path: string }
  | { kind: 'skill'; skill: ChatCommand }
  | { kind: 'mcp'; server: ChatMcpServer }
  | { kind: 'thread'; thread: ZomfySources['threads'][number] }
  | { kind: 'project'; project: ZomfySources['projects'][number] }
  | { kind: 'workflow'; workflow: MentionWorkflow }
  | { kind: 'run'; run: MentionRun }
  | { kind: 'worktree'; worktree: ZomfySources['worktrees'][number] }
  | { kind: 'branch'; branch: ZomfySources['branches'][number] }

/** 0: the name or one of its words starts with the query; 1: it contains it; -1: no match. */
function serverScore(name: string, q: string): number {
  const lower = name.toLowerCase()
  if (lower.startsWith(q) || lower.split(/[\s._:()/-]+/).some((word) => word.startsWith(q))) return 0
  return lower.includes(q) ? 1 : -1
}

const isLive = (run: MentionRun) => run.status === 'running' || run.status === 'waiting'

/** Live runs first, then newest. */
export function runsInMenuOrder(runs: readonly MentionRun[]): MentionRun[] {
  return [...runs].sort((a, b) => Number(isLive(b)) - Number(isLive(a)) || b.createdAt - a.createdAt)
}

/** The folders the files sit in, each once, without the files themselves. */
export function foldersOf(files: readonly string[]): string[] {
  const folders = new Set<string>()
  for (const file of files) {
    const parts = file.replaceAll('\\', '/').split('/')
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join('/'))
  }
  return [...folders]
}

/** The `@` menu: files and folders, a folder before files when its name matches as well. */
export function matchPathMentions(files: readonly string[], query: string): MentionOption[] {
  const q = query.toLowerCase().replaceAll('\\', '/')
  const fileRows = matchFiles(files, query).map((path): MentionOption => ({ kind: 'file', path }))
  if (!q) return fileRows
  const folders = foldersOf(files)
    .map((path) => {
      const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
      return { path, score: name.startsWith(q) ? 0 : name.includes(q) ? 1 : -1 }
    })
    .filter((f) => f.score >= 0)
    .sort((a, b) => a.score - b.score || a.path.length - b.path.length)
    .slice(0, 10)
  return [...folders.filter((f) => f.score === 0).map((f): MentionOption => ({ kind: 'folder', path: f.path })), ...fileRows, ...folders.filter((f) => f.score === 1).map((f): MentionOption => ({ kind: 'folder', path: f.path }))]
}

/** The `$` menu: skills, then connectors; with a query, names that start with it first. */
export function matchAbilityMentions(skills: readonly ChatCommand[], servers: readonly ChatMcpServer[], query: string): MentionOption[] {
  const q = query.toLowerCase()
  const rows: { option: MentionOption; name: string }[] = [
    ...skills.map((skill) => ({ option: { kind: 'skill', skill } as MentionOption, name: skill.name })),
    ...servers.map((server) => ({ option: { kind: 'mcp', server } as MentionOption, name: server.name }))
  ]
  if (!q) return rows.map((r) => r.option)
  return [0, 1].flatMap((score) => rows.filter((r) => serverScore(r.name, q) === score).map((r) => r.option))
}

/** The `#` menu: Zomfy things; with nothing typed, a few of each kind, live runs first. */
export function matchZomfyMentions(sources: ZomfySources, query: string): MentionOption[] {
  const q = query.toLowerCase()
  const rows: { option: MentionOption; name: string }[][] = [
    sources.threads.map((thread) => ({ option: { kind: 'thread', thread }, name: thread.title })),
    runsInMenuOrder(sources.runs).map((run) => ({ option: { kind: 'run', run }, name: run.workflowName })),
    sources.workflows.map((workflow) => ({ option: { kind: 'workflow', workflow }, name: workflow.name })),
    sources.worktrees.map((worktree) => ({ option: { kind: 'worktree', worktree }, name: worktree.name })),
    sources.branches.map((branch) => ({ option: { kind: 'branch', branch }, name: branch.name })),
    sources.projects.map((project) => ({ option: { kind: 'project', project }, name: project.name }))
  ]
  if (!q) return rows.flatMap((kind) => kind.slice(0, MAX_KIND_ROWS).map((r) => r.option))
  return [0, 1].flatMap((score) => rows.flatMap((kind) => kind.filter((r) => serverScore(r.name, q) === score).map((r) => r.option)))
}
