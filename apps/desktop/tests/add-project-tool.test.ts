import { afterEach, expect, mock, test } from 'bun:test'
import { HARNESS_METHODS, NOT_A_GIT_REPOSITORY, isManagerToolName, MANAGER_TOOLS, type Project } from '@zomfy/protocol'

// The add_project tool (harness MCP): an agent adds a folder as a project the way the person's Add
// project dialog does, through the host's `_harness/projects/add`, and gets the project back.

const sent: { method: string; params: Record<string, unknown>; hostId: string }[] = []
const projects: (Project & { hostId: string })[] = []
let added: Project | Error = { id: 'p-new', name: 'mitakouki', displayName: '三田工機', path: 'C:\\dev\\mitakouki', kind: 'git' }
const hosts: Record<string, { connection: { kind: string }; harness?: unknown }> = {
  local: { connection: { kind: 'connected' } },
  'wsl:Ubuntu': { connection: { kind: 'disconnected' } }
}
const stateSets: string[] = []

const connection = { ...(await import('../src/daemon-connection.ts')) }
mock.module('@/daemon-connection', () => ({
  ...connection,
  harnessRequest: async (method: string, params: Record<string, unknown>, hostId: string) => {
    sent.push({ method, params, hostId })
    if (method === HARNESS_METHODS.projectAdd) {
      if (added instanceof Error) throw added
      return added
    }
    if (method === HARNESS_METHODS.stateGet) {
      const project = added as Project
      return { projects: [project], folders: [{ id: 'f-main', projectId: project.id, isPrimary: true }] }
    }
    throw new Error(`unexpected ${method}`)
  }
}))
const store = { ...(await import('../src/session-store.ts')) }
mock.module('@/session-store', () => ({
  ...store,
  getState: () => ({ ...store.getState(), hosts }),
  allProjects: () => projects
}))
const reactions = { ...(await import('../src/app/host-reactions.ts')) }
mock.module('@/app/host-reactions', () => ({ ...reactions, setHarnessState: (hostId: string) => void stateSets.push(hostId) }))

const { addProjectTool } = await import('../src/manager/project-tools.ts')

afterEach(() => {
  sent.splice(0)
  projects.splice(0)
  stateSets.splice(0)
  added = { id: 'p-new', name: 'mitakouki', displayName: '三田工機', path: 'C:\\dev\\mitakouki', kind: 'git' }
})

test('add_project is a harness tool the manager may call', () => {
  expect(isManagerToolName('add_project')).toBe(true)
  const tool = MANAGER_TOOLS.find((t) => t.name === 'add_project')!
  expect(tool.inputSchema.required).toEqual(['path'])
  expect(tool.readOnly).toBe(false)
})

test('a new folder is added on this computer by default, as a git project, and its main checkout comes back', async () => {
  const result = (await addProjectTool({ path: 'C:\\dev\\mitakouki', displayName: '三田工機' })) as Record<string, unknown>
  expect(sent[0]).toEqual({
    method: HARNESS_METHODS.projectAdd,
    params: { path: 'C:\\dev\\mitakouki', requireGit: true, displayName: '三田工機' },
    hostId: 'local'
  })
  expect(stateSets).toEqual(['local'])
  expect(result).toMatchObject({ projectId: 'p-new', hostId: 'local', name: '三田工機', kind: 'git', alreadyAdded: false, folderId: 'f-main' })
})

test('a folder already added comes back as that project, marked alreadyAdded', async () => {
  added = { id: 'p-old', name: 'zomfy', path: 'C:\\dev\\Zomfy', kind: 'git' }
  projects.push({ ...added, hostId: 'local' })
  const result = (await addProjectTool({ path: 'C:\\dev\\Zomfy\\apps', displayName: 'Other' })) as Record<string, unknown>
  expect(result).toMatchObject({ projectId: 'p-old', alreadyAdded: true })
  expect(String(result.next)).toContain('not applied')
})

test('a folder outside git is refused unless allowNonGit, and then added as a plain folder', async () => {
  added = new Error(`${NOT_A_GIT_REPOSITORY}: C:\\notes`)
  await expect(addProjectTool({ path: 'C:\\notes' })).rejects.toThrow('allowNonGit')
  added = { id: 'p-notes', name: 'notes', path: 'C:\\notes', kind: 'folder' }
  sent.splice(0)
  await addProjectTool({ path: 'C:\\notes', allowNonGit: true })
  expect(sent[0]!.params).toEqual({ path: 'C:\\notes', requireGit: false })
})

test('another host is reached when connected; an unknown or out-of-contact host is an error before anything is sent', async () => {
  await expect(addProjectTool({ path: '/home/me/app', hostId: 'ssh:nowhere' })).rejects.toThrow('Unknown host')
  await expect(addProjectTool({ path: '/home/me/app', hostId: 'wsl:Ubuntu' })).rejects.toThrow('out of contact')
  expect(sent).toEqual([])
  hosts['wsl:Ubuntu']!.connection.kind = 'connected'
  await addProjectTool({ path: '/home/me/app', hostId: 'wsl:Ubuntu', repos: ['api', 'web'] })
  expect(sent[0]).toMatchObject({ hostId: 'wsl:Ubuntu', params: { path: '/home/me/app', requireGit: true, repos: ['api', 'web'] } })
  hosts['wsl:Ubuntu']!.connection.kind = 'disconnected'
})

test('a path is required and repos must be paths', async () => {
  await expect(addProjectTool({})).rejects.toThrow('path is required')
  await expect(addProjectTool({ path: 'C:\\dev\\x', repos: 'api' })).rejects.toThrow('repos must be a list')
})
