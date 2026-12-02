import { existsSync } from 'node:fs'
import { lstat, mkdir, readdir, realpath, rmdir, stat, symlink, unlink } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Project, ProjectKind, ProjectRepo, Workspace, WorkspaceInspection, WorkspaceLayout, WorkspaceRepo } from '@zomfy/protocol'
import { branchExists, currentBranch, git } from './git-cli.ts'
import { log } from './log.ts'
import { removeTree } from './safe-remove.ts'
import { copyWorktreeIncludesSafely } from './worktree-include.ts'
import { firstFreeCandidate } from './worktree-naming.ts'
import { sameFolder } from './folder-paths.ts'

// docs/specs/multi-repo-projects.md: a project may hold more repositories beside its own folder, and
// a thread's worktree is one folder mirroring their layout. What the thread changes is a git
// worktree on its branch; a repository holding one of those is a detached checkout; the rest are
// links to the main checkouts (junctions on Windows). Removal takes links away as links, first, and
// never deletes anything through one.

/** The project's own folder, as a repository path. */
export const OWN = '.'

export interface RepoEntry {
  /** As in ProjectRepo.path; "." for the project's own folder. */
  path: string
  kind: ProjectKind
  setup?: string
}

/** A project lists repositories beside its own folder. */
export function hasRepos(project: Project): boolean {
  return (project.repos?.length ?? 0) > 0
}

/** "a\\b/", "./a/b" → "a/b"; "" and "./" → ".". */
export function normalizeRepoPath(path: string): string {
  const parts: string[] = []
  for (const part of path.trim().replace(/\\/g, '/').split('/')) {
    if (!part || part === '.') continue
    if (part === '..' && parts.length > 0 && parts.at(-1) !== '..') parts.pop()
    else parts.push(part)
  }
  return parts.length ? parts.join('/') : OWN
}

/** The project's own folder first, then its repositories. */
export function projectRepos(project: Project): RepoEntry[] {
  return [{ path: OWN, kind: project.kind }, ...(project.repos ?? [])]
}

/** A repository's main checkout. */
export function repoMain(project: Project, repoPath: string): string {
  return resolve(project.path, ...normalizeRepoPath(repoPath).split('/'))
}

/** The repository threads start in: the project's choice when it is a git repository, else the first git one. */
export function startRepoOf(project: Project): string {
  const repos = projectRepos(project)
  const chosen = project.startRepo ? repos.find((r) => r.path === normalizeRepoPath(project.startRepo!)) : undefined
  if (chosen?.kind === 'git') return chosen.path
  return repos.find((r) => r.kind === 'git')?.path ?? OWN
}

/** The deepest folder holding the project's folder and every repository. */
export function layoutRootOf(project: Project): string {
  let root = resolve(project.path)
  for (const repo of project.repos ?? []) {
    const main = repoMain(project, repo.path)
    while (!within(main, root)) {
      const up = dirname(root)
      if (up === root) break
      root = up
    }
  }
  return root
}

/** A repository's place relative to the layout root, "/" separators; "" is the root itself. */
export function placeOf(project: Project, repoPath: string, root = layoutRootOf(project)): string {
  return relative(root, repoMain(project, repoPath)).split(sep).join('/')
}

export interface PlannedRepo extends RepoEntry {
  place: string
  mode: WorkspaceRepo['mode']
}

/**
 * Each repository's way into the thread's folder, outermost first: the ones the thread changes are
 * worktrees, a repository holding one of those is a checkout (a plain folder when it is no git
 * repository), the rest are links. A repository inside a linked one is reached through that link.
 */
