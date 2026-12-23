import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { FOLDER_NOT_EMPTY, type HostingAccountRef, type PublishRepoParams } from '@zomfy/protocol'
import { git } from './git-cli.ts'
import { HostingAccounts } from './hosting-account-service.ts'
import type { HostingRunner } from './hosting-cli.ts'
import { resolveHostingRemote } from './hosting-remote.ts'
import { HostingTokenStore } from './hosting-token-store.ts'
import { inspectFolder, publishProject } from './project-accounts.ts'
import { ProjectRegistry } from './project-registry'
import { createProject } from './repo-bootstrap.ts'

// docs/specs/projects-by-name.md, "No remote needed": creating with no git identity, no git and no
// remote, and publishing afterwards. Real git takes seconds per test on a busy Windows runner.
setDefaultTimeout(60_000)

// In a temporary folder, with git reading no one's own settings: an empty global config of the test's own.
let root: string
let parent: string
let globalConfig: string
let folders: ProjectRegistry
// Read one by one: a copy of process.env loses that Windows takes PATH and Path for the same name.
const saved = { GIT_CONFIG_GLOBAL: process.env.GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM: process.env.GIT_CONFIG_NOSYSTEM, PATH: process.env.PATH }

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'project-create-')))
  parent = join(root, 'projects')
  globalConfig = join(root, 'gitconfig')
  await writeFile(globalConfig, '')
  process.env.GIT_CONFIG_GLOBAL = globalConfig
  process.env.GIT_CONFIG_NOSYSTEM = '1'
  folders = new ProjectRegistry(join(root, 'home', 'state.json'))
})

afterEach(async () => {
  for (const key of ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'PATH'] as const) {
    if (saved[key] === undefined) delete process.env[key]
    else process.env[key] = saved[key]
  }
  await rm(root, { recursive: true, force: true })
})

describe('a project created from a folder name', () => {
  test('is a repository with a first commit, its name shown and its threads in its own folder', async () => {
    const project = await createProject(folders, parent, { folder: 'estimate-tool', displayName: '見積ツール' })
    expect(project).toMatchObject({ name: 'estimate-tool', displayName: '見積ツール', path: join(parent, 'estimate-tool'), kind: 'git', newThreadWorktrees: false })
    expect(await git(project.path, ['log', '--format=%s'])).toBe('Initial commit')
    expect(await git(project.path, ['remote'])).toBe('')
  })

  test('with no git identity gets a local one; the global config stays as it was', async () => {
    const project = await createProject(folders, parent, { folder: 'app' })
    expect(await git(project.path, ['log', '--format=%an <%ae>'])).toBe('Zomfy <zomfy@localhost>')
    expect(await readFile(globalConfig, 'utf8')).toBe('')
  })

  test("the person's own identity is used when it is set", async () => {
    await writeFile(globalConfig, '[user]\n\tname = Me\n\temail = me@example.com\n')
    const project = await createProject(folders, parent, { folder: 'app' })
    expect(await git(project.path, ['log', '--format=%an <%ae>'])).toBe('Me <me@example.com>')
    expect(await git(project.path, ['config', '--local', '--get', 'user.name'], { quiet: true }).catch(() => 'unset')).toBe('unset')
  })

  test('on a host without git is a plain folder', async () => {
    process.env.PATH = root
    const project = await createProject(folders, parent, { folder: 'app' })
    expect(project).toMatchObject({ kind: 'folder', path: join(parent, 'app') })
    expect(await readdir(project.path)).toEqual([])
  })

  test('takes an empty folder and refuses one with files, leaving it as it was', async () => {
    await mkdir(join(parent, 'empty'), { recursive: true })
    expect((await createProject(folders, parent, { folder: 'empty' })).kind).toBe('git')
    await mkdir(join(parent, 'full'))
    await writeFile(join(parent, 'full', 'notes.txt'), 'mine')
    await expect(createProject(folders, parent, { folder: 'full' })).rejects.toThrow(FOLDER_NOT_EMPTY)
    expect(await readdir(join(parent, 'full'))).toEqual(['notes.txt'])
    expect((await folders.snapshot()).projects).toHaveLength(1)
  })

  test('refuses an empty folder that is a project already', async () => {
    await mkdir(join(parent, 'plain'), { recursive: true })
    await folders.addProject(join(parent, 'plain'))
    await expect(createProject(folders, parent, { folder: 'plain' })).rejects.toThrow('already a project')
    expect(existsSync(join(parent, 'plain', '.git'))).toBe(false)
  })

  test('needs a folder name', async () => {
    await expect(createProject(folders, parent, { folder: ' ' })).rejects.toThrow('Enter a folder name')
  })
})

