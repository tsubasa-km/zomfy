import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, realpath, rm, writeFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { patchProjectSettings } from './project-settings-patch.ts'
import type {
  BranchList,
  CreateFolderParams,
  HarnessState,
  Project,
  ProjectGroup,
  ProjectPatch,
  RemoveFolderParams,
  Folder,
  FolderPatch
} from '@zomfy/protocol'
import { NOT_A_GIT_REPOSITORY } from '@zomfy/protocol'
import { branchExists, currentBranch, defaultBaseRef, git, gitUserName, isGitRepository, listWorktrees, localBranches } from './git-cli.ts'
import { branchPrefixFromUserName, firstFreeCandidate, sanitizeFolderName } from './worktree-naming.ts'
import { log } from './log.ts'
import { HARNESS_HOME, FOLDER_ROOT } from './harness-home.ts'
import { moveToTrash } from './host-trash.ts'
import { copyWorktreeIncludesSafely } from './worktree-include.ts'
import { removeTree } from './safe-remove.ts'
import { unlinkSkillLinks } from './bundled-skills.ts'
import { sameFolder } from './folder-paths.ts'
import { HostIdentity, hostInfo } from './host-id.ts'
import { claimRepo, createLayout, hasRepos, normalizeRepoPath, OWN, removeLayout, repoMain, startRepoOf, validateRepos } from './repo-layout.ts'

const STATE_PATH = join(HARNESS_HOME, 'state.json')
const FLOATING_FALLBACK = join(HARNESS_HOME, 'floating-workspace')
const SCRATCH_ROOT = join(HARNESS_HOME, 'scratch')
/**
 * A host's floating folder, named after the host so it stays unique across hosts
 * (docs/specs/floating-panel-without-project.md).
 */
export function floatingFolderIdOf(hostId: string): string {
  return `floating-${hostId}`
}
/** Where a project with repositories keeps its threads' folders: short, as each repository nests a level deeper (docs/specs/multi-repo-projects.md). */
export const LAYOUT_WORKTREE_ROOT = join(HARNESS_HOME, 'worktrees')

/** The folder a project's worktrees go under: its own setting, else the default for its kind. */
export function worktreeBaseOf(project: Project): string {
  return project.worktreeRoot || (hasRepos(project) ? LAYOUT_WORKTREE_ROOT : FOLDER_ROOT)
}

interface PersistedState {
  projects: Project[]
  folders: Folder[]
  projectGroups: ProjectGroup[]
  floatingCwd: string
}

export class ProjectRegistry {
  private state: PersistedState = { projects: [], folders: [], projectGroups: [], floatingCwd: '' }
  private readonly listeners = new Set<(state: HarnessState) => void>()
  private readonly worktreeListeners = new Set<(folder: Folder, project: Project) => Promise<void>>()

  /**
   * This host's floating folder, named once as the daemon starts: after New host id it keeps its name
   * until the next start, which moves its threads to the new one (SessionRegistry.adoptFloatingFolder).
   */
  readonly floatingFolderId: string

  /** `statePath` is for tests, which must never write the person's own state; the host's id lives beside it. */
  constructor(
    private readonly statePath = STATE_PATH,
    readonly identity = new HostIdentity(dirname(statePath))
  ) {
    this.floatingFolderId = floatingFolderIdOf(identity.id)
  }

  async load(): Promise<void> {
    try {
      this.state = { ...this.state, ...JSON.parse(await readFile(this.statePath, 'utf8')) }
    } catch {
      // First run: nothing saved yet.
    }
  }

  /** Hears each git worktree createWorkspace makes, before it returns (bundled skills link into it). */
  onWorktreeCreated(listener: (folder: Folder, project: Project) => Promise<void>): () => void {
    this.worktreeListeners.add(listener)
    return () => this.worktreeListeners.delete(listener)
  }

