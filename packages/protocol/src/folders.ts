import type { HostingAccountRef, HostingRemoteInfo } from './hosting'
import type { ProjectIconChoice } from './project-icons'
import type { ProjectThreadAgent, ProjectThreadCatalog, ProjectThreadDefaults } from './sessions'
import type { ComputerUseProjectMode } from './computer-use'

export type ProjectKind = 'git' | 'folder'

/** Scripts Orca keeps under `scripts:` in orca.yaml; the project's own copy runs after the file's. */
export interface ProjectHooks {
  /** Runs in a terminal after a worktree is created. */
  setup?: string
  /** Runs before a worktree is deleted. */
  archive?: string
}

export interface Project {
  id: string
  name: string
  /** Absolute path on the daemon's host. */
  path: string
  kind: ProjectKind
  /** Shown instead of `name` when set (Orca's project settings). */
  displayName?: string
  /** Ref new workspaces start from unless the composer picks another. */
  defaultBaseRef?: string
  /** Folder new worktrees go under; defaults to the harness workspace root. */
  worktreeRoot?: string
  hooks?: ProjectHooks
  groupId?: string
  /** Manual order (Orca's "Project order: Manual"); lower first. */
  sortOrder?: number
  /** How a chat's finished worktree comes home (finish_worktree): merged into the main checkout (default) or as a pull request. */
  finishWith?: 'merge' | 'pull-request'
  /** false keeps agents in this project from starting workflows themselves (run_workflow); unset allows it. */
  agentWorkflows?: boolean
  /** false keeps agents in this project from splitting work into parallel worktrees (split_work); unset allows it. */
  agentSplitWork?: boolean
  /**
   * false starts this git project's new threads in its main checkout instead of a worktree of their
   * own; unset gives each a worktree. split_work sets it on a folder it made a repository (docs/specs/split-work.md).
   */
  newThreadWorktrees?: boolean
  /**
   * Branch a worktree's work is finished into, which "merged" is judged against; unset is the main
   * checkout's current branch, else `defaultBaseRef`.
   */
  mergeTarget?: string
  /** This project's own automatic cleanup, over the host's (settings.ts). */
  cleanup?: Partial<WorktreeCleanupPolicy>
  /** Zomfy's bundled skills turned on here: skill name to the agents it is on for (skills.ts). */
  bundledSkills?: Record<string, string[]>
  /** Claude in Chrome for this project's Claude chats: true or false overrides the host's setting; unset follows it. */
  claudeChrome?: boolean
  /** Computer use for this project's chats (docs/specs/computer-use.md); unset is off. */
  computerUse?: ComputerUseProjectMode
  /** Whether an agent may pick its chat's target window itself, with the person's approval each time; unset is no. */
  computerUseAgentPick?: boolean
  /** The GitHub or GitLab account Zomfy, agents and git use for the project's remote; unset is the CLI's active one. */
  hostingAccount?: HostingAccountRef
  /** Starting model and effort for regular new threads on this project location. */
  threadDefaults?: ProjectThreadDefaults
  /** The person's choice of icon (docs/specs/project-icons.md); unset is the one found in its folder. */
  icon?: ProjectIconChoice
  /**
   * More repositories or folders of the project, beside its own folder (docs/specs/multi-repo-projects.md).
   * Unset or empty: a one-repository project, as before.
   */
  repos?: ProjectRepo[]
  /** The repository new threads start in, as a `ProjectRepo.path`; unset is the project's own folder ("."). */
  startRepo?: string
}

/** One more repository or folder of a project. */
export interface ProjectRepo {
  /** Relative to the project's folder, with "/" separators; may climb ("../legacy"). Never ".". */
  path: string
  kind: ProjectKind
  /** Its setup command, run in its worktree after its own .zomfy/scripts.yaml or orca.yaml script. */
  setup?: string
}

/** How a repository appears in a thread's worktree folder. */
export type FolderRepoMode = 'worktree' | 'checkout' | 'link' | 'folder'

export interface FolderRepo {
  /** As in `ProjectRepo.path`; "." for the project's own folder. */
  path: string
  /** Its place inside the thread's folder. */
  folder: string
  /**
   * worktree: on a branch the thread changes; checkout: detached and read-only; link: the main
   * checkout, read-only; folder: a plain folder holding other repositories (a non-git one).
   */
  mode: FolderRepoMode
  branch: string | null
}

