import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, parse, resolve } from 'node:path'
import {
  DEFAULT_WORKTREE_CLEANUP_POLICY,
  type CleanupCandidate,
  type CleanupList,
  type CleanupRun,
  type LeftoverFolder,
  type Project,
  type TerminalInfo,
  type Folder,
  type WorktreeCleanupPolicy
} from '@zomfy/protocol'
import { git } from './git-cli.ts'
import { log } from './log.ts'
import { removeTree } from './safe-remove.ts'
import { inspectFolderChanges, folderSummary } from './folder-git-summary'
import type { ProjectRegistry } from './project-registry'
import { measureTree, type FolderSizes } from './folder-sizes'
import { sanitizeFolderName } from './worktree-naming.ts'
import { inspectLayout, unlinkLinksUnder } from './repo-layout.ts'

// Cleaning up worktrees (spec worktree-skills-and-storage B4–B6): the dialog's list, Free space,
// leftover folders, and the policy the daemon runs by itself. Nothing with uncommitted, untracked or
// unpushed work is deleted, and nothing a turn, a terminal or a running split is using.

const DAY_MS = 24 * 60 * 60 * 1000

export interface CleanupSession {
  id: string
  folderId: string | null
  status: string
  createdAt: number
  lastActivityAt?: number
}

export interface CleanupDeps {
  folders: ProjectRegistry
  sizes: FolderSizes
  sessions: () => CleanupSession[]
  terminals: () => TerminalInfo[]
  closeTerminals: (folderId: string) => void
  /** Moves a chat out of a worktree about to go, and tells it why. */
  moveChat: (sessionId: string, folderId: string, notice: string) => Promise<void>
  /** Why a chat's folder must stay (its split parts merge there); null when it may go. */
  splitBusy: (sessionId: string) => string | null
  runArchiveHook: (project: Project, path: string) => Promise<void>
  hostPolicy: () => Promise<WorktreeCleanupPolicy | undefined>
  /** The project's worktree root, under which leftover folders are looked for. */
  worktreeRoot: (project: Project) => string
  /** Where the policy keeps when it first saw each worktree merged, and its last run. */
  statePath: string
  now?: () => number
}

interface PolicyState {
  mergedSince: Record<string, number>
  lastRun: CleanupRun | null
}

export class WorktreeCleanup {
  private state: PolicyState | null = null
  private timer: ReturnType<typeof setTimeout> | null = null
  private running: Promise<CleanupRun> | null = null