  /** Turns a bundled skill on for these agents in the project (none turns it off). */
  async setBundledSkill(projectId: string, name: string, agents: string[]): Promise<Project> {
    const project = this.requireProject(projectId)
    const next = { ...project.bundledSkills }
    if (agents.length > 0) next[name] = [...new Set(agents)]
    else delete next[name]
    if (Object.keys(next).length > 0) project.bundledSkills = next
    else delete project.bundledSkills
    await this.save()
    return project
  }

  onChange(listener: (state: HarnessState) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  async snapshot(): Promise<HarnessState> {
    return {
      host: hostInfo(this.identity.id),
      projects: this.state.projects,
      folders: [await this.floatingFolder(), ...this.state.folders],
      floatingFolderId: this.floatingFolderId,
      projectGroups: this.state.projectGroups
    }
  }

  /** Workspaces with a project, for the git summaries. */
  projectFolders(): { folder: Folder; project: Project }[] {
    return this.state.folders.flatMap((folder) => {
      const project = this.state.projects.find((p) => p.id === folder.projectId)
      return project ? [{ folder, project }] : []
    })
  }

  requireFolder(folderId: string): { folder: Folder; project: Project } {
    const folder = this.state.folders.find((w) => w.id === folderId)
    if (!folder) throw new Error(`Unknown workspace ${folderId}`)
    return { folder, project: this.requireProject(folder.projectId!) }
  }

  /** The project's configured base, else Orca's default chain. */
  async baseRefOf(project: Project): Promise<string> {
    return project.defaultBaseRef || (await defaultBaseRef(project.path))
  }

  /**
   * The branch work is finished into, which "merged" is judged against: the project's override, else
   * the main checkout's current branch (what finish_worktree merges into), else the base ref.
   */
  async mergeTargetOf(project: Project): Promise<string> {
    if (project.mergeTarget) return project.mergeTarget
    const primary = this.state.folders.find((w) => w.projectId === project.id && w.isPrimary)
    const branch = primary && existsSync(primary.path) ? await currentBranch(primary.path) : null
    return branch || (await this.baseRefOf(project))
  }

  /** The workspace whose folder is `path`, as stored. */
  folderAt(path: string): Folder | undefined {
    return this.state.folders.find((w) => samePath(w.path, path))
  }

  isScratch(folderId: string | null): boolean {
    return this.state.folders.some((w) => w.id === folderId && w.scratch)
  }

  folderPath(folderId: string): string | null {
    if (folderId === this.floatingFolderId) return this.state.floatingCwd || homedir()
    return this.state.folders.find((w) => w.id === folderId)?.path ?? null
  }

  /** `displayName` names a project this adds; one already added keeps its own. */
  async addProject(path: string, options: { requireGit?: boolean; displayName?: string; repos?: string[] } = {}): Promise<Project> {
    // realpath expands Windows 8.3 short names (SUZUKI~1), which would otherwise add the folder twice.
    const absolute = await realpath(resolve(path)).catch(() => resolve(path))
    const isDirectory = await stat(absolute).then((s) => s.isDirectory(), () => false)
    if (!isDirectory) throw new Error(`${absolute} is not a folder on this host`)
    const existing = this.state.projects.find((p) => samePath(p.path, absolute))
    if (existing) return existing

    const isGit = await isGitRepository(absolute)
    // The client confirms before adding a folder without git features (Orca's NonGitFolderDialog).
    if (!isGit && options.requireGit) throw new Error(`${NOT_A_GIT_REPOSITORY}: ${absolute}`)
    const root = isGit ? resolve(absolute, await git(absolute, ['rev-parse', '--show-toplevel'])) : absolute
    const existingRoot = this.state.projects.find((p) => samePath(p.path, root))
    if (existingRoot) return existingRoot
    const project: Project = {
      id: crypto.randomUUID(),
      name: basename(root).replace(/\.git$/, ''),
      path: root,
      kind: isGit ? 'git' : 'folder',
      sortOrder: Math.max(-1, ...this.state.projects.map((p) => p.sortOrder ?? 0)) + 1
    }
    const displayName = options.displayName?.trim()
    if (displayName && displayName !== project.name) project.displayName = displayName
    if (options.repos?.length) {
      const repos = await validateRepos(project, options.repos.map((path) => ({ path })))
      if (repos.length > 0) project.repos = repos
    }
    this.state.projects.push(project)
    // The project's own checkout is always a workspace, like Orca's main worktree.
    this.state.folders.push({
      id: crypto.randomUUID(),
      projectId: project.id,
      name: project.name,
      path: root,
      branch: isGit ? await currentBranch(root) : null,
      isPrimary: true,
      createdAt: Date.now()
    })
    // Worktrees made elsewhere (Orca, the git CLI) are workspaces too, as Orca lists them.
    if (isGit) {
      for (const worktree of await listWorktrees(root)) {
        if (samePath(worktree.path, root)) continue
        this.state.folders.push({
          id: crypto.randomUUID(),
          projectId: project.id,
          name: basename(worktree.path),
          path: worktree.path,
          branch: worktree.branch,
          isPrimary: false,
          createdAt: Date.now()
        })
      }
    }
    await this.save()
    return project
  }

  /**
   * Points a project at another folder on this host (moved or renamed on disk); nothing moves on disk.
   * Its main checkout follows; worktrees elsewhere stay. Returns that checkout, now at the new path.
   */
  async relocateProject(projectId: string, path: string): Promise<{ project: Project; primary: Folder | null }> {
    const project = this.requireProject(projectId)
    const absolute = await realpath(resolve(path)).catch(() => resolve(path))
    const isDirectory = await stat(absolute).then((s) => s.isDirectory(), () => false)
    if (!isDirectory) throw new Error(`${absolute} is not a folder on this host`)
    const isGit = await isGitRepository(absolute)
    const root = isGit ? resolve(absolute, await git(absolute, ['rev-parse', '--show-toplevel'])) : absolute
    const other = this.state.projects.find((p) => p.id !== projectId && samePath(p.path, root))
    if (other) throw new Error(`${root} is already the project ${other.displayName ?? other.name}`)
    const primary = this.state.folders.find((w) => w.projectId === projectId && w.isPrimary) ?? null
    if (samePath(project.path, root)) return { project, primary }
    const oldName = project.name
    project.path = root
    project.name = basename(root).replace(/\.git$/, '')
    project.kind = isGit ? 'git' : 'folder'
    if (primary) {
      primary.path = root
      if (primary.name === oldName) primary.name = project.name
      primary.branch = isGit ? await currentBranch(root) : null
    }
    // A repository that moved leaves its worktrees pointing at the old place, and they at it; git relinks both.
    if (isGit) {
      const worktrees = this.state.folders.filter((w) => w.projectId === projectId && !w.isPrimary && existsSync(w.path)).map((w) => w.path)
      await git(root, ['worktree', 'repair', ...worktrees], { quiet: true }).catch(() => '')
    }
    await this.save()
    return { project, primary }
  }

  /** The project's folder has become a git repository (split_work made it one): a git project whose new threads stay in its main checkout. */
  async becomeGit(projectId: string): Promise<Project> {
    const project = this.requireProject(projectId)
    if (!(await isGitRepository(project.path))) throw new Error(`${project.path} is not a git repository`)
    const branch = await currentBranch(project.path)
    for (const folder of this.state.folders) if (folder.projectId === projectId && samePath(folder.path, project.path)) folder.branch = branch
    project.kind = 'git'
    project.newThreadWorktrees = false
    await this.save()
    return project
  }

  async removeProject(projectId: string): Promise<void> {
    // Worktrees on disk are kept; only the harness forgets the project.
    this.state.projects = this.state.projects.filter((p) => p.id !== projectId)
    this.state.folders = this.state.folders.filter((w) => w.projectId !== projectId)
    await this.save()
  }

  /** A project that is only this folder stops being one; the folder stays, with its chats, as a place of no project. */
  async leaveProject(folderId: string): Promise<Folder> {
    const folder = this.state.folders.find((w) => w.id === folderId)
    if (!folder?.projectId) throw new Error(`Workspace ${folderId} is not in a project`)
    if (this.state.folders.some((w) => w.projectId === folder.projectId && w !== folder)) throw new Error(`${folder.path} has other workspaces in its project`)
    this.state.projects = this.state.projects.filter((p) => p.id !== folder.projectId)
    Object.assign(folder, { projectId: null, isPrimary: false })
    await this.save()
    return folder
  }

  async listBranches(projectId: string): Promise<BranchList> {
    const project = this.requireProject(projectId)
    if (project.kind !== 'git') return { current: null, branches: [], remoteBranches: [] }
    const remotes = await git(project.path, ['for-each-ref', '--format=%(refname:short)', 'refs/remotes'], {
      quiet: true
    }).catch(() => '')
    return {
      current: await currentBranch(project.path),
      branches: await localBranches(project.path),
      remoteBranches: remotes.split('\n').filter((r) => r && !r.endsWith('/HEAD')),
      defaultBaseRef: await this.baseRefOf(project),
      checkedOut: (await listWorktrees(project.path)).flatMap((w) => (w.branch ? [w.branch] : []))
    }
  }

  async updateProject(projectId: string, patch: ProjectPatch): Promise<Project> {
    const project = this.requireProject(projectId)
    for (const key of ['displayName', 'defaultBaseRef', 'worktreeRoot', 'groupId', 'mergeTarget'] as const) {
      if (!(key in patch)) continue
      const value = patch[key]?.trim()
      if (value) project[key] = value
      else delete project[key]
    }
    if ('finishWith' in patch) {
      if (patch.finishWith === 'merge' || patch.finishWith === 'pull-request') project.finishWith = patch.finishWith
      else delete project.finishWith
    }
    // Only an explicit false is kept: unset is the default, which allows the tool.
    for (const key of ['agentWorkflows', 'agentSplitWork', 'newThreadWorktrees'] as const) {
      if (!(key in patch)) continue
      if (patch[key] === false) project[key] = false
      else delete project[key]
    }
    if ('cleanup' in patch) {
      const cleanup = Object.fromEntries(Object.entries(patch.cleanup ?? {}).filter(([, v]) => v !== undefined && v !== null))
      if (Object.keys(cleanup).length > 0) project.cleanup = cleanup
      else delete project.cleanup
    }
    // docs/specs/project-hosting-accounts.md: a well-formed account, else back to the CLI's active one.
    if ('hostingAccount' in patch) {
      const account = patch.hostingAccount
      if (account && (account.provider === 'github' || account.provider === 'gitlab') && account.host?.trim() && account.login?.trim()) {
        project.hostingAccount = { provider: account.provider, host: account.host.trim().toLowerCase(), login: account.login.trim() }
      } else delete project.hostingAccount
    }
    // docs/specs/multi-repo-projects.md: checked and normalised; none is a one-repository project again.
    if ('repos' in patch) {
      const repos = await validateRepos(project, patch.repos ?? [])
      if (repos.length > 0) project.repos = repos
      else delete project.repos
    }
    if ('startRepo' in patch || 'repos' in patch) {
      const start = 'startRepo' in patch ? patch.startRepo : project.startRepo
      const path = start ? normalizeRepoPath(start) : OWN
      if (path !== OWN && !project.repos?.some((r) => r.path === path)) {
        if ('startRepo' in patch) throw new Error(`${start} is not one of the project's repositories`)
        delete project.startRepo
      } else if (path === OWN) delete project.startRepo
      else project.startRepo = path
    }
    if ('hooks' in patch) {
      const setup = patch.hooks?.setup?.trim()
      const archive = patch.hooks?.archive?.trim()
      if (setup || archive) project.hooks = { ...(setup ? { setup } : {}), ...(archive ? { archive } : {}) }
      else delete project.hooks
    }
    patchProjectSettings(project, patch)
    await this.save()
    return project
  }

  async reorderProjects(projectIds: string[]): Promise<void> {
    projectIds.forEach((id, index) => {
      const project = this.state.projects.find((p) => p.id === id)
      if (project) project.sortOrder = index
    })
    await this.save()
  }

  async reorderFolders(folderIds: string[]): Promise<void> {
    folderIds.forEach((id, index) => {
      const folder = this.state.folders.find((w) => w.id === id)
      if (folder) folder.sortOrder = index
    })
    await this.save()
  }

  async createProjectGroup(name: string, projectIds: string[] = []): Promise<ProjectGroup> {
    const group: ProjectGroup = {
      id: crypto.randomUUID(),
      name: name.trim() || 'Group',
      sortOrder: this.state.projectGroups.length
    }
    this.state.projectGroups.push(group)
    for (const project of this.state.projects) if (projectIds.includes(project.id)) project.groupId = group.id
    await this.save()
    return group
  }

  async updateProjectGroup(
    groupId: string,
    patch: Partial<Pick<ProjectGroup, 'name' | 'collapsed'>>
  ): Promise<ProjectGroup> {
    const group = this.state.projectGroups.find((g) => g.id === groupId)
    if (!group) throw new Error(`Unknown project group ${groupId}`)
    if (patch.name?.trim()) group.name = patch.name.trim()
    if (patch.collapsed !== undefined) group.collapsed = patch.collapsed
    await this.save()
    return group
  }

  /** Its projects move back to the top level, as Orca's group delete does. */
  async removeProjectGroup(groupId: string): Promise<void> {
    this.state.projectGroups = this.state.projectGroups.filter((g) => g.id !== groupId)
    for (const project of this.state.projects) if (project.groupId === groupId) delete project.groupId
    await this.save()
  }

  async createFolder(params: CreateFolderParams): Promise<Folder> {
    const project = this.requireProject(params.projectId)
    const parent = params.parentFolderId
      ? this.state.folders.find((w) => w.id === params.parentFolderId)
      : undefined
    const extra = {
      ...(parent ? { parentFolderId: parent.id } : {}),
      ...(params.comment?.trim() ? { comment: params.comment.trim() } : {})
    }

    if (hasRepos(project)) return this.createLayoutFolder(project, params, parent, extra)

    if (project.kind === 'folder') {
      // Orca's folder workspaces share the folder; nothing is created on disk.
      const name = params.name.trim() || sanitizeFolderName(params.name)
      return this.addFolder({ projectId: project.id, name, path: project.path, branch: null, ...extra })
    }

    const projectRoot = join(worktreeBaseOf(project), sanitizeFolderName(project.name))
    await mkdir(projectRoot, { recursive: true })
    const add = (args: string[]) => git(project.path, ['-c', 'core.longpaths=true', 'worktree', 'add', ...args])

    if (params.existingBranch) {
      // Orca's "start from an existing branch": check it out instead of branching.
      const branch = params.existingBranch
      const slug = sanitizeFolderName(params.name.trim() || branch.split('/').at(-1) || branch)
      const name = await firstFreeCandidate(slug, async (c) => !existsSync(join(projectRoot, c)))
      const path = join(projectRoot, name)
      await add([path, branch])
      log(`created worktree ${path} on existing ${branch}`)
      await copyWorktreeIncludesSafely(project.path, path)
      return this.worktreeAdded(project, await this.addFolder({ projectId: project.id, name, path, branch, ...extra }))
    }

    const override = params.branchName?.trim()
    if (override && (await branchExists(project.path, override))) {
      throw new Error(`Branch ${override} already exists; start from it as an existing branch instead`)
    }
    const slug = sanitizeFolderName(params.name.trim() || override?.split('/').at(-1) || '')
    const prefix = branchPrefixFromUserName(await gitUserName(project.path))
    const name = await firstFreeCandidate(slug, async (candidate) => {
      if (existsSync(join(projectRoot, candidate))) return false
      if (override) return true
      return !(await branchExists(project.path, prefix ? `${prefix}/${candidate}` : candidate))
    })
    const branch = override || (prefix ? `${prefix}/${name}` : name)
    const path = join(projectRoot, name)
    // A child starts from its parent's branch unless the composer picked a base.
    const base = params.baseRef || parent?.branch || (await this.baseRefOf(project))

    await add(['--no-track', '-b', branch, path, base])
    log(`created worktree ${path} on ${branch} from ${base}`)
    await copyWorktreeIncludesSafely(project.path, path)
    return this.worktreeAdded(project, await this.addFolder({ projectId: project.id, name, path, branch, ...extra }))
  }

  /** A thread's folder mirroring a project's repositories (docs/specs/multi-repo-projects.md). */
  private async createLayoutFolder(
    project: Project,
    params: CreateFolderParams,
    parent: Folder | undefined,
    extra: Partial<Folder>
  ): Promise<Folder> {
    if (params.existingBranch) throw new Error('A project with repositories starts each thread on a new branch; existing branches are not offered yet')
    const parentStart = parent?.layout?.repos.find((r) => sameFolder(r.folder, parent.path))?.path
    const startIn = normalizeRepoPath(params.startIn || parentStart || startRepoOf(project))
    const main = repoMain(project, startIn)
    const projectRoot = join(worktreeBaseOf(project), sanitizeFolderName(project.name))
    await mkdir(projectRoot, { recursive: true })
    const override = params.branchName?.trim()
    if (override && (await branchExists(main, override))) {
      throw new Error(`Branch ${override} already exists; start from it as an existing branch instead`)
    }
    // Short: each repository nests a level deeper, and Windows paths stop at 260 characters.
    const slug = sanitizeFolderName(sanitizeFolderName(params.name.trim() || override?.split('/').at(-1) || '').slice(0, 24))
    const prefix = branchPrefixFromUserName(await gitUserName(main))
    const name = await firstFreeCandidate(slug, async (candidate) => {
      if (existsSync(join(projectRoot, candidate))) return false
      if (override) return true
      return !(await branchExists(main, prefix ? `${prefix}/${candidate}` : candidate))
    })
    const branch = override || (prefix ? `${prefix}/${name}` : name)
    const defaultBase = async (checkout: string) => (sameFolder(checkout, project.path) ? this.baseRefOf(project) : defaultBaseRef(checkout))
    const base = params.baseRef || (parentStart === startIn ? parent?.branch : undefined) || (await defaultBase(main))
    const layout = await createLayout(project, {
      root: join(projectRoot, name),
      branch,
      startIn,
      changes: params.repos,
      startBase: base,
      defaultBase
    })
    const start = layout.repos.find((r) => r.path === startIn)!
    const folder = await this.addFolder({ projectId: project.id, name, path: start.folder, branch: start.branch, layout, ...extra })
    return this.worktreeAdded(project, folder)
  }

  /** Turns a linked or checked-out repository of a thread's folder into a worktree on its branch. */
  async claimRepo(folderId: string, repoPath: string): Promise<{ folder: Folder; project: Project; repo: NonNullable<Folder['layout']>['repos'][number] }> {
    const { folder, project } = this.requireFolder(folderId)
    const { layout, repo } = await claimRepo(project, folder, repoPath, async (checkout) =>
      sameFolder(checkout, project.path) ? this.baseRefOf(project) : defaultBaseRef(checkout)
    )
    folder.layout = layout
    await this.save()
    return { folder, project, repo }
  }

  private async worktreeAdded(project: Project, folder: Folder): Promise<Folder> {
    for (const listener of this.worktreeListeners) {
      await listener(folder, project).catch((error) => log(`after creating ${folder.path}: ${String(error)}`))
    }
    return folder
  }

  async removeFolder(params: RemoveFolderParams): Promise<void> {
    const folder = this.state.folders.find((w) => w.id === params.folderId)
    if (!folder) throw new Error(`Unknown workspace ${params.folderId}`)
    if (folder.isPrimary) throw new Error("A project's own checkout cannot be removed as a workspace")
    if (folder.scratch) {
      // Whatever the chat left there goes to the trash, not away for good.
      const trashed = await moveToTrash(folder.path)
      if (trashed !== true && (await readdir(folder.path).catch(() => [])).length > 0) {
        throw new Error(`The quick chat's folder could not go to the trash (${trashed}): ${folder.path}`)
      }
      await rm(folder.path, { recursive: true, force: true })
      this.state.folders = this.state.folders.filter((w) => w.id !== folder.id)
      await this.save()
      return
    }
    const project = this.requireProject(folder.projectId!)

    const sharedFolder = project.kind === 'folder' && !folder.layout
    if (folder.layout) {
      // Links go as links first; nothing is deleted through one (docs/specs/multi-repo-projects.md).
      for (const repo of folder.layout.repos) if (repo.mode === 'worktree' || repo.mode === 'checkout') await unlinkSkillLinks(repo.folder)
      await removeLayout(project, folder.layout, { force: params.force, deleteBranch: params.deleteBranch })
    } else if (!sharedFolder) {
      // A link to a bundled skill goes as a link first, so no removal can reach the shared copy.
      await unlinkSkillLinks(folder.path)
      // core.longpaths: a worktree with deep node_modules (an Expo app) has paths past Windows' 260
      // characters, which git cannot delete without it ("Filename too long").
      await git(project.path, ['-c', 'core.longpaths=true', 'worktree', 'remove', ...(params.force ? ['--force'] : []), folder.path]).catch(
        async (error) => {
          const message = String(error)
          // A worktree already gone (deleted by hand, or a removal git gave up on half way) still
          // leaves its record to remove; whatever is left of the folder goes too.
          if (/is not a working tree/.test(message)) return removeTree(folder.path).catch(() => undefined)
          // Changes, a lock or a main checkout: git refused before deleting anything.
          if (/modified or untracked|is locked|main working tree|use --force|use 'move -f -f'/i.test(message)) throw error
          // git checked the worktree and then failed to delete it (a path too long, a file held open).
          log(`git could not delete ${folder.path}, removing it directly: ${message}`)
          await removeTree(folder.path)
        }
      )
      // git leaves a folder it could not empty behind; it goes the same way.
      if (existsSync(folder.path)) await removeTree(folder.path)
      await git(project.path, ['worktree', 'prune']).catch(() => undefined)
      if (params.deleteBranch && folder.branch) {
        // -d keeps unmerged work unless the user forced it, as Orca does.
        await git(project.path, ['branch', params.force ? '-D' : '-d', '--', folder.branch]).catch((error) =>
          log(`kept branch ${folder.branch}: ${String(error)}`)
        )
      }
    }
    this.state.folders = this.state.folders.filter((w) => w.id !== folder.id)
    // Children move up to the removed workspace's parent rather than dangling.
    for (const child of this.state.folders) {
      if (child.parentFolderId !== folder.id) continue
      if (folder.parentFolderId) child.parentFolderId = folder.parentFolderId
      else delete child.parentFolderId
    }
    await this.save()
  }

  async updateFolder(folderId: string, patch: FolderPatch): Promise<Folder> {
    const folder = this.state.folders.find((w) => w.id === folderId)
    if (!folder) throw new Error(`Unknown workspace ${folderId}`)
    if (patch.parentFolderId && this.wouldCycle(folder, patch.parentFolderId)) {
      throw new Error('A workspace cannot be nested under itself or one of its children')
    }
    const allowed: (keyof FolderPatch)[] = [
      'displayName',
      'comment',
      'pinned',
      'status',
      'unread',
      'parentFolderId'
    ]
    for (const key of allowed) {
      if (!(key in patch)) continue
      const value = patch[key]
      // An empty string or null clears the field rather than storing it.
      if (value === undefined || value === null || value === '') delete folder[key]
      else Object.assign(folder, { [key]: typeof value === 'string' ? value.trim() : value })
    }
    await this.save()
    return folder
  }

  /** Marks (or clears, with null) that Free space deleted the workspace's dependencies and build output. */
  async setSpaceFreed(folderId: string, at: number | null): Promise<void> {
    const folder = this.state.folders.find((w) => w.id === folderId)
    if (!folder) return
    if (at === null) delete folder.spaceFreedAt
    else folder.spaceFreedAt = at
    await this.save()
  }

  /** A quick chat's own dated folder, so a chat can start before anyone picks a project. */
  async createScratchFolder(): Promise<Folder> {
    const day = new Date().toISOString().slice(0, 10)
    const path = join(SCRATCH_ROOT, `${day}-${crypto.randomUUID().slice(0, 6)}`)
    await mkdir(path, { recursive: true })
    return this.addFolder({ projectId: null, name: 'Quick chat', path, branch: null, scratch: true })
  }

  /** Drops a scratch workspace its chat moved out of, unless the chat left files there. */
  async removeScratchIfEmpty(folderId: string): Promise<boolean> {
    const folder = this.state.folders.find((w) => w.id === folderId && w.scratch)
    if (!folder || (await readdir(folder.path).catch(() => [])).length > 0) return false
    await rm(folder.path, { recursive: true, force: true })
    this.state.folders = this.state.folders.filter((w) => w.id !== folder.id)
    await this.save()
    return true
  }

  /** The workspace whose folder is `path`; a folder no workspace has is added as a project first, or, with
   * `asProject` false, as a place of no project (a bot's home, docs/specs/master/overview.md). */
  async folderAtPath(path: string, asProject = true): Promise<Folder> {
    const absolute = await realpath(resolve(path)).catch(() => {
      throw new Error(`No folder at ${path}`)
    })
    // The folder as named, or as it resolves (a junction, a symlink): a workspace may be kept under either.
    const existing = this.state.folders.find((w) => samePath(w.path, absolute) || samePath(w.path, path))
    if (existing) return existing
    if (!asProject) return this.addFolder({ projectId: null, name: basename(absolute), path: absolute, branch: null })
    const project = await this.addProject(absolute)
    const primary = this.state.folders.find((w) => w.projectId === project.id && w.isPrimary)
    if (!primary) throw new Error(`${project.path} was added, but it has no workspace of its own`)
    return primary
  }

  async setFloatingCwd(path: string): Promise<Folder> {
    this.state.floatingCwd = path
    await this.save()
    return this.floatingFolder()
  }

  private async floatingFolder(): Promise<Folder> {
    const configured = this.state.floatingCwd || homedir()
    const usable = await stat(configured).then((s) => s.isDirectory(), () => false)
    if (!usable) await mkdir(FLOATING_FALLBACK, { recursive: true })
    return {
      id: this.floatingFolderId,
      projectId: null,
      name: 'Floating workspace',
      path: usable ? configured : FLOATING_FALLBACK,
      branch: null,
      isPrimary: false,
      createdAt: 0
    }
  }

  private wouldCycle(folder: Folder, parentId: string): boolean {
    for (let id: string | undefined = parentId; id; ) {
      if (id === folder.id) return true
      id = this.state.folders.find((w) => w.id === id)?.parentFolderId
    }
    return false
  }

  private async addFolder(
    fields: Pick<Folder, 'projectId' | 'name' | 'path' | 'branch'> & Partial<Folder>
  ): Promise<Folder> {
    const folder: Folder = { id: crypto.randomUUID(), isPrimary: false, createdAt: Date.now(), ...fields }
    this.state.folders.push(folder)
    await this.save()
    return folder
  }

  private requireProject(projectId: string): Project {
    const project = this.state.projects.find((p) => p.id === projectId)
    if (!project) throw new Error(`Unknown project ${projectId}`)
    return project
  }

  private async save(): Promise<void> {
    await mkdir(dirname(this.statePath), { recursive: true })
    await writeFile(this.statePath, JSON.stringify(this.state, null, 2))
    const snapshot = await this.snapshot()
    for (const listener of this.listeners) listener(snapshot)
  }
}

/** One folder, however it was written down (case, slashes, a long-path prefix, a trailing separator). */
function samePath(a: string, b: string): boolean {
  return sameFolder(a, b)
}