/** A thread's worktree in a project with repositories: one folder mirroring the layout. */
export interface FolderLayout {
  /** The thread's folder, standing for the deepest folder that holds every repository. */
  root: string
  /** Outermost first. */
  repos: FolderRepo[]
}

/** When the daemon deletes or frees worktrees by itself (spec worktree-skills-and-storage B5). */
export interface WorktreeCleanupPolicy {
  /** Delete worktrees merged into their merge target for `deleteMergedAfterDays`. */
  deleteMerged: boolean
  deleteMergedAfterDays: number
  /** Delete the dependencies and build output of worktrees idle for `freeIdleAfterDays`. */
  freeIdle: boolean
  freeIdleAfterDays: number
  /** Pinned worktrees are left alone. */
  keepPinned: boolean
}

export const DEFAULT_WORKTREE_CLEANUP_POLICY: WorktreeCleanupPolicy = {
  deleteMerged: true,
  deleteMergedAfterDays: 1,
  freeIdle: false,
  freeIdleAfterDays: 3,
  keepPinned: true
}

/** Orca's project groups: a named folder of projects in the sidebar. */
export interface ProjectGroup {
  id: string
  name: string
  collapsed?: boolean
  sortOrder?: number
}

/** null (or '') clears a field; JSON drops undefined, so it cannot. */
export type ProjectPatch = {
  [K in 'displayName' | 'defaultBaseRef' | 'worktreeRoot' | 'hooks' | 'groupId' | 'finishWith' | 'agentWorkflows' | 'agentSplitWork' | 'mergeTarget' | 'cleanup' | 'claudeChrome' | 'hostingAccount' | 'repos' | 'startRepo' | 'threadDefaults' | 'icon' | 'computerUse' | 'computerUseAgentPick' | 'newThreadWorktrees']?: Project[K] | null
}

export interface Folder {
  id: string
  /** null for the floating workspace, which belongs to no project. */
  projectId: string | null
  name: string
  path: string
  /** Checked-out branch for git worktrees; null for folders and detached HEADs. */
  branch: string | null
  /** The project's own checkout (or folder), as opposed to a worktree the harness created. */
  isPrimary: boolean
  createdAt: number
  /** Shown instead of `name` when set (Orca's "Update" dialog). */
  displayName?: string
  comment?: string
  pinned?: boolean
  status?: FolderStatusId
  /** Marked unread by hand; finished agent turns are tracked by the client. */
  unread?: boolean
  /** The workspace this one was created from (Orca's lineage); shown nested under it. */
  parentFolderId?: string
  /** Manual order within its group; lower first. */
  sortOrder?: number
  /** A quick chat's own throwaway folder (projectId null); its chat can move into a project later. */
  scratch?: boolean
  /** When Free space last deleted its dependencies and build output; cleared once its next turn put them back. */
  spaceFreedAt?: number
  /** In a project with repositories: the layout of this thread's folder; `path` is its start repository's place. */
  layout?: FolderLayout
}

/** Orca's default workspace board statuses. */
export const FOLDER_STATUSES = [
  { id: 'todo', label: 'Todo' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'in-review', label: 'In review' },
  { id: 'completed', label: 'Done' }
] as const

export type FolderStatusId = (typeof FOLDER_STATUSES)[number]['id']

/** null (or '') clears a field; JSON drops undefined, so it cannot. */
export type FolderPatch = {
  [K in 'displayName' | 'comment' | 'pinned' | 'status' | 'unread' | 'parentFolderId']?: Folder[K] | null
}

/**
 * A host's id: its daemon's own, a UUID kept in its home's host.json, the same for every client
 * (docs/specs/shared-host-identity.md). Phones pair with it; the desktop reaches the daemon by an
 * address of its own and learns the id from the host's state.
 */
export type HostId = string

/** The machine (or WSL distro, SSH host) a daemon runs on. */
export interface HostInfo {
  id: HostId
  /** The daemon's own name for its machine; an SSH host's daemon cannot tell it is remote. */
  label: string
  platform: string
}

export interface HarnessState {
  host: HostInfo
  projects: Project[]
  folders: Folder[]
  /**
   * The host's floating folder, `floating-<host id>`: unique across hosts, so a window holding several
   * hosts tells their floating folders apart (docs/specs/floating-panel-without-project.md).
   */
  floatingFolderId: string
  projectGroups: ProjectGroup[]
}

