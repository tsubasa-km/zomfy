import { afterAll, beforeAll, expect, mock, test } from 'bun:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import * as acp from '@agentclientprotocol/sdk'
import type { Options, query, SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { HARNESS_METHODS, PROMPT_FROM_AGENT_META, NEXT_STEPS_HINT, type ChatAgentId, type ChatPermissionMode, type CodexConnection, type ProjectThreadCatalog, type SessionInfo } from '@zomfy/protocol'
import * as launchSpecs from './chat-agent-launch-specs.ts'
import * as claudeCatalog from './claude-catalog.ts'
import { git } from './git-cli.ts'

// harness-agent's prompt() with Codex over ACP and Direct, and another ACP agent, run as fake
// agents (acp-fake-agent.fixture.ts, codex-app-server.fixture.ts) in real child processes
// (codex-and-acp-parity.md). harness-agent-external.test.ts runs this file in its own process,
// with ZOMFY_HOME in a temporary folder: nothing here reads or writes the person's ~/.zomfy.

const home = process.env.ZOMFY_HOME
if (!home || !process.env.ZOMFY_SCENARIO) throw new Error('Run through harness-agent-external.test.ts, which gives it its own ZOMFY_HOME')

let connection: CodexConnection = 'acp'
let forkHistory: string | null = null
mock.module('./chat-agent-launch-specs.ts', () => ({
  ...launchSpecs,
  codexConnection: async () => connection,
  resolveChatAgent: async (agent: ChatAgentId) => ({
    status: 'ready',
    argv: agent === 'codex' && forkHistory
      ? [process.execPath, join(import.meta.dir, 'codex-fork.fixture.ts'), connection, forkHistory]
      : [process.execPath, join(import.meta.dir, agent === 'codex' && connection === 'app-server' ? 'codex-app-server.fixture.ts' : 'acp-fake-agent.fixture.ts')],
    // Codex offers codex-acp's modes; the other agent (Goose here) offers none.
    env: agent === 'codex' ? { FAKE_ACP_CODEX_MODES: '1', FAKE_ACP_CODEX_MODELS: '1' } : {},
    display: 'fake',
    ...(agent === 'codex' ? { codexConnection: connection } : {})
  })
}))
mock.module('./claude-catalog.ts', () => ({
  ...claudeCatalog,
  claudeProjectModels: async () => [
    { value: 'default', displayName: 'Default', description: '', efforts: ['low'], supportsAutoMode: true },
    { value: 'test-claude', displayName: 'Test Claude', description: '', efforts: ['medium', 'high'] }
  ]
}))

const { createHarnessAgent } = await import('./harness-agent.ts')
const { releaseFinishedTurn } = await import('./claude-turn.ts')
const { useQueryForTests } = await import('./claude-query.ts')
const { ProjectRegistry } = await import('./project-registry')
const { SessionRegistry } = await import('./session-registry.ts')
const { folderProjects } = await import('./thread-project.ts')
const { TerminalManager } = await import('./terminal-manager.ts')

const folders = new ProjectRegistry(join(home, 'state.json'))
const sessions = new SessionRegistry(folderProjects(folders))
const terminals = new TerminalManager()
/** The asks that reached the window, and how the window answers them. */
const asked: acp.RequestPermissionRequest[] = []
let client: acp.ClientConnection
let first = ''
let second = ''

async function repo(name: string): Promise<string> {
  const path = join(home!, name)
  await mkdir(path, { recursive: true })
  await git(path, ['init', '-b', 'main'])
  for (const [k, v] of [['user.name', 't'], ['user.email', 't@example.com'], ['commit.gpgsign', 'false']] as const) await git(path, ['config', k, v])
  await writeFile(join(path, 'a.txt'), 'one\n')
  await git(path, ['add', 'a.txt'])
  await git(path, ['commit', '-m', 'one'])
  return path
}

async function primaryOf(path: string): Promise<string> {
  const project = await folders.addProject(path)
  const found = (await folders.snapshot()).folders.find((w) => w.projectId === project.id && w.isPrimary)
  if (!found) throw new Error('No primary workspace')
  return found.id
}

beforeAll(async () => {
  await folders.load()
  await sessions.load()
  first = await primaryOf(await repo('first'))
  second = await primaryOf(await repo('second'))
  const app = createHarnessAgent(folders, sessions, terminals)
  const toAgent = new TransformStream<Uint8Array, Uint8Array>()
  const toClient = new TransformStream<Uint8Array, Uint8Array>()
  app.connect(acp.ndJsonStream(toClient.writable, toAgent.readable))
  client = acp
    .client({ name: 'scenario' })
    .onRequest('session/request_permission', (ctx) => {
      asked.push(ctx.params)
      const allow = ctx.params.options.find((o) => o.kind === 'allow_once')
      return allow ? { outcome: { outcome: 'selected', optionId: allow.optionId } } : { outcome: { outcome: 'cancelled' } }
    })
    .onNotification('session/update', () => undefined)
    .connect(acp.ndJsonStream(toAgent.writable, toClient.readable))
  await client.agent.request(acp.methods.agent.initialize, { protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: {} })
})

afterAll(async () => {
  for (const session of sessions.all()) await sessions.remove(session.id)
  // The fake agents' processes go with their chats.
  await Bun.sleep(300)
})

const request = <T>(method: string, params: unknown) => client.agent.request(method, params) as Promise<T>

async function chat(agent: ChatAgentId, permissionMode: ChatPermissionMode, folderId = first): Promise<string> {
  const info = await request<SessionInfo>(HARNESS_METHODS.sessionCreate, { folderId, agent, permissionMode })
  return info.id
}

/** Sends a prompt as the window does, and returns what the agent said in that turn. */
async function say(sessionId: string, text: string): Promise<{ stopReason: string; said: string }> {
  const before = (await sessions.transcript(sessionId)).length
  const { stopReason } = await client.agent.request(acp.methods.agent.session.prompt, { sessionId, prompt: [{ type: 'text', text }] })
  const said = (await sessions.transcript(sessionId))
    .slice(before)
    .flatMap((u) => (u.sessionUpdate === 'agent_message_chunk' && u.content.type === 'text' ? [u.content.text] : []))
    .join('')
  return { stopReason, said }
}

const setMode = (sessionId: string, permissionMode: ChatPermissionMode) =>
  request(HARNESS_METHODS.sessionSetOptions, { sessionId, options: { permissionMode } })

const fork = (sessionId: string, fromMessageId?: string) =>
  request<SessionInfo>(HARNESS_METHODS.sessionFork, { sessionId, ...(fromMessageId ? { fromMessageId } : {}) })

for (const transport of ['acp', 'app-server'] as const) {
  test(`Codex ${transport} forks the whole conversation or its selected exchange`, async () => {
    connection = transport
    forkHistory = join(home, `fork-${transport}.json`)
    try {
      const id = await chat('codex', 'acceptEdits')
      for (const prompt of ['first fact', 'second fact', 'third fact']) await say(id, prompt)
      if (transport === 'app-server') {
        await request(HARNESS_METHODS.sessionMove, { sessionId: id, folderId: second })
      } else {
        // Imported rollouts can predate recorded reply IDs. Their text can still identify a cutoff.
        const imported = (await sessions.transcript(id)).map((row) =>
          row.sessionUpdate === 'agent_message_chunk' ? { ...row, messageId: undefined } : row)
        await sessions.replaceTranscript(id, imported)
      }
      const original = await sessions.transcript(id)
      const selected = original.filter((row) => row.sessionUpdate === 'user_message_chunk')[1]!.messageId!

      const partial = await fork(id, selected)
      const whole = await fork(id)
      expect(partial).toMatchObject({
        agent: 'codex',
        cwd: sessions.get(id)?.cwd,
        folderId: transport === 'app-server' ? second : first
      })
      expect(sessions.get(partial.id)?.options.permissionMode).toBe('acceptEdits')
      expect(await sessions.transcript(id)).toEqual(original)
      const copied = await sessions.transcript(partial.id)
      expect(copied.filter((row) => row.sessionUpdate === 'user_message_chunk')).toHaveLength(2)
      expect(copied).not.toContainEqual(expect.objectContaining({ content: { type: 'text', text: 'third fact' } }))

      await sessions.flushed()
      const restored = new SessionRegistry(folderProjects(folders))
      await restored.load()
      const ids = [id, partial.id, whole.id].map((id) => restored.get(id)?.agentSessionIds?.codex)
      expect(ids.every(Boolean)).toBe(true)
      expect(new Set(ids).size).toBe(3)
      expect((await say(partial.id, 'recall')).said).toBe('first fact, second fact')
      expect((await say(whole.id, 'recall')).said).toBe('first fact, second fact, third fact')
      expect((await say(id, 'recall')).said).toBe('first fact, second fact, third fact')
    } finally {
      forkHistory = null
    }
  }, 25_000)
}

test('Direct refuses to publish a fork when the server ignores the cutoff', async () => {
  connection = 'app-server'
  const path = join(home, 'fork-old-direct.json')
  forkHistory = path
  try {
    const id = await chat('codex', 'acceptEdits')
    await say(id, 'ignore cutoff')
    await say(id, 'later turn')
    const original = await sessions.transcript(id)
    const first = original.find((row) => row.sessionUpdate === 'user_message_chunk')!.messageId!
    const count = sessions.all().length
    await expect(fork(id, first)).rejects.toThrow('could not fork at the selected exchange')
    expect(sessions.all()).toHaveLength(count)
    expect(await sessions.transcript(id)).toEqual(original)
    expect(Object.keys(await Bun.file(path).json())).toEqual([sessions.get(id)!.agentSessionIds!.codex!])

    sessions.update(id, { status: 'working', turnStartedAt: Date.now() })
    await expect(fork(id)).rejects.toThrow('Wait for the Codex turn to end')
    expect(sessions.all()).toHaveLength(count)
    sessions.update(id, { status: 'idle', turnStartedAt: null })
  } finally {
    forkHistory = null
  }
}, 15_000)

test('a fork from before an agent switch ends at the selected Codex reply', async () => {
  connection = 'acp'
  forkHistory = join(home, 'fork-switch.json')
  try {
    const id = await chat('codex', 'acceptEdits')
    await say(id, 'Codex fact')
    await request(HARNESS_METHODS.sessionSetAgent, { sessionId: id, agent: 'goose' })
    await say(id, 'Goose fact')
    await request(HARNESS_METHODS.sessionSetAgent, { sessionId: id, agent: 'codex' })
    const [firstPrompt, secondPrompt] = (await sessions.transcript(id)).filter((row) => row.sessionUpdate === 'user_message_chunk')
    if (!firstPrompt?.messageId || !secondPrompt?.messageId) throw new Error('Expected two recorded prompts')
    await expect(fork(id, secondPrompt.messageId)).rejects.toThrow('could not identify that exchange')
    const partial = await fork(id, firstPrompt.messageId)
    expect((await sessions.transcript(partial.id)).filter((row) => row.sessionUpdate === 'user_message_chunk')).toEqual([firstPrompt])
    expect((await say(partial.id, 'recall')).said).toBe('Codex fact')
  } finally {
    forkHistory = null
  }
}, 20_000)

test('an ACP adapter without fork support leaves the source open and creates no thread', async () => {
  connection = 'acp'
  const id = await chat('codex', 'acceptEdits')
  await say(id, 'first fact')
  const count = sessions.all().length
  await expect(fork(id)).rejects.toThrow('does not support thread forks')
  expect(sessions.all()).toHaveLength(count)
  expect((await say(id, 'still here')).said).toBe('echo: still here')
}, 15_000)

test('a new Claude turn launches with the project defaults and validates the permission mode', async () => {
  const project = folders.requireFolder(second).project
  const patch = (threadDefaults: typeof project.threadDefaults | null) =>
    request(HARNESS_METHODS.projectUpdate, { projectId: project.id, patch: { threadDefaults } })
  let launchOptions: Options | undefined
  useQueryForTests(((params: Parameters<typeof query>[0]) => {
    launchOptions = params.options
    async function* messages(): AsyncGenerator<SDKMessage> {
      yield { type: 'system', subtype: 'init', session_id: 'test-claude-session', slash_commands: [], permissionMode: 'default' } as unknown as SDKMessage
      yield { type: 'result', subtype: 'success', result: 'ok', is_error: false, usage: {}, total_cost_usd: 0, modelUsage: {} } as SDKMessage
    }
    return Object.assign(messages(), { getContextUsage: async () => { throw new Error('Not provided by the fixture') } })
  }) as unknown as typeof query)
  try {
    await patch({ claude: { model: 'test-claude', effort: 'high' } })
    await expect(request(HARNESS_METHODS.sessionCreate, { folderId: second, permissionMode: 'auto' })).rejects.toThrow(/does not support Auto/)
    const { id } = await request<SessionInfo>(HARNESS_METHODS.sessionCreate, { folderId: second, permissionMode: 'default' })
    expect((await say(id, 'start with the project defaults')).stopReason).toBe('end_turn')
    expect(launchOptions).toMatchObject({ model: 'test-claude', effort: 'high', permissionMode: 'default' })
    await releaseFinishedTurn(id)
  } finally {
    useQueryForTests(null)
    await patch(null)
  }
}, 15_000)

test('project defaults apply to the first Codex turn through ACP and Direct', async () => {
  const project = folders.requireFolder(first).project
  const defaults = { codex: { model: 'second-model', effort: 'high', fastMode: 'off' }, claude: { model: null, effort: 'medium', fastMode: null } }
  await request(HARNESS_METHODS.projectUpdate, { projectId: project.id, patch: { threadDefaults: defaults } })
  const saved = new ProjectRegistry(join(home, 'state.json'))
  await saved.load()
  expect(saved.requireFolder(first).project.threadDefaults).toEqual(defaults)

  for (const path of ['acp', 'app-server'] as const) {
    connection = path
    const catalog = await request<ProjectThreadCatalog>(HARNESS_METHODS.projectThreadCatalog, {
      projectId: project.id, agent: 'codex', model: 'second-model'
    })
    expect(catalog.efforts.map(({ value }) => value)).toEqual(['medium', 'high'])
    // second-model offers no Fast tier on either connection.
    expect(catalog.fastModes ?? []).toEqual([])
    expect(catalog.defaultFastMode ?? null).toBeNull()
    const { id } = await request<SessionInfo>(HARNESS_METHODS.sessionCreate, { folderId: first, agent: 'codex' })
    const blankFork = await fork(id)
    for (const sessionId of [id, blankFork.id]) {
      if (connection === 'acp') {
        expect(await say(sessionId, 'model settings')).toEqual({ stopReason: 'end_turn', said: 'second-model · high' })
      } else {
        expect(JSON.parse((await say(sessionId, 'params')).said).turn).toMatchObject({ model: 'second-model', effort: 'high' })
      }
    }
    const explicit = await request<SessionInfo>(HARNESS_METHODS.sessionCreate, {
      folderId: first, agent: 'codex', threadOptions: { model: null, effort: null }
    })
    if (connection === 'acp') {
      expect((await say(explicit.id, 'model settings')).said).toBe('test-model · low')
    } else {
      const { turn } = JSON.parse((await say(explicit.id, 'params')).said)
      expect(turn.model).toBeUndefined()
      expect(turn.effort).toBeUndefined()
      expect(turn.serviceTier).toBeUndefined()
    }
  }

  const count = sessions.all().length
  await expect(request(HARNESS_METHODS.sessionCreate, {
    folderId: first, agent: 'codex', threadOptions: { model: 'second-model', effort: 'low' }
  })).rejects.toThrow(/does not offer effort/)
  expect(sessions.all()).toHaveLength(count)
  await request(HARNESS_METHODS.projectUpdate, { projectId: project.id, patch: { threadDefaults: null } })
  expect(folders.requireFolder(first).project.threadDefaults).toBeUndefined()
}, 30_000)

test('Codex Fast mode applies at the start over ACP and Direct, and follows a change', async () => {
  const project = folders.requireFolder(first).project
  for (const path of ['acp', 'app-server'] as const) {
    connection = path
    const catalog = await request<ProjectThreadCatalog>(HARNESS_METHODS.projectThreadCatalog, {
      projectId: project.id, agent: 'codex', model: 'test-model'
    })
    expect(catalog.fastModes?.map(({ value }) => value)).toEqual(['off', 'on'])
    expect(catalog.defaultFastMode).toBe('off')

    const start = (threadOptions: object) =>
      request<SessionInfo>(HARNESS_METHODS.sessionCreate, { folderId: first, agent: 'codex', threadOptions })
    // On is refused for a model without a Fast tier, as a wrong effort is.
    await expect(start({ model: 'second-model', effort: null, fastMode: 'on' })).rejects.toThrow(/does not offer fast mode/)

    const { id } = await start({ model: 'test-model', effort: null, fastMode: 'on' })
    if (connection === 'acp') {
      expect((await say(id, 'fast settings')).said).toBe('fast=on')
    } else {
      expect(JSON.parse((await say(id, 'params')).said).turn.serviceTier).toBe('priority')
    }
    // Off in the open thread rides the next turn.
    await request(HARNESS_METHODS.sessionSetAgentOption, { sessionId: id, optionId: 'fast-mode', value: 'off' })
    if (connection === 'acp') {
      expect((await say(id, 'fast settings')).said).toBe('fast=off')
    } else {
      expect(JSON.parse((await say(id, 'params')).said).turn.serviceTier).toBeNull()
    }
  }
}, 30_000)

test('Codex over ACP starts in the chat’s mode and follows a change to plan', async () => {
  connection = 'acp'
  const id = await chat('codex', 'bypassPermissions')
  expect((await say(id, 'state')).said).toBe('mode=agent-full-access collaboration=default')
  await setMode(id, 'plan')
  expect((await say(id, 'state')).said).toBe('mode=read-only collaboration=plan')
  await setMode(id, 'acceptEdits')
  expect((await say(id, 'state')).said).toBe('mode=workspace-write collaboration=default')
})

test('a turn brings back a helper Zomfy archived, and only the person’s own prompt marks it as written in', async () => {
  connection = 'acp'
  const id = await chat('codex', 'auto')
  sessions.update(id, { archived: true, autoArchived: true })
  const send = (meta?: Record<string, unknown>) =>
    client.agent.request(acp.methods.agent.session.prompt, { sessionId: id, prompt: [{ type: 'text', text: 'state' }], ...(meta ? { _meta: meta } : {}) })
  await send({ [PROMPT_FROM_AGENT_META]: true })
  expect(sessions.get(id)).toMatchObject({ archived: false, autoArchived: false, personWrote: false })
  await send()
  expect(sessions.get(id)?.personWrote).toBe(true)

  // Archived by the person, it stays archived; brought back by the person, it is theirs to keep.
  await request(HARNESS_METHODS.sessionSetArchived, { sessionId: id, archived: true })
  await send()
  expect(sessions.get(id)?.archived).toBe(true)
  const shown = await request<SessionInfo>(HARNESS_METHODS.sessionSetArchived, { sessionId: id, archived: false })
  expect(sessions.get(id)?.keptOpen).toBe(true)
  // The daemon's own notes do not go to clients.
  expect(shown).not.toHaveProperty('keptOpen')
  expect(shown).not.toHaveProperty('personWrote')
})

test('pinning a helper Zomfy archived brings it back', async () => {
  const id = await chat('codex', 'auto')
  sessions.update(id, { archived: true, autoArchived: true })
  expect(await request<SessionInfo>(HARNESS_METHODS.sessionSetPinned, { sessionId: id, pinned: true })).toMatchObject({ archived: false, pinnedAt: expect.any(Number) })
  expect((await request<SessionInfo>(HARNESS_METHODS.sessionSetPinned, { sessionId: id, pinned: false })).pinnedAt).toBeNull()
})

test('a scheduled Codex Master run starts read-only', async () => {
  connection = 'acp'
  // As master-runs.ts opens a scheduled run's chat: origin master, held to plan.
  const record = sessions.create({
    folderId: first,
    cwd: folders.folderPath(first)!,
    origin: 'master',
    agent: 'codex',
    options: { model: null, effort: null, permissionMode: 'plan' }
  })
  expect((await say(record.id, 'state')).said).toBe('mode=read-only collaboration=plan')
})

test('a Master chat held read-only does not run on an agent with no such mode', async () => {
  const record = sessions.create({
    folderId: first,
    cwd: folders.folderPath(first)!,
    origin: 'master',
    agent: 'goose',
    options: { model: null, effort: null, permissionMode: 'plan' }
  })
  await expect(say(record.id, 'hello')).rejects.toThrow()
  const notices = (await sessions.transcript(record.id)).flatMap((u) => (u.sessionUpdate === 'notice' ? [u.title] : []))
  expect(notices.at(-1)).toContain('has no mode Zomfy can hold to plan')
  expect(sessions.get(record.id)?.status).toBe('error')
})

test('Zomfy’s instructions go ahead of an ACP conversation’s first prompt, once', async () => {
  connection = 'acp'
  const id = await chat('codex', 'auto')
  const opening = (await say(id, 'hello')).said
  expect(opening).toContain('<zomfy-instructions>')
  expect(opening).toContain(NEXT_STEPS_HINT)
  expect(opening.endsWith('hello')).toBe(true)
  expect((await say(id, 'again')).said).toBe('echo: again')
  // The transcript keeps only what was typed.
  const typed = (await sessions.transcript(id)).flatMap((u) => (u.sessionUpdate === 'user_message_chunk' && u.content.type === 'text' ? [u.content.text] : []))
  expect(typed).toEqual(['hello', 'again'])
})

test('a thread takes its first prompt’s name, then the agent’s title, and keeps a name the person gives', async () => {
  connection = 'acp'
  const id = await chat('codex', 'auto')
  await say(id, 'fix the login form')
  expect(sessions.get(id)?.title).toBe('fix the login form')
  await say(id, 'title:Login form fix')
  expect(sessions.get(id)?.title).toBe('Login form fix')
  await request(HARNESS_METHODS.sessionRename, { sessionId: id, title: 'Mine' })
  await say(id, 'title:Another title')
  expect(sessions.get(id)?.title).toBe('Mine')
})

test('a thread named only by its agent’s settings still takes its first prompt’s name', async () => {
  connection = 'acp'
  const id = await chat('goose', 'default')
  // Something reached the transcript before the first prompt (an agent change, a handoff).
  await sessions.record(id, { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'handed over' } })
  await say(id, 'rename the button')
  expect(sessions.get(id)?.title).toBe('rename the button')
})