  constructor(private readonly deps: CleanupDeps) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now()
  }

  /** The policy runs 2 minutes after start and hourly; the timers never keep the process alive. */
  start(firstDelayMs = 2 * 60 * 1000, everyMs = 60 * 60 * 1000): void {
    const tick = (delay: number) => {
      this.timer = setTimeout(() => {
        void this.runPolicy()
          .catch((error) => log(`worktree cleanup failed: ${String(error)}`))
          .finally(() => tick(everyMs))
      }, delay)
      this.timer.unref?.()
    }
    tick(firstDelayMs)
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  async lastRun(): Promise<CleanupRun | null> {
    return (await this.load()).lastRun
  }

  // ── The dialog ──

  async list(projectId: string): Promise<CleanupList> {
    const project = (await this.deps.folders.snapshot()).projects.find((p) => p.id === projectId)
    if (!project) throw new Error(`Unknown project ${projectId}`)
    if (project.kind !== 'git') return { mergeTarget: null, candidates: [], leftovers: [] }
    const [base, target] = await Promise.all([this.deps.folders.baseRefOf(project), this.deps.folders.mergeTargetOf(project)])
    const own = this.worktreesOf(project.id)
    const sizes = new Map((await this.deps.sizes.get(own)).map((s) => [s.folderId, s]))
    const candidates: CleanupCandidate[] = []
    for (const folder of own) {
      const [summary, inspection] = folder.layout
        ? await inspectLayout(project, folder.layout).then((i) => [i, i] as const, () => [null, null] as const)
        : await Promise.all([folderSummary(folder, base, target).catch(() => null), inspectFolderChanges(folder, target).catch(() => null)])
      candidates.push({
        folderId: folder.id,
        merged: summary?.merged ?? false,
        modifiedFiles: inspection?.modifiedFiles ?? 0,
        untrackedFiles: inspection?.untrackedFiles ?? 0,
        unpushedCommits: inspection?.unpushedCommits ?? null,
        lastActivityAt: this.lastActivity(folder),
        busy: this.busy(folder),
        size: sizes.get(folder.id) ?? null
      })
    }
    candidates.sort((a, b) => (b.size?.total.ownBytes ?? 0) - (a.size?.total.ownBytes ?? 0))
    return {
      mergeTarget: target,
      candidates,
      leftovers: await this.leftovers(project),
      cacheElsewhere: await cacheOnOtherVolume(project, this.deps.worktreeRoot(project))
    }
  }

  /** Deletes a worktree's dependencies and build output (git-ignored ones only), keeping the rest. */
  async freeSpace(folderId: string): Promise<{ freedBytes: number }> {
    const { folder, project } = this.deps.folders.requireFolder(folderId)
    if (folder.isPrimary || project.kind !== 'git') throw new Error('Only a worktree can have its space freed')
    const busy = this.busy(folder)
    if (busy) throw new Error(busy === 'turn' ? 'A chat is working in this worktree.' : 'A terminal is running in this worktree.')
    const before = await this.deps.sizes.refresh(folder)
    const roots = await this.deps.sizes.freeableRoots(folder)
    for (const path of [...roots.dependencyRoots, ...roots.buildRoots]) {
      if (!(await ignoredByGit(folder.path, path))) continue
      await removeTree(path, { release: () => this.deps.closeTerminals(folder.id) })
    }
    await this.deps.folders.setSpaceFreed(folder.id, this.now())
    const after = await this.deps.sizes.refresh(folder)
    return { freedBytes: Math.max(0, before.total.ownBytes - after.total.ownBytes) }
  }

  async removeLeftover(projectId: string, path: string): Promise<void> {
    const project = (await this.deps.folders.snapshot()).projects.find((p) => p.id === projectId)
    if (!project) throw new Error(`Unknown project ${projectId}`)
    // Only a folder the list offered: never anything a caller names.
    const offered = (await this.leftovers(project, false)).some((l) => samePath(l.path, path))
    if (!offered) throw new Error(`${path} is not a leftover folder of ${project.name}`)
    // A thread's folder of repositories left behind holds links into main checkouts: they go as links first.
    await unlinkLinksUnder(path)
    await removeTree(path)
  }

  // ── The policy ──

  async runPolicy(): Promise<CleanupRun> {
    this.running ??= this.policyPass().finally(() => (this.running = null))
    return this.running
  }

  private async policyPass(): Promise<CleanupRun> {
    const state = await this.load()
    const host = { ...DEFAULT_WORKTREE_CLEANUP_POLICY, ...(await this.deps.hostPolicy()) }
    const run: CleanupRun = { at: this.now(), deleted: 0, freed: 0, freedBytes: 0, errors: [] }
    const snapshot = await this.deps.folders.snapshot()
    const known = new Set<string>()
    for (const project of snapshot.projects.filter((p) => p.kind === 'git' && existsSync(p.path))) {
      const policy = { ...host, ...project.cleanup }
      const primary = snapshot.folders.find((w) => w.projectId === project.id && w.isPrimary)
      const [base, target] = await Promise.all([this.deps.folders.baseRefOf(project), this.deps.folders.mergeTargetOf(project)])
      for (const folder of this.worktreesOf(project.id)) {
        known.add(folder.id)
        if (!existsSync(folder.path)) continue
        const summary = folder.layout
          ? await inspectLayout(project, folder.layout).catch(() => null)
          : await folderSummary(folder, base, target).catch(() => null)
        if (summary?.merged) state.mergedSince[folder.id] ??= this.now()
        else delete state.mergedSince[folder.id]
        if (policy.keepPinned && folder.pinned) continue
        if (this.busy(folder) || this.splitRunning(folder)) continue
        const idleFor = this.now() - this.lastActivity(folder)
        const mergedFor = summary?.merged ? this.now() - state.mergedSince[folder.id]! : -1
        try {
          if (policy.deleteMerged && primary && mergedFor >= policy.deleteMergedAfterDays * DAY_MS && idleFor >= policy.deleteMergedAfterDays * DAY_MS) {
            if (await this.deleteMerged(project, folder, primary, target)) {
              run.deleted++
              delete state.mergedSince[folder.id]
              known.delete(folder.id)
            }
            continue
          }
          if (policy.freeIdle && !folder.spaceFreedAt && idleFor >= policy.freeIdleAfterDays * DAY_MS) {
            const { freedBytes } = await this.freeSpace(folder.id)
            run.freed++
            run.freedBytes += freedBytes
          }
        } catch (error) {
          run.errors.push(`${folder.path}: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    }
    for (const id of Object.keys(state.mergedSince)) if (!known.has(id)) delete state.mergedSince[id]
    state.lastRun = run
    await this.save()
    if (run.deleted || run.freed || run.errors.length) log(`worktree cleanup: deleted ${run.deleted}, freed ${run.freed} (${run.freedBytes} bytes), ${run.errors.length} errors`)
    return run
  }

  /** Checks again right before deleting: anything uncommitted, untracked or unpushed keeps it. */
  private async deleteMerged(project: Project, folder: Folder, primary: Folder, target: string): Promise<boolean> {
    const inspection = folder.layout ? await inspectLayout(project, folder.layout) : await inspectFolderChanges(folder, target)
    if (inspection.modifiedFiles || inspection.untrackedFiles || inspection.unpushedCommits !== 0) return false
    const before = (await this.deps.sizes.get([folder])).at(0)?.total.ownBytes ?? 0
    const label = folder.branch ?? folder.name
    for (const session of this.deps.sessions().filter((s) => s.folderId === folder.id)) {
      await this.deps.moveChat(session.id, primary.id, `Zomfy removed the merged worktree ${label}; this chat moved to the main checkout`)
    }
    // A chat that could not move keeps the worktree.
    if (this.deps.sessions().some((s) => s.folderId === folder.id)) return false
    this.deps.closeTerminals(folder.id)
    await this.deps.runArchiveHook(project, folder.path)
    await this.deps.folders.removeFolder({ folderId: folder.id, deleteBranch: true })
    this.deps.sizes.forget(folder.id)
    log(`worktree cleanup deleted merged ${folder.path} (${before} bytes of its own)`)
    return true
  }

  // ── Facts about a worktree ──

  private worktreesOf(projectId: string): Folder[] {
    return this.deps.folders
      .projectFolders()
      .filter(({ folder, project }) => project.id === projectId && !folder.isPrimary && !folder.scratch)
      .map(({ folder: folder }) => folder)
  }

  /** The latest turn, terminal or creation in it. */
  lastActivity(folder: Folder): number {
    let latest = folder.createdAt
    for (const s of this.deps.sessions()) if (s.folderId === folder.id) latest = Math.max(latest, s.lastActivityAt ?? s.createdAt)
    for (const t of this.deps.terminals()) if (t.folderId === folder.id) latest = Math.max(latest, t.startedAt ?? t.createdAt, t.exitCode === null ? this.now() : 0)
    return latest
  }

  busy(folder: Folder): 'turn' | 'terminal' | null {
    if (this.deps.sessions().some((s) => s.folderId === folder.id && (s.status === 'working' || s.status === 'needs-you'))) return 'turn'
    if (this.deps.terminals().some((t) => t.folderId === folder.id && t.exitCode === null)) return 'terminal'
    return null
  }

  private splitRunning(folder: Folder): boolean {
    return this.deps.sessions().some((s) => s.folderId === folder.id && this.deps.splitBusy(s.id) !== null)
  }

  /** Folders under the project's worktree root that are no workspace and no git worktree. */
  private async leftovers(project: Project, measure = true): Promise<LeftoverFolder[]> {
    const root = this.deps.worktreeRoot(project)
    const names = await readdir(root).catch(() => [] as string[])
    const snapshot = await this.deps.folders.snapshot()
    const listed = await git(project.path, ['worktree', 'list', '--porcelain'], { quiet: true }).catch(() => '')
    const worktrees = [...listed.matchAll(/^worktree (.+)$/gm)].map((m) => resolve(m[1]!))
    const out: LeftoverFolder[] = []
    for (const name of names) {
      const path = join(root, name)
      if (!(await stat(path).then((s) => s.isDirectory(), () => false))) continue
      if (snapshot.folders.some((w) => samePath(w.path, path) || (w.layout && samePath(w.layout.root, path))) || worktrees.some((w) => samePath(w, path))) continue
      // A folder with a .git of its own is a checkout somebody may still use: never offered.
      if (existsSync(join(path, '.git'))) continue
      out.push({ path, size: measure ? (await measureTree(path).catch(() => null))?.total ?? null : null })
    }
    return out
  }

  private async load(): Promise<PolicyState> {
    if (this.state) return this.state
    const loaded = await readFile(this.deps.statePath, 'utf8')
      .then((text) => JSON.parse(text) as Partial<PolicyState>)
      .catch(() => ({}) as Partial<PolicyState>)
    this.state = { mergedSince: loaded.mergedSince ?? {}, lastRun: loaded.lastRun ?? null }
    return this.state
  }

  private async save(): Promise<void> {
    if (!this.state) return
    await mkdir(dirname(this.deps.statePath), { recursive: true })
    await writeFile(this.deps.statePath, JSON.stringify(this.state, null, 2))
  }
}

/** The project's folder of worktrees, as createWorkspace makes it. */
export function projectWorktreeRoot(project: Project, defaultRoot: string): string {
  return join(project.worktreeRoot || defaultRoot, sanitizeFolderName(project.name))
}

/** bun's cache, when the project uses bun and the cache sits on another volume than its worktrees. */
export async function cacheOnOtherVolume(project: Project, worktrees: string, env = process.env, home = homedir()): Promise<{ cache: string; worktrees: string } | null> {
  if (!existsSync(join(project.path, 'bun.lock')) && !existsSync(join(project.path, 'bun.lockb'))) return null
  const cache = env.BUN_INSTALL_CACHE_DIR || join(env.BUN_INSTALL || join(home, '.bun'), 'install', 'cache')
  const volume = (p: string) => parse(resolve(p)).root.toLowerCase()
  return volume(cache) === volume(worktrees) ? null : { cache, worktrees }
}

async function ignoredByGit(cwd: string, path: string): Promise<boolean> {
  return git(cwd, ['check-ignore', '-q', '--', path], { quiet: true }).then(
    () => true,
    () => false
  )
}

function samePath(a: string, b: string): boolean {
  const norm = (p: string) => resolve(p).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b)
}

/**
 * The note a freed worktree's next turn starts with: its setup script runs first when it has one;
 * otherwise the agent is told to put the dependencies back. Null when nothing was freed.
 */
export async function restoreFreedFolder(
  folders: ProjectRegistry,
  folderId: string | null,
  runSetup: (project: Project, path: string) => Promise<string | null>,
  hasSetup: (project: Project, path: string) => Promise<boolean>,
  notice: (title: string) => Promise<void>
): Promise<string | null> {
  if (!folderId) return null
  const found = folders.projectFolders().find((x) => x.folder.id === folderId)
  if (!found?.folder.spaceFreedAt) return null
  const { folder, project } = found
  await folders.setSpaceFreed(folder.id, null)
  if (await hasSetup(project, folder.path)) {
    await notice("Running the project's setup script to put back this worktree's dependencies")
    const failed = await runSetup(project, folder.path)
    if (!failed) return null
    return `Zomfy removed this worktree's node_modules and build output to save space and ran the project's setup script to put them back, which failed: ${failed}. Run it (or the install command) before building.`
  }
  return "Zomfy removed this worktree's node_modules and build output to save space; run the setup script or `bun install` before building."
}