export interface CreateFolderParams {
  projectId: string
  name: string
  /** Ref the new branch starts from; defaults to the project's base ref. */
  baseRef?: string
  /** Branch to create instead of `<user>/<name>` (Orca's branch name override). */
  branchName?: string
  /** Check out this existing local branch instead of creating one (Orca's "start from branch"). */
  existingBranch?: string
  parentFolderId?: string
  comment?: string
  /** Run the project's setup script in a terminal; defaults to true. */
  runSetup?: boolean
  /** In a project with repositories: the repository the thread starts in; defaults to the project's start repository. */
  startIn?: string
  /** In a project with repositories: more repositories checked out as worktrees from the start (the rest are linked). */
  repos?: string[]
}

export interface CreateFolderResult extends Folder {
  /** Terminal running the setup script, when one started. */
  setupTerminalId?: string
}

export interface RemoveFolderParams {
  folderId: string
  /** Also delete the workspace's branch when it is fully merged or the user forces it. */
  deleteBranch?: boolean
  force?: boolean
}

export interface BranchList {
  current: string | null
  branches: string[]
  /** Remote-tracking branches (`origin/main`). */
  remoteBranches: string[]
  /** What an unspecified base resolves to. */
  defaultBaseRef?: string
  /** Local branches already checked out in a worktree, which cannot be checked out again. */
  checkedOut?: string[]
}

/** Card badges: uncommitted line counts and position against upstream (or the base ref). */
export interface FolderSummary {
  folderId: string
  additions: number
  deletions: number
  changedFiles: number
  ahead: number | null
  behind: number | null
  /** What ahead/behind count against. */
  compareRef: string | null
  /** Every commit is already in the merge target and nothing is uncommitted: safe to clean up. */
  merged: boolean
  /** What `merged` was judged against: the project's merge target. */
  mergeTarget: string | null
}

/** Bytes on disk; `ownBytes` leaves out files hardlinked elsewhere (bun's cache), so it is what deleting frees. */
export interface SizeSplit {
  bytes: number
  ownBytes: number
}

/** A worktree's size, measured in the background (spec B2). */
export interface FolderSize {
  folderId: string
  total: SizeSplit
  /** `node_modules` folders. */
  dependencies: SizeSplit
  /** `target/`, `dist/`, `.turbo`, `.expo` and the like. */
  build: SizeSplit
  measuredAt: number
}

/** One row of the cleanup dialog (spec B4). */
export interface CleanupCandidate {
  folderId: string
  merged: boolean
  modifiedFiles: number
  untrackedFiles: number
  /** Commits on no upstream and not in the merge target; null when unknown. */
  unpushedCommits: number | null
  /** Latest turn, terminal or creation time. */
  lastActivityAt: number
  /** Why it cannot be deleted now: a turn or a terminal is running in it. */
  busy: 'turn' | 'terminal' | null
  size: FolderSize | null
}

/** A folder under the project's worktree root that is no worktree and no workspace (spec B7). */
export interface LeftoverFolder {
  path: string
  size: SizeSplit | null
}

export interface CleanupList {
  mergeTarget: string | null
  /**
   * Set when the package manager's cache is on another volume than the worktrees, where it cannot
   * hardlink and copies every package instead (spec B8).
   */
  cacheElsewhere?: { cache: string; worktrees: string } | null
  candidates: CleanupCandidate[]
  leftovers: LeftoverFolder[]
}

/** What the last automatic cleanup on this host did. */
export interface CleanupRun {
  at: number
  deleted: number
  freed: number
  freedBytes: number
  errors: string[]
}

/** What deleting a workspace would throw away (Orca's DeleteWorktreeDirtyChangeHint). */
export interface FolderChanges {
  modifiedFiles: number
  untrackedFiles: number
  /** Commits not on upstream or the base ref; null when unknown. */
  unpushedCommits: number | null
}

export interface ProjectHookInfo {
  /** `.zomfy/scripts.yaml`, else orca.yaml, at the project root, when present. */
  file: string | null
  fileHooks: ProjectHooks
  localHooks: ProjectHooks
}

/** A project listed in Orca's active profile, offered for import. */
export interface OrcaProject {
  name: string
  /** As Orca stored it: a local path or a \\wsl.localhost\<distro>\... UNC path. */
  path: string
  kind: ProjectKind
}

/** What creating and cloning start from, resolved on the daemon's own host. */
export interface ProjectCreationDefaults {
  /** The host's Projects folder: `HostSettings.projectsFolder`, else `<home>/zomfy/projects`. */
  projectsFolder: string
  /** null when the probe could not tell. */
  gitAvailable: boolean | null
}