test('Codex over ACP runs the harness’s read-only tools without a card; other MCP tools ask', async () => {
  connection = 'acp'
  const id = await chat('codex', 'default')
  asked.length = 0
  expect((await say(id, 'mcp:harness.list_sessions')).said).toBe('mcp: approved')
  expect(asked).toEqual([])
  expect((await say(id, 'mcp:github.create_issue')).said).toBe('mcp: approved')
  expect(asked.map((a) => a.toolCall.toolCallId).length).toBe(1)
})

test('bypassPermissions answers every approval of a Codex chat itself', async () => {
  connection = 'acp'
  const id = await chat('codex', 'bypassPermissions')
  asked.length = 0
  expect((await say(id, 'mcp:github.create_issue')).said).toBe('mcp: approved')
  expect(asked).toEqual([])
})

test('Codex Direct opens its thread and starts each turn with the chat’s mode and instructions', async () => {
  connection = 'app-server'
  const id = await chat('codex', 'acceptEdits')
  const { opened, turn } = JSON.parse((await say(id, 'params')).said)
  expect(opened).toMatchObject({ approvalPolicy: 'on-request', approvalsReviewer: 'user', sandbox: 'workspace-write' })
  expect(opened.developerInstructions).toContain(NEXT_STEPS_HINT)
  expect(turn).toMatchObject({ approvalPolicy: 'on-request', approvalsReviewer: 'user', sandboxPolicy: { type: 'workspaceWrite' } })
  expect(turn.collaborationMode.mode).toBe('default')
  await setMode(id, 'plan')
  const planned = JSON.parse((await say(id, 'params')).said).turn
  expect(planned).toMatchObject({ sandboxPolicy: { type: 'readOnly', networkAccess: false }, collaborationMode: { mode: 'plan' } })
  await setMode(id, 'auto')
  expect(JSON.parse((await say(id, 'params')).said).turn).toMatchObject({ approvalsReviewer: 'auto_review', sandboxPolicy: { type: 'workspaceWrite' } })
  await setMode(id, 'bypassPermissions')
  expect(JSON.parse((await say(id, 'params')).said).turn).toMatchObject({ approvalPolicy: 'never', sandboxPolicy: { type: 'dangerFullAccess' } })
})

