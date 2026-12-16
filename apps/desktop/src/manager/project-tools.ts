import { NOT_A_GIT_REPOSITORY } from '@zomfy/protocol'
import { addProjectOnHost, loadHostState } from '@/features/add-project'
import { allProjects, getState } from '@/session-store'
import { LOCAL_HOST, type HostAddress } from '@/daemon/hosts'
import { setHarnessState } from '@/app/host-reactions'
import { optString, reqString, ToolError } from './tool-args'
import { hostConnected } from './session-listing'

// add_project: what the person's Add project dialog does (lib/project-add-completion.ts), for an agent.
// It adds the project and nothing else: the window stays where it is, and no chat starts.

function optStrings(args: Record<string, unknown>, key: string): string[] | undefined {
  const value = args[key]
  if (value === undefined) return undefined
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string' && v.trim() !== '')) {
    throw new ToolError(`${key} must be a list of paths`)
  }
  return value
}

export async function addProjectTool(args: Record<string, unknown>): Promise<unknown> {
  const path = reqString(args, 'path')
  const hostId = (optString(args, 'hostId') ?? LOCAL_HOST) as HostAddress
  if (!getState().hosts[hostId]) throw new ToolError(`Unknown host ${hostId}; use list_hosts for ids.`)
  if (!hostConnected(hostId)) throw new ToolError(`${hostId} is out of contact; try again once it is back.`)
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
  // The state broadcast may trail the reply: list_projects right after must already show the project.
  const state = await loadHostState(hostId).catch(() => null)
  if (state) setHarnessState(hostId, state)
  const primary = (state ?? getState().hosts[hostId]?.harness)?.folders.find((f) => f.projectId === project.id && f.isPrimary)
  return {
    projectId: project.id,
    hostId,
    name: project.displayName ?? project.name,
    path: project.path,
    kind: project.kind,
    alreadyAdded,
    folderId: primary?.id ?? null,
    next: alreadyAdded
      ? 'It was already a project and is left as it is (a displayName or repos given here were not applied).'
      : 'Added. Its main checkout is folderId: start a chat there with create_session, or a branch of its own with create_worktree.'
  }
}