test('an inspected folder says whether it is free, has files, or is a project', async () => {
  const project = await createProject(folders, parent, { folder: 'app' })
  await mkdir(join(parent, 'empty'))
  await mkdir(join(parent, 'full'))
  await writeFile(join(parent, 'full', 'notes.txt'), 'mine')
  const { projects } = await folders.snapshot()
  const look = (name: string) => inspectFolder(join(parent, name), projects)
  expect(await look('nothing')).toMatchObject({ exists: false, empty: false, projectId: null })
  expect(await look('empty')).toMatchObject({ exists: true, empty: true, projectId: null })
  expect(await look('full')).toMatchObject({ exists: true, empty: false, projectId: null })
  expect(await look('app')).toMatchObject({ exists: true, empty: false, projectId: project.id })
})

test('an added folder keeps giving new threads worktrees', async () => {
  await mkdir(join(root, 'mine'))
  expect((await folders.addProject(join(root, 'mine'))).newThreadWorktrees).toBeUndefined()
})

describe('publishing to GitHub', () => {
  const me: HostingAccountRef = { provider: 'github', host: 'github.com', login: 'me' }
  const publish: PublishRepoParams = { account: me, visibility: 'private' }
  // No real gh: the account service and the run both answer from here.
  const accounts = () =>
    new HostingAccounts({
      run: async () => ({ stdout: '', stderr: '', code: 1 }),
      store: new HostingTokenStore(join(root, 'hosting-accounts.json')),
      fetchUser: async () => ({})
    })
  const localConfig = (path: string) => readFile(join(path, '.git', 'config'), 'utf8')

  test('creates the repository from the folder and pushes, as the account', async () => {
    const project = await createProject(folders, parent, { folder: 'app' })
    const calls: string[][] = []
    const gh: HostingRunner = async (_tool, cwd, args) => {
      calls.push(args)
      await git(cwd, ['remote', 'add', 'origin', 'https://github.com/team/app.git'])
      return ''
    }
    const published = await publishProject(folders, accounts(), project, { ...publish, owner: 'team' }, gh)
    expect(calls).toEqual([['repo', 'create', 'team/app', '--private', '--source', project.path, '--remote', 'origin', '--push']])
    expect(published.hostingAccount).toEqual(me)
    await expect(publishProject(folders, accounts(), published, publish, gh)).rejects.toThrow('already has a remote')
  })

  test('a remote added since the last look is found at once', async () => {
    const project = await createProject(folders, parent, { folder: 'app' })
    expect((await resolveHostingRemote(project.path)).availability.state).toBe('no-remote')
    await git(project.path, ['remote', 'add', 'origin', 'https://github.com/me/app.git'])
    expect((await resolveHostingRemote(project.path)).remote).toMatchObject({ provider: 'github', path: 'me/app' })
  })

  test('a refused one says why and leaves the project as it was', async () => {
    const project = await createProject(folders, parent, { folder: 'app' })
    const before = await localConfig(project.path)
    await expect(publishProject(folders, accounts(), project, publish, async () => Promise.reject(new Error('Name already exists')))).rejects.toThrow('Name already exists')
    expect((await folders.snapshot()).projects[0]!.hostingAccount).toBeUndefined()
    expect(await localConfig(project.path)).toBe(before)
  })

  test('a push that fails takes the remote back and names what is left on GitHub', async () => {
    const project = await createProject(folders, parent, { folder: 'app' })
    const gh: HostingRunner = async (_tool, cwd) => {
      await git(cwd, ['remote', 'add', 'origin', 'https://github.com/me/app.git'])
      throw new Error('push failed')
    }
    await expect(publishProject(folders, accounts(), project, publish, gh)).rejects.toThrow('me/app was made on GitHub')
    expect(await git(project.path, ['remote'])).toBe('')
  })

  test('a plain folder is refused', async () => {
    await mkdir(join(root, 'plain'))
    await expect(publishProject(folders, accounts(), await folders.addProject(join(root, 'plain')), publish)).rejects.toThrow('Only a git project')
  })
})