/** Starts the error `projectAdd` throws for a folder outside git when `requireGit` is set. */
export const NOT_A_GIT_REPOSITORY = 'Not a git repository'

/** Starts the error `projectCreate` throws for a folder with files in it: those are added, never written to. */
export const FOLDER_NOT_EMPTY = 'Folder is not empty'

/** What the Add a project dialog shows under a typed or picked folder (docs/specs/add-project-dialog.md). */
export interface FolderInspection {
  /** The folder as the daemon resolved it (`~` expanded). */
  path: string
  exists: boolean
  /** null when the folder does not exist. */
  kind: ProjectKind | null
  /** Its remote, when that is GitHub or GitLab. */
  remote: HostingRemoteInfo | null
  /** Whether it has any remote at all. */
  hasRemote: boolean
  /** Git repositories nested in it (relative paths, "/" separators), which may join the project as repositories. */
  nestedRepos: string[]
  /** Whether it exists with nothing in it, so a project can be created there. */
  empty: boolean
  /** The host's project whose folder it is, if it is one already. */
  projectId: string | null
}

/** Publishing a project's repository to GitHub (docs/specs/projects-by-name.md). */
export interface PublishRepoParams {
  account: HostingAccountRef
  /** The account's login when absent; an organisation otherwise. */
  owner?: string
  visibility: 'private' | 'public'
}

export const FOLDER_METHODS = {
  stateGet: '_harness/state/get',
  projectAdd: '_harness/projects/add',
  projectRemove: '_harness/projects/remove',
  folderCreate: '_harness/folders/create',
  folderRemove: '_harness/folders/remove',
  folderUpdate: '_harness/folders/update',
  branchesList: '_harness/git/branches',
  floatingCwdSet: '_harness/floating/cwd/set',
  orcaProjects: '_harness/import/orca',
  projectUpdate: '_harness/projects/update',
  projectRelocate: '_harness/projects/relocate',
  projectsReorder: '_harness/projects/reorder',
  projectHooks: '_harness/projects/hooks',
  projectClone: '_harness/projects/clone',
  projectCreate: '_harness/projects/create',
  projectPublish: '_harness/projects/publish',
  projectCreationDefaults: '_harness/projects/creation-defaults',
  projectGroupCreate: '_harness/project-groups/create',
  projectGroupUpdate: '_harness/project-groups/update',
  projectGroupRemove: '_harness/project-groups/remove',
  foldersReorder: '_harness/folders/reorder',
  folderSummaries: '_harness/folders/summaries',
  folderInspect: '_harness/folders/inspect',
  folderCreateScratch: '_harness/folders/createScratch',
  folderSizes: '_harness/folders/sizes',
  cleanupList: '_harness/folders/cleanupList',
  folderFreeSpace: '_harness/folders/freeSpace',
  leftoverRemove: '_harness/folders/leftoverRemove',
  cleanupLastRun: '_harness/folders/cleanupLastRun',
  projectInspectFolder: '_harness/projects/inspectFolder',
  projectThreadCatalog: '_harness/projects/threadCatalog',
  /**
   * Gives this host a new id, for a home copied to another machine (two hosts with one id). Its
   * paired phones are forgotten: they know the host by the old id and could no longer connect.
   */
  hostRenewId: '_harness/host/renewId'
} as const

