// A thread states the host project it belongs to (SessionInfo.projectId): the project of its folder,
// set where the folder is set, and given once to records saved before it existed.
// docs/refactor/plan/thread-place.md, steps E1 (D3, D5).

import type { Project, SessionInfo, Workspace } from '@zomfy/protocol'

/** What the session registry needs of the folders: which host project a folder belongs to. */
export interface FolderProjects {
  /** The folder's project; null for No project (the floating folder, a scratch folder) or a folder this host does not know. */
  projectIdOf(workspaceId: string): string | null
}

/**
 * The host's folders as FolderProjects: a folder's project as the host stores it. The floating folder and
 * scratch folders have none, nor does a folder whose project is gone.
 */
export function folderProjects(folders: { projectWorkspaces(): { workspace: Workspace; project: Project }[] }): FolderProjects {
  return { projectIdOf: (workspaceId) => folders.projectWorkspaces().find((f) => f.workspace.id === workspaceId)?.project.id ?? null }
}

/** The project a thread in `workspaceId` belongs to; an outside ACP client's session (no folder) has none. */
export function projectOfFolder(folders: FolderProjects, workspaceId: string | null): string | null {
  return workspaceId === null ? null : folders.projectIdOf(workspaceId)
}

/**
 * Saved records from before threads stated their project, given their folder's. Never matched by path:
 * the home folder can be a project's path, and the floating threads that run there are No project.
 * Records that already state one are kept as they are. `migrated` counts the records given one.
 */
export function withProjectIds<T extends Pick<SessionInfo, 'workspaceId'> & { projectId?: string | null }>(
  records: readonly T[],
  folders: FolderProjects
): { records: (T & { projectId: string | null })[]; migrated: number } {
  let migrated = 0
  const out = records.map((record) => {
    if (record.projectId !== undefined) return record as T & { projectId: string | null }
    migrated++
    return { ...record, projectId: projectOfFolder(folders, record.workspaceId) }
  })
  return { records: out, migrated }
}
