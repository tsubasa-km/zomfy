import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseBot, masterSeed, migrateBotsToMaster, type OldBot } from './master-migration'
import { MasterService } from './master-service'
import { masterPath } from './master-store'

// The one step from bots to one Master (docs/specs/master/overview.md#moving-to-one-master-in-one-step),
// on a copy of real-shaped data: the seeded master, a default bot and a bot in a repository the person
// chose, chats from Discord and Slack, their relay links, automations and a paired phone.

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup()
})

const OLD_MARK = '<!-- Written by Zomfy for this bot; edits here are replaced. Edit SOUL.md and MEMORY.md instead. -->'

const write = (path: string, value: unknown) => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value, null, 2))
}
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))

const discord = { source: 'discord', placeId: 'discord:g1:c1', externalId: 'thread-1' }
const slack = { source: 'slack', placeId: 'slack:T1:C1', externalId: '1700000000.0001' }

const bots: OldBot[] = [
  {
    id: 'b-zomfy',
    name: 'Zomfy',
    handle: 'zomfy',
    avatar: null,
    agent: 'claude',
    model: null,
    permissionMode: 'default',
    homeFolderId: 'w-zomfy',
    owner: { discord: 'u-owner' },
    askers: { discord: [{ id: 'u-ann', name: 'Ann', role: 'member' }] },
    paused: false,
    createdAt: 300,
    manager: true
  },
  {
    id: 'b-reviewer',
    name: 'Reviewer',
    handle: 'reviewer',
    avatar: null,
    agent: 'claude',
    model: 'opus',
    permissionMode: 'default',
    homeFolderId: 'w-reviewer',
    owner: { slack: 'U-OWNER' },
    askers: { discord: [{ id: 'u-ann', role: 'owner' }, { id: 'u-bob', name: 'Bob', role: 'member' }], slack: [{ id: 'U-CAT', role: 'member' }] },
    paused: false,
    createdAt: 100,
    isDefault: true
  },
  {
    id: 'b-writer',
    name: 'Writer',
    handle: 'writer',
    avatar: null,
    agent: 'codex',
    model: null,
    permissionMode: 'acceptEdits',
    homeFolderId: 'w-repo',
    owner: {},
    askers: {},
    paused: true,
    createdAt: 200
  }
]

/** A Zomfy home and the person's folders as an install with three bots has them. */
function oldInstall(options: { homesLeftProjects?: boolean } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'zomfy-master-migration-'))
  cleanups.push(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, '.zomfy')
  const zomfyDir = join(root, 'zomfy')
  const masterDir = join(zomfyDir, 'master')
  const repo = join(root, 'code', 'site')
  const homeOf: Record<string, string> = { 'w-zomfy': join(zomfyDir, 'bots', 'zomfy'), 'w-reviewer': join(zomfyDir, 'bots', 'reviewer'), 'w-repo': repo }
  for (const [handle, path] of [['zomfy', homeOf['w-zomfy']!], ['reviewer', homeOf['w-reviewer']!]] as const) {
    write(join(path, 'SOUL.md'), `# ${handle}\n\nThe ${handle} soul.\n`)
    write(join(path, 'MEMORY.md'), `# Memory\n\n2026-12-01 ${handle} remembers.\n`)
    write(join(path, 'memory', 'notes.md'), `${handle} notes\n`)
    write(join(path, 'AGENTS.md'), `${OLD_MARK}\n\n# You are ${handle}\n`)
    write(join(path, 'CLAUDE.md'), '@AGENTS.md\n')
    write(join(path, 'bot.json'), { handle })
  }
  write(join(repo, 'AGENTS.md'), '# The site’s own rules\n')
  write(join(repo, '.zomfy-bot', 'AGENTS.md'), `${OLD_MARK}\n\n# You are Writer\n`)
  write(join(repo, 'SOUL.md'), '# Writer\n\nWrites the docs.\n')
  write(join(repo, 'bot.json'), { handle: 'writer' })
  write(join(home, 'state.json'), {
    folders: [
      { id: 'w-zomfy', path: homeOf['w-zomfy'], projectId: null },
      { id: 'w-reviewer', path: homeOf['w-reviewer'], projectId: 'p-reviewer' },
      { id: 'w-repo', path: repo, projectId: 'p-site' }
    ]
  })
  write(join(home, 'bots.json'), {
    bots,
    accessRequests: [{ id: 'r1', botId: 'b-reviewer', source: 'discord', requester: { id: 'u-dan', name: 'Dan' }, message: null, createdAt: 1, conversation: discord }],
    notices: [{ id: 'n1', botId: 'b-reviewer', kind: 'webhook_alert', hookId: 'wh_1', condition: 'cap_reached', count: 200, createdAt: 2 }],
    masterSeededAt: 50,
    ...(options.homesLeftProjects ? { homesLeftProjectsAt: 60 } : {})
  })
  write(join(home, 'sessions', 'index.json'), [
    { id: 's-discord', folderId: 'w-reviewer', title: 'Fix the login', origin: 'bot', botId: 'b-reviewer', botFrom: { source: 'discord', externalId: 'thread-1', asker: 'Ann' } },
    { id: 's-slack', folderId: 'w-zomfy', title: 'Weekly notes', origin: 'bot', botId: 'b-zomfy', botFrom: { source: 'slack', externalId: '1700000000.0001' } },
    { id: 's-own', folderId: 'w-repo', title: 'My own chat' }
  ])
  write(join(home, 'automations', 'automations.json'), {
    automations: [
      { id: 'a-daily', name: 'Daily summary', enabled: true, nextRunAt: 9, trigger: { kind: 'schedule', rrule: 'FREQ=DAILY' }, folderId: 'w-zomfy', bot: { botId: 'b-zomfy', runsIn: 'new', resultsTo: { ref: 'slack:T1:C1' } } },
      { id: 'a-ci', name: 'CI failed', enabled: true, nextRunAt: null, trigger: { kind: 'github-event', kinds: ['ci_failed'], places: [] }, folderId: 'w-reviewer', bot: { botId: 'b-reviewer', runsIn: 'new', resultsTo: 'thread' } },
      { id: 'a-plain', name: 'Plain', enabled: true, nextRunAt: 5, trigger: { kind: 'schedule', rrule: 'FREQ=DAILY' }, folderId: 'w-repo' }
    ],
    runs: [{ id: 'run-1', automationId: 'a-daily' }]
  })
  write(join(home, 'connector', 'conversations.json'), [
    { conversation: discord, botId: 'b-reviewer', sessionId: 's-discord', lastActiveAt: 10 },
    { conversation: slack, botId: 'b-zomfy', sessionId: 's-slack', lastActiveAt: 20 }
  ])
  write(join(home, 'devices.json'), { devices: [{ id: 'd1', name: 'Phone', scopes: ['chats:read', 'bots:read'], push: { token: 'ExponentPushToken[x]', kinds: ['finished', 'bot'] } }] })
  write(join(home, 'todos.json'), [])
  return { root, home, masterDir, repo, homeOf }
}

