import { FOLDER_NOT_EMPTY, NOT_A_GIT_REPOSITORY, type Project } from '@zomfy/protocol'
import { addProjectOnHost, createProjectOnHost, loadHostState } from '@/features/add-project'
import { allProjects, getState } from '@/session-store'
import { LOCAL_HOST, type HostAddress } from '@/daemon/hosts'
import { setHarnessState } from '@/app/host-reactions'
import { folderNameProblem } from '@/lib/project-target-path'
import { optString, reqString, ToolError } from './tool-args'
import { hostConnected } from './session-listing'

// add_project and create_project: what the person's New project dialog does (lib/project-add-completion.ts), for an agent.
// They make the project and nothing else: the window stays where it is, and no chat starts.

function optStrings(args: Record<string, unknown>, key: string): string[] | undefined {
  const value = args[key]
  if (value === undefined) return undefined
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string' && v.trim() !== '')) {
    throw new ToolError(`${key} must be a list of paths`)
  }
  return value
}

/** The host asked for, this computer when left out; it must be known and in contact. */
function reqHost(args: Record<string, unknown>): HostAddress {
  const hostId = (optString(args, 'hostId') ?? LOCAL_HOST) as HostAddress
  if (!getState().hosts[hostId]) throw new ToolError(`Unknown host ${hostId}; use list_hosts for ids.`)
  if (!hostConnected(hostId)) throw new ToolError(`${hostId} is out of contact; try again once it is back.`)
  return hostId
}

/** What both tools say of a project. The state broadcast may trail the reply: list_projects right after must already show it. */
async function projectResult(hostId: HostAddress, project: Project) {
  const state = await loadHostState(hostId).catch(() => null)
  if (state) setHarnessState(hostId, state)
  const primary = (state ?? getState().hosts[hostId]?.harness)?.folders.find((f) => f.projectId === project.id && f.isPrimary)
  return { projectId: project.id, hostId, name: project.displayName ?? project.name, path: project.path, kind: project.kind, folderId: primary?.id ?? null }
}

export async function createProjectTool(args: Record<string, unknown>): Promise<unknown> {
  const folder = reqString(args, 'folder')
  const hostId = reqHost(args)
  if (folderNameProblem(folder)) throw new ToolError(`${folder} cannot be a folder's name. Give a name, not a path: the folder is made in the host's Projects folder.`)
  const displayName = optString(args, 'name')
  const project = await createProjectOnHost(hostId, { folder, ...(displayName ? { displayName } : {}) }).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes(FOLDER_NOT_EMPTY)) throw new ToolError(`${message}. Nothing was changed. Add that folder as it is with add_project, or pick another name.`)
    throw error
  })
  return {
    ...(await projectResult(hostId, project)),
    next: 'Created. Its folder is folderId: start a chat there with create_session, or take this chat there with move_chat.'
  }
}

export async function addProjectTool(args: Record<string, unknown>): Promise<unknown> {
  const path = reqString(args, 'path')
  const hostId = reqHost(args)
  const displayName = optString(args, 'displayName')
  const repos = optStrings(args, 'repos')
  const known = new Set(allProjects().filter((p) => p.hostId === hostId).map((p) => p.id))
  const params = {
    path,
    requireGit: args.allowNonGit !== true,
    ...(displayName ? { displayName } : {}),
    ...(repos ? { repos } : {})
  }
  const project = await addProjectOnHost(hostId, params).catch((error: unknown) => {
    const message = error instanceof Error ? error.message : String(error)
    if (message.includes(NOT_A_GIT_REPOSITORY)) {
      throw new ToolError(`${path} is not in a git repository. Pass allowNonGit: true to add it as a plain folder, only if the person wants that.`)
    }
    throw error
  })
  const alreadyAdded = known.has(project.id)
  return {
    ...(await projectResult(hostId, project)),
    alreadyAdded,
    next: alreadyAdded
      ? 'It was already a project and is left as it is (a displayName or repos given here were not applied).'
      : 'Added. Its main checkout is folderId: start a chat there with create_session, or a branch of its own with create_worktree.'
  }
}