export function planLayout(project: Project, startIn: string, changes: string[] = []): PlannedRepo[] {
  const root = layoutRootOf(project)
  const repos = projectRepos(project).map((r) => ({ ...r, place: placeOf(project, r.path, root) }))
  const byPath = new Map(repos.map((r) => [r.path, r]))
  const start = byPath.get(normalizeRepoPath(startIn))
  if (!start) throw new Error(`${startIn} is not one of the project's repositories (${repos.map((r) => r.path).join(', ')})`)
  if (start.kind !== 'git') throw new Error(`${start.path} is not a git repository, so a thread cannot start in it`)
  const wanted = new Set([start.path])
  for (const change of changes) {
    const repo = byPath.get(normalizeRepoPath(change))
    if (!repo) throw new Error(`${change} is not one of the project's repositories`)
    if (repo.kind !== 'git') throw new Error(`${repo.path} is not a git repository, so it cannot be checked out on a branch`)
    wanted.add(repo.path)
  }
  const worktreePlaces = repos.filter((r) => wanted.has(r.path)).map((r) => r.place)
  const sorted = [...repos].sort((a, b) => depth(a.place) - depth(b.place))
  const planned: PlannedRepo[] = []
  for (const repo of sorted) {
    let mode: WorkspaceRepo['mode']
    if (wanted.has(repo.path)) mode = 'worktree'
    else if (worktreePlaces.some((p) => holds(repo.place, p))) mode = repo.kind === 'git' ? 'checkout' : 'folder'
    else mode = 'link'
    planned.push({ ...repo, mode })
  }
  return planned
}

/** Whether `outer` strictly holds `inner` (both places). */
function holds(outer: string, inner: string): boolean {
  if (outer === inner) return false
  return outer === '' || inner.startsWith(`${outer}/`)
}

function depth(place: string): number {
  return place === '' ? 0 : place.split('/').length
}

function within(path: string, root: string): boolean {
  const rel = relative(root, path)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

// ── Links ──

/** A directory junction on Windows (no administrator needed), a symlink elsewhere. */
export async function makeLink(target: string, path: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await symlink(target, path, process.platform === 'win32' ? 'junction' : 'dir')
}

/**
 * Takes away the link at `path`, as a link: never what it points to. Does nothing unless `path` is
 * itself a link and sits in a real folder under `root` (not reached through another link).
 */
export async function removeLink(path: string, root: string): Promise<boolean> {
  const info = await lstat(path).catch(() => null)
  if (!info?.isSymbolicLink()) return false
  const parent = await realpath(dirname(path)).catch(() => null)
  const realRoot = await realpath(root).catch(() => resolve(root))
  if (!parent || !within(parent, realRoot)) {
    log(`left ${path} alone: it is reached through another link`)
    return false
  }
  // unlink takes a junction or symlink away on every platform Bun runs on; rmdir is the fallback for a junction.
  await unlink(path).catch(async () => rmdir(path))
  if (await lstat(path).then(() => true, () => false)) throw new Error(`Could not take away the link ${path}`)
  return true
}

/** Every link under `root`, down to `maxDepth` folders, taken away as a link; links are never followed. */
export async function unlinkLinksUnder(root: string, maxDepth = 6): Promise<string[]> {
  const removed: string[] = []
  const walk = async (dir: string, level: number): Promise<void> => {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const path = join(dir, entry.name)
      if (entry.isSymbolicLink() || (await lstat(path).then((s) => s.isSymbolicLink(), () => false))) {
        if (await removeLink(path, root).catch(() => false)) removed.push(path)
        continue
      }
      if (!entry.isDirectory() || level >= maxDepth || entry.name === '.git' || entry.name === 'node_modules') continue
      await walk(path, level + 1)
    }
  }
  if (await lstat(root).then((s) => s.isDirectory() && !s.isSymbolicLink(), () => false)) await walk(root, 1)
  return removed
}

// ── Making a thread's folder ──

export interface LayoutRequest {
  /** The thread's folder; must not exist yet. */
  root: string
  branch: string
  startIn: string
  changes?: string[]
  /** Base ref for the start repository; the others branch from their own default base. */
  startBase: string
  defaultBase(main: string): Promise<string>
}

const addWorktree = (main: string, args: string[]) => git(main, ['-c', 'core.longpaths=true', 'worktree', 'add', ...args])

