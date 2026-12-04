import type { HostingAccountRef, HostingRemoteInfo } from './hosting'
import type { ProjectThreadAgent, ProjectThreadCatalog, ProjectThreadDefaults } from './sessions'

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
   * Branch a worktree's work is finished into, which "merged" is judged against; unset is the main
   * checkout's current branch, else `defaultBaseRef`. Newer daemons only.
   */
  mergeTarget?: string
  /** This project's own automatic cleanup, over the host's (settings.ts). Newer daemons only. */
  cleanup?: Partial<WorktreeCleanupPolicy>
  /** Zomfy's bundled skills turned on here: skill name to the agents it is on for (skills.ts). */
  bundledSkills?: Record<string, string[]>
  /** Claude in Chrome for this project's Claude chats: true or false overrides the host's setting; unset follows it. */
  claudeChrome?: boolean
  /** The GitHub or GitLab account Zomfy, agents and git use for the project's remote; unset is the CLI's active one. Newer daemons only. */
  hostingAccount?: HostingAccountRef
  /** Starting model and effort for regular new threads on this project location. */
  threadDefaults?: ProjectThreadDefaults
  /**
   * More repositories or folders of the project, beside its own folder (docs/specs/multi-repo-projects.md).
   * Unset or empty: a one-repository project, as before. Newer daemons only.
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
  /** Its setup command, run in its worktree after its own zomfy.yaml or orca.yaml script. */
  setup?: string
}

/** How a repository appears in a thread's worktree folder. */
export type WorkspaceRepoMode = 'worktree' | 'checkout' | 'link' | 'folder'

export interface WorkspaceRepo {
  /** As in `ProjectRepo.path`; "." for the project's own folder. */
  path: string
  /** Its place inside the thread's folder. */
  folder: string
  /**
   * worktree: on a branch the thread changes; checkout: detached and read-only; link: the main
   * checkout, read-only; folder: a plain folder holding other repositories (a non-git one).
   */
  mode: WorkspaceRepoMode
  branch: string | null
}

/** A thread's worktree in a project with repositories: one folder mirroring the layout. */
export interface WorkspaceLayout {
  /** The thread's folder, standing for the deepest folder that holds every repository. */
  root: string
  /** Outermost first. */
  repos: WorkspaceRepo[]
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
  [K in 'displayName' | 'defaultBaseRef' | 'worktreeRoot' | 'hooks' | 'groupId' | 'finishWith' | 'agentWorkflows' | 'agentSplitWork' | 'mergeTarget' | 'cleanup' | 'claudeChrome' | 'hostingAccount' | 'repos' | 'startRepo' | 'threadDefaults']?: Project[K] | null
}

export interface Workspace {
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
  status?: WorkspaceStatusId
  /** Marked unread by hand; finished agent turns are tracked by the client. */
  unread?: boolean
  /** The workspace this one was created from (Orca's lineage); shown nested under it. */
  parentWorkspaceId?: string
  /** Manual order within its group; lower first. */
  sortOrder?: number
  /** A quick chat's own throwaway folder (projectId null); its chat can move into a project later. */
  scratch?: boolean
  /** When Free space last deleted its dependencies and build output; cleared once its next turn put them back. */
  spaceFreedAt?: number
  /** In a project with repositories: the layout of this thread's folder; `path` is its start repository's place. Newer daemons only. */
  layout?: WorkspaceLayout
}

/** Orca's default workspace board statuses. */
export const WORKSPACE_STATUSES = [
  { id: 'todo', label: 'Todo' },
  { id: 'in-progress', label: 'In progress' },
  { id: 'in-review', label: 'In review' },
  { id: 'completed', label: 'Done' }
] as const

export type WorkspaceStatusId = (typeof WORKSPACE_STATUSES)[number]['id']

/** null (or '') clears a field; JSON drops undefined, so it cannot. */
export type WorkspacePatch = {
  [K in 'displayName' | 'comment' | 'pinned' | 'status' | 'unread' | 'parentWorkspaceId']?: Workspace[K] | null
}

