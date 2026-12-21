// A thread states the host project it belongs to (SessionInfo.projectId): the project of its folder,
// set where the folder is set, and given once to records saved before it existed.
// docs/refactor/plan/thread-place.md, steps E1 (D3, D5).

import type { Project, SessionInfo, Folder } from '@zomfy/protocol'

/** What the session registry needs of the folders: which host project a folder belongs to. */
export interface FolderProjects {
  /** The folder's project; null for No project (the floating folder, a scratch folder) or a folder this host does not know. */
  projectIdOf(folderId: string): string | null
}

/**
 * The host's folders as FolderProjects: a folder's project as the host stores it. The floating folder and
 * scratch folders have none, nor does a folder whose project is gone.
 */
export function folderProjects(folders: { projectFolders(): { folder: Folder; project: Project }[] }): FolderProjects {
  return { projectIdOf: (folderId) => folders.projectFolders().find((f) => f.folder.id === folderId)?.project.id ?? null }
}

/** The project a thread in `workspaceId` belongs to; an outside ACP client's session (no folder) has none. */
export function projectOfFolder(folders: FolderProjects, folderId: string | null): string | null {
  return folderId === null ? null : folders.projectIdOf(folderId)
}

/**
 * Saved records from before a thread's folder was named `folderId` (rename step R1b), with the key
 * renamed; the key's old name is read here only. `migrated` counts the records renamed.
 */
export function withFolderIds<T extends object>(records: readonly T[]): { records: (Omit<T, 'workspaceId'> & { folderId: string | null })[]; migrated: number } {
  const OLD = 'workspaceId'
  let migrated = 0
  const out = records.map((record) => {
    if (!(OLD in record)) return record as unknown as Omit<T, 'workspaceId'> & { folderId: string | null }
    migrated++
    const { [OLD]: folderId, ...rest } = record as Record<string, unknown>
    return { ...rest, folderId } as unknown as Omit<T, 'workspaceId'> & { folderId: string | null }
  })
  return { records: out, migrated }
}

/**
 * Saved records of a floating folder by another name, `floating` from before each host named its own
 * after its id, or `floating-<old id>` after New host id, moved to this host's `floatingFolderId`
 * (docs/specs/floating-panel-without-project.md). `migrated` counts the records moved.
 */
export function withFloatingFolder<T extends Pick<SessionInfo, 'folderId'>>(records: readonly T[], floatingFolderId: string): { records: T[]; migrated: number } {
  let migrated = 0
  const out = records.map((record) => {
    const id = record.folderId
    if (id === null || id === floatingFolderId || (id !== 'floating' && !id.startsWith('floating-'))) return record
    migrated++
    return { ...record, folderId: floatingFolderId }
  })
  return { records: out, migrated }
}

/**
 * Saved records from before threads stated their project, given their folder's. Never matched by path:
 * the home folder can be a project's path, and the floating threads that run there are No project.
 * Records that already state one are kept as they are. `migrated` counts the records given one.
 */
export function withProjectIds<T extends Pick<SessionInfo, 'folderId'> & { projectId?: string | null }>(
  records: readonly T[],
  folders: FolderProjects
): { records: (T & { projectId: string | null })[]; migrated: number } {
  let migrated = 0
  const out = records.map((record) => {
    if (record.projectId !== undefined) return record as T & { projectId: string | null }
    migrated++
    return { ...record, projectId: projectOfFolder(folders, record.folderId) }
  })
  return { records: out, migrated }
}