/** Creates the thread's folder; on failure, whatever it made is taken away again. */
export async function createLayout(project: Project, request: LayoutRequest): Promise<WorkspaceLayout> {
  if (existsSync(request.root)) throw new Error(`${request.root} already exists`)
  const planned = planLayout(project, request.startIn, request.changes)
  const layout: WorkspaceLayout = { root: request.root, repos: [] }
  await mkdir(dirname(request.root), { recursive: true })
  try {
    for (const repo of planned) {
      const folder = repo.place ? join(request.root, ...repo.place.split('/')) : request.root
      const main = repoMain(project, repo.path)
      // Already there: reached through a linked repository holding it.
      if (repo.mode === 'link' && layout.repos.some((r) => r.mode === 'link' && holds(placeIn(layout, r), repo.place))) {
        layout.repos.push({ path: repo.path, folder, mode: 'link', branch: null })
        continue
      }
      await assertFree(folder, repo.path)
      if (repo.mode === 'worktree') {
        const base = repo.path === normalizeRepoPath(request.startIn) ? request.startBase : await request.defaultBase(main)
        const branch = await freeBranch(main, request.branch)
        await addWorktree(main, ['--no-track', '-b', branch, folder, base])
        await copyWorktreeIncludesSafely(main, folder)
        layout.repos.push({ path: repo.path, folder, mode: 'worktree', branch })
      } else if (repo.mode === 'checkout') {
        await addWorktree(main, ['--detach', folder, await request.defaultBase(main)])
        layout.repos.push({ path: repo.path, folder, mode: 'checkout', branch: null })
      } else if (repo.mode === 'folder') {
        await mkdir(folder, { recursive: true })
        layout.repos.push({ path: repo.path, folder, mode: 'folder', branch: null })
      } else {
        await makeLink(main, folder)
        layout.repos.push({ path: repo.path, folder, mode: 'link', branch: null })
      }
    }
  } catch (error) {
    log(`making ${request.root} failed, taking it away: ${String(error)}`)
    await removeLayout(project, layout, { force: true, deleteBranch: true }).catch((e) => log(`could not take away ${request.root}: ${String(e)}`))
    throw error
  }
  log(`created layout ${request.root}: ${layout.repos.map((r) => `${r.path}=${r.mode}`).join(', ')}`)
  return layout
}

function placeIn(layout: WorkspaceLayout, repo: WorkspaceRepo): string {
  return relative(layout.root, repo.folder).split(sep).join('/')
}

/** A repository's place must be free: a holder's tracked files there mean it is no separate repository. */
async function assertFree(folder: string, repoPath: string): Promise<void> {
  const entries = await readdir(folder).catch(() => null)
  if (entries && entries.length > 0) {
    throw new Error(`${repoPath} is in the files of the repository around it (${folder} is not empty); a nested repository must be ignored by its holder`)
  }
  if (entries) await rmdir(folder).catch(() => undefined)
}

/** `branch`, or `branch-2`… when the repository already has it. */
async function freeBranch(main: string, branch: string): Promise<string> {
  if (!(await branchExists(main, branch))) return branch
  const at = branch.lastIndexOf('/')
  const prefix = at >= 0 ? branch.slice(0, at + 1) : ''
  const name = await firstFreeCandidate(branch.slice(at + 1), async (c) => !(await branchExists(main, prefix + c)))
  return prefix + name
}

// ── Taking it away ──

export interface RemoveLayoutOptions {
  force?: boolean
  deleteBranch?: boolean
}

/**
 * Links first (as links; every main checkout must still be there after), then any other link in the
 * folder, then the worktrees innermost first, then what is left. Changes in a worktree stop it before
 * anything is deleted, unless forced.
 */