/** The machine (or WSL distro, SSH host) a daemon runs on. */
export interface HostInfo {
  /** 'local' for the desktop's own OS, 'wsl:<distro>', later 'ssh:<name>'. */
  id: string
  label: string
  platform: string
}

export interface HarnessState {
  host: HostInfo
  projects: Project[]
  workspaces: Workspace[]
  floatingWorkspaceId: string
  /** Optional so an older daemon's state still parses. */
  projectGroups?: ProjectGroup[]
}

export interface CreateWorkspaceParams {
  projectId: string
  name: string
  /** Ref the new branch starts from; defaults to the project's base ref. */
  baseRef?: string
  /** Branch to create instead of `<user>/<name>` (Orca's branch name override). */
  branchName?: string
  /** Check out this existing local branch instead of creating one (Orca's "start from branch"). */
  existingBranch?: string
  parentWorkspaceId?: string
  comment?: string
  /** Run the project's setup script in a terminal; defaults to true. */
  runSetup?: boolean
  /** In a project with repositories: the repository the thread starts in; defaults to the project's start repository. */
  startIn?: string
  /** In a project with repositories: more repositories checked out as worktrees from the start (the rest are linked). */
  repos?: string[]
}

export interface CreateWorkspaceResult extends Workspace {
  /** Terminal running the setup script, when one started. */
  setupTerminalId?: string
}

export interface RemoveWorkspaceParams {
  workspaceId: string
  /** Also delete the workspace's branch when it is fully merged or the user forces it. */
  deleteBranch?: boolean
  force?: boolean
}

export interface BranchList {
  current: string | null
  branches: string[]
  /** Remote-tracking branches (`origin/main`); optional for older daemons. */
  remoteBranches?: string[]
  /** What an unspecified base resolves to. */
  defaultBaseRef?: string
  /** Local branches already checked out in a worktree, which cannot be checked out again. */
  checkedOut?: string[]
}

/** Card badges: uncommitted line counts and position against upstream (or the base ref). */
export interface WorkspaceSummary {
  workspaceId: string
  additions: number
  deletions: number
  changedFiles: number
  ahead: number | null
  behind: number | null
  /** What ahead/behind count against. */
  compareRef: string | null
  /** Every commit is already in the merge target and nothing is uncommitted: safe to clean up. */
  merged: boolean
  /** What `merged` was judged against: the project's merge target. Newer daemons only. */
  mergeTarget?: string | null
}

/** Bytes on disk; `ownBytes` leaves out files hardlinked elsewhere (bun's cache), so it is what deleting frees. */
export interface SizeSplit {
  bytes: number
  ownBytes: number
}

/** A worktree's size, measured in the background (spec B2). */
export interface WorkspaceSize {
  workspaceId: string
  total: SizeSplit
  /** `node_modules` folders. */
  dependencies: SizeSplit
  /** `target/`, `dist/`, `.turbo`, `.expo` and the like. */
  build: SizeSplit
  measuredAt: number
}