describe('picking the Master', () => {
  test('the seeded master first, else the default, else the oldest', () => {
    expect(chooseBot(bots)?.id).toBe('b-zomfy')
    expect(chooseBot(bots.slice(1))?.id).toBe('b-reviewer')
    expect(chooseBot([bots[2]!, { ...bots[1]!, isDefault: false }])?.id).toBe('b-reviewer')
    expect(chooseBot([])).toBeNull()
  })

  test("the seeded master's name becomes Master; a name the person chose stays; askers and owners merge", () => {
    const seed = masterSeed(bots, 0)!
    expect(seed).toMatchObject({ id: 'b-zomfy', name: 'Master', owner: { discord: 'u-owner', slack: 'U-OWNER' }, paused: false })
    expect(seed.askers.discord).toEqual([
      { id: 'u-ann', name: 'Ann', role: 'owner' },
      { id: 'u-bob', name: 'Bob', role: 'member' }
    ])
    expect(seed.askers.slack).toEqual([{ id: 'U-CAT', role: 'member' }])
    expect(masterSeed([{ ...bots[0]!, name: 'Jeeves' }], 0)!.name).toBe('Jeeves')
    expect(masterSeed(bots.slice(1), 0)).toMatchObject({ id: 'b-reviewer', name: 'Reviewer', model: 'opus' })
  })
})