export async function removeLayout(project: Project, layout: WorkspaceLayout, options: RemoveLayoutOptions = {}): Promise<void> {
  const checkouts = layout.repos.filter((r) => r.mode === 'worktree' || r.mode === 'checkout')
  if (!options.force) {
    for (const repo of checkouts) {
      if (!existsSync(repo.folder)) continue
      const status = await git(repo.folder, ['status', '--porcelain'], { quiet: true }).catch(() => '')
      if (status.trim()) throw new Error(`${repo.path} (${repo.folder}) contains modified or untracked files, use --force to delete it`)
    }
  }
  for (const repo of layout.repos.filter((r) => r.mode === 'link')) {
    await removeLink(repo.folder, layout.root)
    const main = repoMain(project, repo.path)
    if (!existsSync(main)) log(`warning: ${main} is missing after taking away the link ${repo.folder}`)
  }
  await unlinkLinksUnder(layout.root)
  for (const repo of [...checkouts].reverse()) {
    const main = repoMain(project, repo.path)
    await git(main, ['-c', 'core.longpaths=true', 'worktree', 'remove', ...(options.force ? ['--force'] : []), repo.folder]).catch(async (error) => {
      const message = String(error)
      if (/is not a working tree/.test(message)) return
      if (!options.force && /modified or untracked|is locked|use --force/i.test(message)) throw error
      log(`git could not delete ${repo.folder}, removing it directly: ${message}`)
      await unlinkLinksUnder(repo.folder)
      await removeTree(repo.folder)
    })
    await git(main, ['worktree', 'prune'], { quiet: true }).catch(() => undefined)
  }
  if (existsSync(layout.root)) {
    await unlinkLinksUnder(layout.root)
    await removeTree(layout.root)
  }
  if (options.deleteBranch) {
    for (const repo of layout.repos.filter((r) => r.mode === 'worktree' && r.branch)) {
      await git(repoMain(project, repo.path), ['branch', options.force ? '-D' : '-d', '--', repo.branch!], { quiet: true }).catch((error) =>
        log(`kept branch ${repo.branch} in ${repo.path}: ${String(error)}`)
      )
    }
  }
}

// ── Claiming a repository ──

/** Turns a linked or checked-out repository of the thread into a worktree on its branch. */
export async function claimRepo(
  project: Project,
  workspace: Workspace,
  repoPath: string,
  defaultBase: (main: string) => Promise<string>
): Promise<{ layout: WorkspaceLayout; repo: WorkspaceRepo }> {
  const layout = workspace.layout
  if (!layout) throw new Error('This thread has no layout of repositories; claim another worktree with workspaceId instead.')
  const path = normalizeRepoPath(repoPath)
  const index = layout.repos.findIndex((r) => r.path === path)
  const entry = layout.repos[index]
  if (!entry) throw new Error(`${repoPath} is not a repository of this thread (${layout.repos.map((r) => r.path).join(', ')})`)
  if (entry.mode === 'worktree') return { layout, repo: entry }
  if (entry.mode === 'folder') throw new Error(`${entry.path} is not a git repository, so it cannot be checked out on a branch`)
  const holder = layout.repos.find((r) => r !== entry && r.mode === 'link' && holds(placeIn(layout, r), placeIn(layout, entry)))
  if (holder) throw new Error(`${entry.path} is reached through the link of ${holder.path}; claim ${holder.path} first`)
  const main = repoMain(project, entry.path)
  const name = workspace.branch ?? workspace.name
  const branch = await freeBranch(main, name)
  if (entry.mode === 'checkout') {
    await git(entry.folder, ['switch', '-c', branch])
  } else {
    await removeLink(entry.folder, layout.root)
    try {
      await addWorktree(main, ['--no-track', '-b', branch, entry.folder, await defaultBase(main)])
      await copyWorktreeIncludesSafely(main, entry.folder)
    } catch (error) {
      await makeLink(main, entry.folder).catch(() => undefined)
      throw error
    }
  }
  const repo: WorkspaceRepo = { ...entry, mode: 'worktree', branch }
  const repos = [...layout.repos]
  repos[index] = repo
  return { layout: { ...layout, repos }, repo }
}

// ── Facts ──