/** One row of the cleanup dialog (spec B4). */
export interface CleanupCandidate {
  workspaceId: string
  merged: boolean
  modifiedFiles: number
  untrackedFiles: number
  /** Commits on no upstream and not in the merge target; null when unknown. */
  unpushedCommits: number | null
  /** Latest turn, terminal or creation time. */
  lastActivityAt: number
  /** Why it cannot be deleted now: a turn or a terminal is running in it. */
  busy: 'turn' | 'terminal' | null
  size: WorkspaceSize | null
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
   * hardlink and copies every package instead (spec B8). Newer daemons only.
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
export interface WorkspaceInspection {
  modifiedFiles: number
  untrackedFiles: number
  /** Commits not on upstream or the base ref; null when unknown. */
  unpushedCommits: number | null
}

export interface ProjectHookInfo {
  /** orca.yaml or zomfy.yaml at the project root, when present. */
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

/** Where the Add Project dialog's Clone and Create steps start, resolved on the daemon's own host. */
export interface ProjectCreationDefaults {
  /** `<home>/zomfy/projects` (Orca's `~/orca/projects`). */
  createParent: string
  /** `<home>/zomfy`, beside the workspaces. */
  cloneParent: string
  /** null when the probe could not tell. */
  gitAvailable: boolean | null
}

/** Starts the error `projectAdd` throws for a folder outside git when `requireGit` is set. */
export const NOT_A_GIT_REPOSITORY = 'Not a git repository'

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
  /** Git repositories nested in it (relative paths, "/" separators), which may join the project as repositories. Newer daemons only. */
  nestedRepos?: string[]
}

/** Publishing a new repository to GitHub as it is created. */
export interface PublishRepoParams {
  account: HostingAccountRef
  /** The account's login when absent; an organisation otherwise. */
  owner?: string
  visibility: 'private' | 'public'
}

export const WORKSPACE_METHODS = {
  stateGet: '_harness/state/get',
  projectAdd: '_harness/projects/add',
  projectRemove: '_harness/projects/remove',
  workspaceCreate: '_harness/workspaces/create',
  workspaceRemove: '_harness/workspaces/remove',
  workspaceUpdate: '_harness/workspaces/update',
  branchesList: '_harness/git/branches',
  floatingCwdSet: '_harness/floating/cwd/set',
  orcaProjects: '_harness/import/orca',
  projectUpdate: '_harness/projects/update',
  projectRelocate: '_harness/projects/relocate',
  projectsReorder: '_harness/projects/reorder',
  projectHooks: '_harness/projects/hooks',
  projectClone: '_harness/projects/clone',
  projectCreateRepo: '_harness/projects/create-repo',
  projectCreationDefaults: '_harness/projects/creation-defaults',
  projectGroupCreate: '_harness/project-groups/create',
  projectGroupUpdate: '_harness/project-groups/update',
  projectGroupRemove: '_harness/project-groups/remove',
  workspacesReorder: '_harness/workspaces/reorder',
  workspaceSummaries: '_harness/workspaces/summaries',
  workspaceInspect: '_harness/workspaces/inspect',
  workspaceCreateScratch: '_harness/workspaces/createScratch',
  workspaceSizes: '_harness/workspaces/sizes',
  cleanupList: '_harness/workspaces/cleanupList',
  workspaceFreeSpace: '_harness/workspaces/freeSpace',
  leftoverRemove: '_harness/workspaces/leftoverRemove',
  cleanupLastRun: '_harness/workspaces/cleanupLastRun',
  projectInspectFolder: '_harness/projects/inspectFolder',
  projectThreadCatalog: '_harness/projects/threadCatalog'
} as const

export interface WorkspaceRequests {
  [WORKSPACE_METHODS.stateGet]: { params: Record<string, never>; result: HarnessState }
  [WORKSPACE_METHODS.workspaceCreateScratch]: { params: Record<string, never>; result: Workspace }
  /**
   * `requireGit` (Orca's NonGitFolderDialog): a folder outside git fails with NOT_A_GIT_REPOSITORY
   * so the client can confirm first. Without it, such a folder is added as a folder project.
   */
  /** `displayName` is set on a project this adds, not on one already added; older daemons ignore it. */
  [WORKSPACE_METHODS.projectAdd]: {
    params: { path: string; requireGit?: boolean; hostingAccount?: HostingAccountRef; displayName?: string; repos?: string[] }
    result: Project
  }
  [WORKSPACE_METHODS.projectRemove]: { params: { projectId: string }; result: Record<string, never> }
  [WORKSPACE_METHODS.workspaceCreate]: { params: CreateWorkspaceParams; result: CreateWorkspaceResult }
  [WORKSPACE_METHODS.workspaceRemove]: { params: RemoveWorkspaceParams; result: Record<string, never> }
  [WORKSPACE_METHODS.workspaceUpdate]: { params: { workspaceId: string; patch: WorkspacePatch }; result: Workspace }
  [WORKSPACE_METHODS.branchesList]: { params: { projectId: string }; result: BranchList }
  [WORKSPACE_METHODS.floatingCwdSet]: { params: { path: string }; result: Workspace }
  [WORKSPACE_METHODS.orcaProjects]: { params: Record<string, never>; result: OrcaProject[] }
  [WORKSPACE_METHODS.projectUpdate]: { params: { projectId: string; patch: ProjectPatch }; result: Project }
  /**
   * Points the project at another folder on its host (it was moved or renamed on disk); nothing is
   * moved on disk. Chats in its main checkout follow; `waiting` of them move once their turn ends.
   * Newer daemons only.
   */
  [WORKSPACE_METHODS.projectRelocate]: { params: { projectId: string; path: string }; result: { project: Project; waiting: number } }
  [WORKSPACE_METHODS.projectsReorder]: { params: { projectIds: string[] }; result: Record<string, never> }
  [WORKSPACE_METHODS.projectHooks]: { params: { projectId: string }; result: ProjectHookInfo }
  /** Without `parentPath`, the host's ProjectCreationDefaults apply (an older daemon requires it). */
  [WORKSPACE_METHODS.projectClone]: {
    /** `name` is the folder the clone makes; `displayName` the project's (older daemons ignore it). */
    params: { url: string; parentPath?: string; name?: string; hostingAccount?: HostingAccountRef; displayName?: string }
    result: Project
  }
  /** With `publish`, the new repository is also created on GitHub; a failed publish keeps the local project and sets `publishError`. */
  [WORKSPACE_METHODS.projectCreateRepo]: {
    params: { parentPath?: string; name: string; publish?: PublishRepoParams; displayName?: string }
    result: Project & { publishError?: string }
  }
  /** Newer daemons only; an older one rejects it as an unknown method. */
  [WORKSPACE_METHODS.projectCreationDefaults]: { params: Record<string, never>; result: ProjectCreationDefaults }
  [WORKSPACE_METHODS.projectGroupCreate]: {
    params: { name: string; projectIds?: string[] }
    result: ProjectGroup
  }
  [WORKSPACE_METHODS.projectGroupUpdate]: {
    params: { groupId: string; patch: Partial<Pick<ProjectGroup, 'name' | 'collapsed'>> }
    result: ProjectGroup
  }
  [WORKSPACE_METHODS.projectGroupRemove]: { params: { groupId: string }; result: Record<string, never> }
  /** Sets `sortOrder` by position; ids not listed keep theirs. */
  [WORKSPACE_METHODS.workspacesReorder]: { params: { workspaceIds: string[] }; result: Record<string, never> }
  [WORKSPACE_METHODS.workspaceSummaries]: { params: Record<string, never>; result: WorkspaceSummary[] }
  [WORKSPACE_METHODS.workspaceInspect]: { params: { workspaceId: string }; result: WorkspaceInspection }
  /**
   * Sizes measured so far (all workspaces when `workspaceIds` is absent); missing or day-old ones are
   * queued for measuring, and `wait` resolves once those are in. Newer daemons only.
   */
  [WORKSPACE_METHODS.workspaceSizes]: { params: { workspaceIds?: string[]; wait?: boolean }; result: WorkspaceSize[] }
  /** Every non-primary worktree of the project with its state, and leftover folders. Newer daemons only. */
  [WORKSPACE_METHODS.cleanupList]: { params: { projectId: string }; result: CleanupList }
  /** Deletes the worktree's dependencies and build output, keeping its files and git state. */
  [WORKSPACE_METHODS.workspaceFreeSpace]: { params: { workspaceId: string }; result: { freedBytes: number } }
  /** Deletes a folder `cleanupList` offered as a leftover. */
  [WORKSPACE_METHODS.leftoverRemove]: { params: { projectId: string; path: string }; result: Record<string, never> }
  [WORKSPACE_METHODS.cleanupLastRun]: { params: Record<string, never>; result: CleanupRun | null }
  /** Newer daemons only. */
  [WORKSPACE_METHODS.projectInspectFolder]: { params: { path: string }; result: FolderInspection }
  [WORKSPACE_METHODS.projectThreadCatalog]: {
    params: { projectId: string; agent: ProjectThreadAgent; model: string | null }
    result: ProjectThreadCatalog
  }
}