describe('the desktop computer', () => {
  test('several bots become one Master; everything they had points at it, and the old files are kept', async () => {
    const old = oldInstall()
    const lines: string[] = []
    await migrateBotsToMaster({ home: old.home, masterDir: old.masterDir, remoteHost: false, log: (l) => lines.push(l), now: 1000 })

    const saved = read(masterPath(old.home))
    expect(saved.master).toBeNull()
    expect(saved.seed).toMatchObject({ id: 'b-zomfy', name: 'Master' })
    expect(saved.migratedFromBotsAt).toBe(1000)
    expect(saved.accessRequests).toEqual([{ id: 'r1', source: 'discord', requester: { id: 'u-dan', name: 'Dan' }, message: null, createdAt: 1, conversation: discord }])
    expect(saved.notices[0]).not.toHaveProperty('botId')
    // Homes Zomfy made, in a project or not, leave their projects once the registry is up.
    expect(saved.homesToLeave).toEqual(['w-zomfy', 'w-reviewer'])

    // The Master's home: the chosen bot's soul as instructions, its memory; the others' as knowledge.
    expect(readFileSync(join(old.masterDir, 'INSTRUCTIONS.md'), 'utf8')).toContain('The zomfy soul.')
    expect(readFileSync(join(old.masterDir, 'MEMORY.md'), 'utf8')).toContain('zomfy remembers')
    expect(readFileSync(join(old.masterDir, 'memory', 'notes.md'), 'utf8')).toBe('zomfy notes\n')
    expect(readFileSync(join(old.masterDir, 'knowledge', 'former-bots', 'reviewer', 'SOUL.md'), 'utf8')).toContain('The reviewer soul.')
    expect(readFileSync(join(old.masterDir, 'knowledge', 'former-bots', 'reviewer', 'MEMORY.md'), 'utf8')).toContain('reviewer remembers')
    expect(readFileSync(join(old.masterDir, 'knowledge', 'former-bots', 'writer', 'SOUL.md'), 'utf8')).toContain('Writes the docs.')

    // Old homes: Zomfy's rules point at the Master; the person's files stay; the repository keeps its own rules.
    const formerRules = readFileSync(join(old.homeOf['w-reviewer']!, 'AGENTS.md'), 'utf8')
    expect(formerRules).toContain('You are the Master')
    expect(formerRules).toContain(join(old.masterDir, 'AGENTS.md').replace(/\\/g, '/'))
    expect(existsSync(join(old.homeOf['w-reviewer']!, 'bot.json'))).toBe(false)
    expect(existsSync(join(old.homeOf['w-reviewer']!, 'SOUL.md'))).toBe(true)
    expect(readFileSync(join(old.repo, 'AGENTS.md'), 'utf8')).toBe('# The site’s own rules\n')
    expect(existsSync(join(old.repo, '.zomfy-bot'))).toBe(false)
    expect(existsSync(join(old.repo, 'bot.json'))).toBe(false)
    expect(existsSync(join(old.repo, 'SOUL.md'))).toBe(true)

    // Chats keep their folders as Master chats.
    expect(read(join(old.home, 'sessions', 'index.json'))).toEqual([
      { id: 's-discord', folderId: 'w-reviewer', title: 'Fix the login', origin: 'master', masterFrom: { source: 'discord', externalId: 'thread-1', asker: 'Ann' } },
      { id: 's-slack', folderId: 'w-zomfy', title: 'Weekly notes', origin: 'master', masterFrom: { source: 'slack', externalId: '1700000000.0001' } },
      { id: 's-own', folderId: 'w-repo', title: 'My own chat' }
    ])
    // Automations are the Master's and stay on; the plain one is untouched.
    const automations = read(join(old.home, 'automations', 'automations.json'))
    expect(automations.automations[0]).toMatchObject({ id: 'a-daily', enabled: true, nextRunAt: 9, master: { runsIn: 'new', resultsTo: { ref: 'slack:T1:C1' } } })
    expect(automations.automations[1]).toMatchObject({ id: 'a-ci', enabled: true, master: { runsIn: 'new', resultsTo: 'thread' } })
    for (const a of automations.automations) {
      expect(a).not.toHaveProperty('bot')
      expect(a.master ?? {}).not.toHaveProperty('botId')
    }
    expect(automations.automations[2]).toEqual({ id: 'a-plain', name: 'Plain', enabled: true, nextRunAt: 5, trigger: { kind: 'schedule', rrule: 'FREQ=DAILY' }, folderId: 'w-repo' })
    expect(automations.runs).toEqual([{ id: 'run-1', automationId: 'a-daily' }])
    // The relay's Discord and Slack conversations both reach the Master, by the id the relay knows.
    expect(read(join(old.home, 'connector', 'conversations.json')).map((l: { botId: string }) => l.botId)).toEqual(['b-zomfy', 'b-zomfy'])
    // The phone reads the Master and hears its pushes.
    expect(read(join(old.home, 'devices.json')).devices[0]).toMatchObject({ scopes: ['chats:read', 'master:read'], push: { kinds: ['finished', 'master'] } })

    // Backups of every rewritten file, and bots.json kept once.
    for (const file of ['sessions/index.json', 'automations/automations.json', 'connector/conversations.json', 'devices.json']) {
      expect(existsSync(join(old.home, `${file}.before-master`))).toBe(true)
    }
    expect(read(join(old.home, 'sessions', 'index.json.before-master'))[0].origin).toBe('bot')
    expect(existsSync(join(old.home, 'bots.json'))).toBe(false)
    expect(read(join(old.home, 'bots.json.migrated')).bots).toHaveLength(3)
    expect(read(join(old.home, 'todos.json'))).toEqual([])
    expect(lines.join('\n')).toContain('3 bot(s) became the Master "Master"')
  })

  test('a second start changes nothing', async () => {
    const old = oldInstall()
    await migrateBotsToMaster({ home: old.home, masterDir: old.masterDir, remoteHost: false, log: () => undefined, now: 1000 })
    const files = ['master.json', 'sessions/index.json', 'automations/automations.json', 'connector/conversations.json', 'devices.json'].map((f) => join(old.home, f))
    const before = files.map((f) => readFileSync(f, 'utf8'))
    const lines: string[] = []
    await migrateBotsToMaster({ home: old.home, masterDir: old.masterDir, remoteHost: false, log: (l) => lines.push(l), now: 2000 })
    expect(files.map((f) => readFileSync(f, 'utf8'))).toEqual(before)
    expect(lines).toEqual([])
  })

  test('a home that already left its project is not asked to leave again', async () => {
    const old = oldInstall({ homesLeftProjects: true })
    await migrateBotsToMaster({ home: old.home, masterDir: old.masterDir, remoteHost: false, log: () => undefined })
    expect(read(masterPath(old.home)).homesToLeave).toBeUndefined()
  })

  test('the daemon then makes the Master from the seed, keeps the instructions, and the former homes leave their projects', async () => {
    const old = oldInstall()
    await migrateBotsToMaster({ home: old.home, masterDir: old.masterDir, remoteHost: false, log: () => undefined })
    const projectFolders = new Set(['w-reviewer', 'w-repo'])
    const folders = new Map(Object.entries(old.homeOf))
    const service = new MasterService({
      home: old.home,
      masterDir: old.masterDir,
      folders: {
        folderPath: (id) => folders.get(id) ?? null,
        homeAtPath: async (path) => {
          folders.set('w-master', path)
          return { id: 'w-master' }
        },
        leaveProject: async (id) => projectFolders.delete(id)
      },
      chats: { create: () => 's', exists: () => true, busy: () => false, waitIdle: async () => undefined, run: async () => ({ stopReason: 'end_turn', text: '' }), stop: () => undefined, adoptable: () => null, inHome: () => true, moveHome: async () => undefined, follow: async () => undefined, fresh: async () => undefined },
      broadcast: () => undefined
    })
    const master = (await service.prepare())!
    expect(master).toMatchObject({ id: 'b-zomfy', name: 'Master', homeFolderId: 'w-master' })
    expect([...projectFolders]).toEqual(['w-repo'])
    expect(readFileSync(join(old.masterDir, 'INSTRUCTIONS.md'), 'utf8')).toContain('The zomfy soul.')
    expect(readFileSync(join(old.masterDir, 'AGENTS.md'), 'utf8')).toContain("You are Master, the person's Master")
    expect(service.accessRequests()).toHaveLength(1)
    service.stop()
  })

  test('no bots.json: nothing happens', async () => {
    const old = oldInstall()
    rmSync(join(old.home, 'bots.json'))
    await migrateBotsToMaster({ home: old.home, masterDir: old.masterDir, remoteHost: false, log: () => undefined })
    expect(existsSync(masterPath(old.home))).toBe(false)
    expect(read(join(old.home, 'sessions', 'index.json'))[0].origin).toBe('bot')
  })
})