export interface FolderRequests {
  [FOLDER_METHODS.stateGet]: { params: Record<string, never>; result: HarnessState }
  [FOLDER_METHODS.hostRenewId]: { params: Record<string, never>; result: HostInfo }
  [FOLDER_METHODS.folderCreateScratch]: { params: Record<string, never>; result: Folder }
  /**
   * `requireGit` (Orca's NonGitFolderDialog): a folder outside git fails with NOT_A_GIT_REPOSITORY
   * so the client can confirm first. Without it, such a folder is added as a folder project.
   */
  /** `displayName` is set on a project this adds, not on one already added. */
  [FOLDER_METHODS.projectAdd]: {
    params: { path: string; requireGit?: boolean; hostingAccount?: HostingAccountRef; displayName?: string; repos?: string[] }
    result: Project
  }
  [FOLDER_METHODS.projectRemove]: { params: { projectId: string }; result: Record<string, never> }
  [FOLDER_METHODS.folderCreate]: { params: CreateFolderParams; result: CreateFolderResult }
  [FOLDER_METHODS.folderRemove]: { params: RemoveFolderParams; result: Record<string, never> }
  [FOLDER_METHODS.folderUpdate]: { params: { folderId: string; patch: FolderPatch }; result: Folder }
  [FOLDER_METHODS.branchesList]: { params: { projectId: string }; result: BranchList }
  [FOLDER_METHODS.floatingCwdSet]: { params: { path: string }; result: Folder }
  [FOLDER_METHODS.orcaProjects]: { params: Record<string, never>; result: OrcaProject[] }
  [FOLDER_METHODS.projectUpdate]: { params: { projectId: string; patch: ProjectPatch }; result: Project }
  /**
   * Points the project at another folder on its host (it was moved or renamed on disk); nothing is
   * moved on disk. Chats in its main checkout follow; `waiting` of them move once their turn ends.
   */
  [FOLDER_METHODS.projectRelocate]: { params: { projectId: string; path: string }; result: { project: Project; waiting: number } }
  [FOLDER_METHODS.projectsReorder]: { params: { projectIds: string[] }; result: Record<string, never> }
  [FOLDER_METHODS.projectHooks]: { params: { projectId: string }; result: ProjectHookInfo }
  /** Without `parentPath`, the clone goes into the host's Projects folder. */
  [FOLDER_METHODS.projectClone]: {
    /** `name` is the folder the clone makes; `displayName` the project's. */
    params: { url: string; parentPath?: string; name?: string; hostingAccount?: HostingAccountRef; displayName?: string }
    result: Project
  }
  /**
   * Makes `folder` in the host's Projects folder and adds it as a project: a git repository with a first
   * commit, or a plain folder on a host without git. An empty folder of that name is used; one with files
   * fails with FOLDER_NOT_EMPTY.
   */
  [FOLDER_METHODS.projectCreate]: { params: { folder: string; displayName?: string }; result: Project }
  /** Creates the repository on GitHub and pushes to it, for a git project with no remote; a failure changes nothing on the host. */
  [FOLDER_METHODS.projectPublish]: { params: { projectId: string } & PublishRepoParams; result: Project }
  [FOLDER_METHODS.projectCreationDefaults]: { params: Record<string, never>; result: ProjectCreationDefaults }
  [FOLDER_METHODS.projectGroupCreate]: {
    params: { name: string; projectIds?: string[] }
    result: ProjectGroup
  }
  [FOLDER_METHODS.projectGroupUpdate]: {
    params: { groupId: string; patch: Partial<Pick<ProjectGroup, 'name' | 'collapsed'>> }
    result: ProjectGroup
  }
  [FOLDER_METHODS.projectGroupRemove]: { params: { groupId: string }; result: Record<string, never> }
  /** Sets `sortOrder` by position; ids not listed keep theirs. */
  [FOLDER_METHODS.foldersReorder]: { params: { folderIds: string[] }; result: Record<string, never> }
  [FOLDER_METHODS.folderSummaries]: { params: Record<string, never>; result: FolderSummary[] }
  [FOLDER_METHODS.folderInspect]: { params: { folderId: string }; result: FolderChanges }
  /**
   * Sizes measured so far (all workspaces when `workspaceIds` is absent); missing or day-old ones are
   * queued for measuring, and `wait` resolves once those are in.
   */
  [FOLDER_METHODS.folderSizes]: { params: { folderIds?: string[]; wait?: boolean }; result: FolderSize[] }
  /** Every non-primary worktree of the project with its state, and leftover folders. */
  [FOLDER_METHODS.cleanupList]: { params: { projectId: string }; result: CleanupList }
  /** Deletes the worktree's dependencies and build output, keeping its files and git state. */
  [FOLDER_METHODS.folderFreeSpace]: { params: { folderId: string }; result: { freedBytes: number } }
  /** Deletes a folder `cleanupList` offered as a leftover. */
  [FOLDER_METHODS.leftoverRemove]: { params: { projectId: string; path: string }; result: Record<string, never> }
  [FOLDER_METHODS.cleanupLastRun]: { params: Record<string, never>; result: CleanupRun | null }
  [FOLDER_METHODS.projectInspectFolder]: { params: { path: string }; result: FolderInspection }
  [FOLDER_METHODS.projectThreadCatalog]: {
    params: { projectId: string; agent: ProjectThreadAgent; model: string | null }
    result: ProjectThreadCatalog
  }
}