/** The worktree repositories' changes summed, each against its main checkout's branch. */
export async function inspectLayout(project: Project, layout: WorkspaceLayout): Promise<WorkspaceInspection & { merged: boolean }> {
  let modifiedFiles = 0
  let untrackedFiles = 0
  let unpushedCommits: number | null = 0
  let merged = true
  for (const repo of layout.repos.filter((r) => r.mode === 'worktree')) {
    const status = await git(repo.folder, ['status', '--porcelain=v1', '--untracked-files=all'], { quiet: true }).catch(() => '')
    for (const line of status.split('\n')) {
      if (!line) continue
      if (line.startsWith('??')) untrackedFiles++
      else modifiedFiles++
    }
    const target = await currentBranch(repoMain(project, repo.path))
    const ahead = target
      ? await git(repo.folder, ['rev-list', '--count', `${target}..HEAD`], { quiet: true }).then(Number, () => null)
      : null
    if (ahead === null) unpushedCommits = null
    else if (unpushedCommits !== null) unpushedCommits += ahead
    if (ahead !== 0) merged = false
  }
  if (modifiedFiles || untrackedFiles) merged = false
  return { modifiedFiles, untrackedFiles, unpushedCommits, merged }
}

/** What the agent is told about its folder. */
export function layoutPrompt(project: Project, workspace: Workspace): string | null {
  const layout = workspace.layout
  if (!layout) return null
  const lines = layout.repos.map((repo) => {
    const name = repo.path === OWN ? `${project.name} (the project's own folder)` : repo.path
    const here = sameFolder(repo.folder, workspace.path) ? ' This is your working folder.' : ''
    switch (repo.mode) {
      case 'worktree':
        return `- ${name}: ${repo.folder} is a git worktree on branch ${repo.branch}; yours to change.${here}`
      case 'checkout':
        return `- ${name}: ${repo.folder} is a read-only checkout that holds other repositories; call claim_worktree with repo "${repo.path}" to change it on your branch.`
      case 'folder':
        return `- ${name}: ${repo.folder} is a plain folder holding the repositories inside it.`
      default:
        return `- ${name}: ${repo.folder} is a read-only link to the main checkout ${repoMain(project, repo.path)}; never change files through it. Call claim_worktree with repo "${repo.path}" to get a worktree of it on your branch.`
    }
  })
  return [
    `Zomfy: this project holds several repositories, and this thread's folder ${layout.root} mirrors their layout, so relative paths between them work:`,
    ...lines,
    'finish_worktree merges (or opens pull requests for) every repository on your branch that has commits.',
  ].join('\n')
}

// ── Finding repositories ──

/** Git repositories (a `.git` folder of their own) under `root`, as relative paths; worktrees and submodules (a `.git` file) are left out. */
export async function findNestedRepos(root: string, maxDepth = 3): Promise<string[]> {
  const found: string[] = []
  const walk = async (dir: string, rel: string, level: number): Promise<void> => {
    if (level > maxDepth) return
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue
      if (entry.name === '.git' || entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      const path = join(dir, entry.name)
      const relPath = rel ? `${rel}/${entry.name}` : entry.name
      const gitDir = await stat(join(path, '.git')).catch(() => null)
      if (gitDir?.isDirectory()) found.push(relPath)
      await walk(path, relPath, level + 1)
    }
  }
  await walk(resolve(root), '', 1)
  return found.sort()
}

/** A repository's kind: git only when the folder is a repository's own top, not a folder inside one. */
export async function repoKind(folder: string): Promise<ProjectKind> {
  const top = await git(folder, ['rev-parse', '--show-toplevel'], { quiet: true }).catch(() => null)
  return top && sameFolder(resolve(folder, top), folder) ? 'git' : 'folder'
}

/** Checks and normalises a project's repositories as Project Settings sends them. */
export async function validateRepos(project: Project, repos: (Partial<ProjectRepo> & { path: string })[]): Promise<ProjectRepo[]> {
  const out: ProjectRepo[] = []
  for (const raw of repos) {
    const path = normalizeRepoPath(isAbsolute(raw.path.trim()) ? relative(project.path, raw.path.trim()) : raw.path)
    if (path === OWN) throw new Error("The project's own folder is always one of its repositories")
    if (out.some((r) => r.path === path)) continue
    const main = repoMain(project, path)
    const isFolder = await stat(main).then((s) => s.isDirectory(), () => false)
    if (!isFolder) throw new Error(`${main} is not a folder on this host`)
    const setup = raw.setup?.trim()
    out.push({ path, kind: await repoKind(main), ...(setup ? { setup } : {}) })
  }
  return out
}