describe('a WSL or SSH host', () => {
  test('keeps no Master: its bot automations are turned off, the person gets a to-do, and the homes stop being bots', async () => {
    const old = oldInstall()
    await migrateBotsToMaster({ home: old.home, masterDir: old.masterDir, remoteHost: true, log: () => undefined, now: 1000 })
    const saved = read(masterPath(old.home))
    expect(saved).toMatchObject({ master: null, accessRequests: [], notices: [], migratedFromBotsAt: 1000, homesToLeave: ['w-zomfy', 'w-reviewer'] })
    expect(saved.seed).toBeUndefined()
    expect(existsSync(old.masterDir)).toBe(false)
    const automations = read(join(old.home, 'automations', 'automations.json')).automations
    expect(automations[0]).toMatchObject({ id: 'a-daily', enabled: false, nextRunAt: null, master: { runsIn: 'new' } })
    expect(automations[1]).toMatchObject({ id: 'a-ci', enabled: false })
    expect(automations[2]).toMatchObject({ id: 'a-plain', enabled: true })
    const todos = read(join(old.home, 'todos.json'))
    expect(todos).toHaveLength(1)
    expect(todos[0].text).toContain('2 of their automation(s) were turned off')
    expect(readFileSync(join(old.homeOf['w-zomfy']!, 'AGENTS.md'), 'utf8')).toContain('not on this host')
    expect(existsSync(join(old.repo, '.zomfy-bot'))).toBe(false)
    // The relay's links are left: no Master here answers them.
    expect(read(join(old.home, 'connector', 'conversations.json'))[0].botId).toBe('b-reviewer')
    expect(existsSync(join(old.home, 'bots.json.migrated'))).toBe(true)
  })
})