test('Codex Direct accepts its harness tool approvals itself and shows the others as approval cards', async () => {
  connection = 'app-server'
  const id = await chat('codex', 'default')
  asked.length = 0
  expect((await say(id, 'mcp:harness.list_sessions')).said).toBe('elicitation accept')
  expect(asked).toEqual([])
  expect((await say(id, 'mcp:github.create_issue')).said).toBe('elicitation accept')
  expect(asked.map((a) => a.toolCall.title)).toEqual(['mcp.github.create_issue'])
})

test('Codex Direct names the thread with the title Codex gives it', async () => {
  connection = 'app-server'
  const id = await chat('codex', 'auto')
  await say(id, 'title:Direct title')
  expect(sessions.get(id)?.title).toBe('Direct title')
})

test('Codex Direct asks for the name Codex kept after the first turn, without a summary while the switch is off', async () => {
  connection = 'app-server'
  const id = await chat('codex', 'auto')
  await say(id, 'name:Quiet title')
  for (let i = 0; i < 50 && sessions.get(id)?.title !== 'Quiet title'; i++) await Bun.sleep(20)
  expect(sessions.get(id)?.title).toBe('Quiet title')
})

test('a thread the person renamed during its first turn keeps that name', async () => {
  connection = 'app-server'
  const id = await chat('codex', 'auto')
  await say(id, 'params')
  await request(HARNESS_METHODS.sessionRename, { sessionId: id, title: 'params' })
  await say(id, 'title:Codex title')
  expect(sessions.get(id)?.title).toBe('params')
})

test('a Codex chat moves to another folder and goes on with the same conversation there', async () => {
  connection = 'acp'
  const id = await chat('codex', 'auto')
  const before = (await say(id, 'cwd')).said
  const conversation = /session=(\S+)/.exec(before)?.[1]
  expect(before).toContain(`cwd=${folders.folderPath(first)}`)
  await request(HARNESS_METHODS.sessionMove, { sessionId: id, folderId: second })
  expect(sessions.get(id)?.folderId).toBe(second)
  expect((await say(id, 'cwd')).said).toBe(`session=${conversation} cwd=${folders.folderPath(second)}`)
})
