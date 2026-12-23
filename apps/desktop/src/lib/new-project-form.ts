import type { FolderInspection } from '@zomfy/protocol'
import { folderNameProblem, joinHostPath, projectFolderName, repoFolderName, type FolderNameProblem } from '@/lib/project-target-path'

// What the New project dialog's two fields mean and what its button does (docs/specs/projects-by-name.md, "The dialog").

/** `https://host/path`, `ssh://…`, `git://…`, `file://…`, or git's own `user@host:path`. */
export function isRepositoryUrl(text: string): boolean {
  const typed = text.trim()
  return /^(?:https?|ssh|git):\/\/[^/\s]+\/[^\s]+$/i.test(typed) || /^file:\/\/\S+$/i.test(typed) || /^[\w.-]+@[\w.-]+:[^\s]+$/.test(typed)
}

/** A path rather than a folder's name: from the home folder, a root, a drive or a share. */
export function isFolderPath(text: string): boolean {
  return /^(?:~$|~[\\/]|\/|[A-Za-z]:[\\/]|\\\\)/.test(text.trim())
}

export interface NewProjectFields {
  name: string
  folder: string
  /** The repository to clone, once taken out of the field it was entered in. */
  url: string | null
}

/** A URL in Name or Folder moves to its own line: Folder gets the repository's name, unless one was typed. */
export function takeUrl(fields: NewProjectFields): NewProjectFields {
  if (fields.url !== null) return fields
  const inName = isRepositoryUrl(fields.name)
  if (!inName && !isRepositoryUrl(fields.folder)) return fields
  const url = (inName ? fields.name : fields.folder).trim()
  const typedFolder = inName && !isRepositoryUrl(fields.folder) ? fields.folder.trim() : ''
  return { name: inName ? '' : fields.name, folder: typedFolder || repoFolderName(url), url }
}

export type NewProjectEntry =
  | { kind: 'none' }
  | { kind: 'path'; path: string }
  /** `path` is where it goes, null while the name cannot be a folder's. */
  | { kind: 'named' | 'clone'; url: string | null; path: string | null; problem: FolderNameProblem | null }

/** What the fields hold, `projectsFolder` being the host's. */
export function readEntry(typed: NewProjectFields, projectsFolder: string): NewProjectEntry {
  const { folder, url } = takeUrl(typed)
  if (url === null && !folder.trim()) return { kind: 'none' }
  if (url === null && isFolderPath(folder)) return { kind: 'path', path: folder.trim() }
  const problem = folderNameProblem(folder)
  const path = problem || !projectsFolder ? null : joinHostPath(projectsFolder, projectFolderName(folder))
  return { kind: url === null ? 'named' : 'clone', url, path, problem }
}

export type NewProjectAction = 'create' | 'open' | 'clone'

/** What the button does; `possible` is false for what cannot work. An unanswered inspection keeps it possible: the submit asks again. */
export function actionFor(entry: NewProjectEntry, found: FolderInspection | null | undefined): { action: NewProjectAction; possible: boolean } {
  switch (entry.kind) {
    case 'none':
      return { action: 'create', possible: false }
    case 'path':
      return { action: 'open', possible: found?.exists !== false }
    case 'clone':
      return { action: 'clone', possible: !entry.problem && !found?.exists }
    case 'named':
      return { action: found?.exists && (found.projectId || !found.empty) ? 'open' : 'create', possible: !entry.problem }
  }
}
