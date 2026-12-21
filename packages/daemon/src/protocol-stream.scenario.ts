import { afterAll, afterEach, beforeAll, beforeEach, expect, mock, test } from 'bun:test'
import { realpathSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import * as acp from '@agentclientprotocol/sdk'
import { HARNESS_METHODS, MANAGER_ROUTING_CAPABILITY, WORKFLOW_METHODS, type ChatAgentId, type SessionInfo, type Workflow, type WorkflowRun } from '@zomfy/protocol'
import * as launchSpecs from './chat-agent-launch-specs.ts'
import { git } from './git-cli.ts'

// Characterization (golden-master) suite for the daemon's protocol stream (docs/refactor/baseline.md).
// A whole harness agent, with the scripted ACP agent (acp-fake-agent.fixture.ts) standing in for
// every chat agent, is driven through scripted scenarios as the desktop drives it; every JSON-RPC
// message on the link, both ways, is recorded, normalised and snapshotted. It pins what a client
// sees today, right or wrong, so the refactor of the daemon's root, handlers and agent ports
// cannot change it unnoticed. protocol-stream.test.ts runs it in a process of its own with a
// temporary ZOMFY_HOME. Update the snapshot only for an intended behaviour change:
// BASELINE_UPDATE=1 bun test ./src/protocol-stream.test.ts

const home = process.env.ZOMFY_HOME
if (!home || !process.env.ZOMFY_SCENARIO) throw new Error('Run through protocol-stream.test.ts, which gives it its own ZOMFY_HOME')

const AGENT: ChatAgentId = 'goose'
mock.module('./chat-agent-launch-specs.ts', () => ({
  ...launchSpecs,
  resolveChatAgent: async () => ({
    status: 'ready',
    argv: [process.execPath, join(import.meta.dir, 'acp-fake-agent.fixture.ts')],
    env: {},
    display: 'fake'
  }),
  // What is installed on this machine is not part of the stream.
  listChatAgents: async () => [],
  checkUpdates: async () => false
}))

const { createHarnessAgent } = await import('./harness-agent.ts')
const { ProjectRegistry, FLOATING_FOLDER_ID } = await import('./project-registry')
const { SessionRegistry } = await import('./session-registry.ts')
const { folderProjects } = await import('./thread-project.ts')
const { TerminalManager } = await import('./terminal-manager.ts')

const folders = new ProjectRegistry(join(home, 'state.json'))
const sessions = new SessionRegistry(folderProjects(folders))
const terminals = new TerminalManager()
let client: acp.ClientConnection
let projectId = ''
let primary = ''
let worktree = ''

// ── Recording ────────────────────────────────────────────────────────────

type Wire = { dir: 'client→daemon' | 'daemon→client'; message: Record<string, unknown> }
const wire: Wire[] = []
let lastMessageAt = 0

/** Passes the bytes through and records each newline-delimited JSON-RPC message. */
function tap(dir: Wire['dir']): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder()
  let buffer = ''
  return new TransformStream({
    transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true })
      let newline = buffer.indexOf('\n')
      while (newline !== -1) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (line) {
          const message = JSON.parse(line)
          wire.push({ dir, message })
          lastMessageAt = performance.now()
          const seq = message.method === 'session/update' ? message.params?._meta?.['harness/seq'] : undefined
          if (typeof seq === 'number') sentThrough.set(message.params.sessionId, seq)
        }
        newline = buffer.indexOf('\n')
      }
      controller.enqueue(chunk)
    }
  })
}

/** The last transcript seq each thread's updates reached the client with (SESSION_REPLAY_META.seq). */
const sentThrough = new Map<string, number>()

/**
 * Waits until the link has been quiet for `quietMs` and every update the daemon has recorded has
 * reached the client: broadcasts after a reply belong to the step, and an update the daemon is
 * still writing to disk when it replies (a busy disk) must not slip into the next step.
 */
async function settle(quietMs = 250): Promise<void> {
  for (;;) {
    while (performance.now() - lastMessageAt < quietMs) await Bun.sleep(25)
    let behind = false
    for (const session of sessions.all()) {
      const recorded = await sessions.snapshot(session.id, (_updates, through) => through)
      if (recorded > (sentThrough.get(session.id) ?? 0)) behind = true
    }
    if (!behind) return
    await Bun.sleep(25)
  }
}

// ── Normalising ──────────────────────────────────────────────────────────

const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi
const ISO = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\b/g
/** Keys whose values are made up per run (ids the daemon mints, not UUID-shaped). */
const ID_KEYS = new Set(['id', 'sessionId', 'runId', 'workspaceId', 'folderId', 'projectId', 'askId', 'requestId', 'toolCallId', 'messageId', 'stepId', 'parentId', 'originSessionId', 'agentSessionId', 'conversationId'])
/** Measured, not decided: how long things took and what they cost. */
const VARYING_KEYS = new Set(['durationMs', 'duration_ms', 'durationApiMs', 'pid', 'elapsedMs'])

function normaliser() {
  const ids = new Map<string, string>()
  const idOf = (raw: string) => {
    let name = ids.get(raw)
    if (!name) {
      name = `<id:${ids.size + 1}>`
      ids.set(raw, name)
    }
    return name
  }
  // The temporary home as given (on Windows often an 8.3 short path) and as the file system spells it.
  const homes = [...new Set([home!, realpathSync.native(home!)])].flatMap((h) => [h, h.replaceAll('\\', '/'), h.replaceAll('\\', '\\\\')])
  const text = (value: string): string => {
    let out = value
    for (const h of homes) out = out.split(h).join('<home>')
    out = out.replace(/<home>[^\s"'`)]*/g, (path) => path.replaceAll('\\', '/'))
    out = out.replace(UUID, (raw) => idOf(raw.toLowerCase()))
    for (const [raw, name] of ids) out = out.split(raw).join(name)
    return out.replace(ISO, '<time>')
  }
  const walk = (value: unknown, key = ''): unknown => {
    if (typeof value === 'string') {
      // Minted ids carry digits; a name chosen here ('baseline', 'local') stays as it is.
      if ((ID_KEYS.has(key) || key.endsWith('Id')) && value.length >= 6 && /\d/.test(value) && !value.startsWith('<')) return idOf(value)
      return text(value)
    }
    if (typeof value === 'number') {
      if (VARYING_KEYS.has(key)) return '<varies>'
      // Epoch milliseconds (2001..2286) are times, not facts.
      if (value > 1e12 && value < 1e13) return '<time>'
      return value
    }
    if (Array.isArray(value)) return value.map((v) => walk(v))
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(value)) out[k] = walk(v, k)
      return out
    }
    return value
  }
  return walk
}

/** What an agent's own process streams (forwarded by the daemon as it arrives). */
const AGENT_UPDATES = new Set(['agent_message_chunk', 'agent_thought_chunk', 'tool_call', 'tool_call_update', 'plan', 'available_commands_update', 'current_mode_update', 'config_option_update', 'usage_update'])

/** The daemon's `_harness/…/changed` broadcasts: snapshots of its state, sent as the state changes. */
const isBroadcast = (message: Record<string, unknown>) =>
  message.id === undefined && typeof message.method === 'string' && message.method.startsWith('_harness/') && message.method.endsWith('/changed')

/**
 * The recorded link, readable: requests and replies paired by method, JSON-RPC ids dropped.
 *
 * `stream` is every message but the state broadcasts, in the order sent: requests, replies, the
 * agent's `session/update`s, approvals. `broadcasts` holds each broadcast's snapshots, in order, by
 * method. The two are split because the agent (its own process) and the daemon's broadcasts race:
 * where a chunk falls among the broadcasts is timing, not behaviour; the order inside each is pinned.
 * `order` then pins the order across the two for everything but the agent's own stream, one line
 * per message. Ids are numbered by first appearance in `stream`, then in `broadcasts`, so a race
 * cannot renumber them.
 */
function transcript(skipMethods: string[] = []): { order: string[]; stream: unknown[]; broadcasts: Record<string, unknown[]> } {
  const walk = normaliser()
  const methodOf = new Map<string, string>()
  // Requests the scenario makes only to wait (polls), with their replies, before any id is numbered.
  const requester = (dir: Wire['dir'], message: Record<string, unknown>) =>
    `${typeof message.method === 'string' ? dir : dir === 'client→daemon' ? 'daemon→client' : 'client→daemon'} ${String(message.id)}`
  const skipped = new Set(wire.flatMap(({ dir, message }) => (skipMethods.includes(String(message.method)) ? [requester(dir, message)] : [])))
  const kept = wire.filter(({ dir, message }) => !(message.id !== undefined && skipped.has(requester(dir, message))))
  const stream = kept.flatMap(({ dir, message }): Record<string, unknown>[] => {
    if (isBroadcast(message)) return []
    const arrow = dir === 'client→daemon' ? '→' : '⇐'
    const key = `${dir === 'client→daemon' ? 'c' : 'd'}:${String(message.id)}`
    if (typeof message.method === 'string') {
      if (message.id !== undefined) methodOf.set(key, message.method)
      return [{ [`${arrow} ${message.id !== undefined ? 'request' : 'notification'}`]: message.method, params: walk(message.params ?? null) }]
    }
    // A reply answers a request that went the other way.
    const asked = methodOf.get(`${dir === 'client→daemon' ? 'd' : 'c'}:${String(message.id)}`) ?? '?'
    return [
      'error' in message ? { [`${arrow} error`]: asked, error: walk(message.error) } : { [`${arrow} reply`]: asked, result: walk(message.result ?? null) }
    ]
  })
  const broadcasts: Record<string, unknown[]> = {}
  const methods = [...new Set(kept.flatMap(({ message }) => (isBroadcast(message) ? [String(message.method)] : [])))].sort()
  for (const method of methods) {
    broadcasts[method] = kept.flatMap(({ message }) => (isBroadcast(message) && message.method === method ? [walk(message.params ?? null)] : []))
  }
  // What the daemon itself sends, one line each and in order across both: its replies and requests,
  // its own transcript rows (notices, the prompt's echo) and its broadcasts. What the agent's process
  // streams is left out of this line, as it races the rest.
  const order = kept.flatMap(({ dir, message }): string[] => {
    if (dir !== 'daemon→client') return [`→ ${String(message.method ?? 'reply')}`]
    if (typeof message.method !== 'string') return ['⇐ reply']
    const params = (message.params ?? {}) as Record<string, unknown>
    if (message.method === 'session/update') {
      const update = (params.update ?? {}) as Record<string, unknown>
      if (AGENT_UPDATES.has(String(update.sessionUpdate))) return []
      return [`⇐ session/update ${String(update.sessionUpdate)}${typeof update.title === 'string' ? ` "${update.title}"` : ''}`]
    }
    if (message.method === '_harness/sessions/changed' && Array.isArray(message.params)) {
      return [`⇐ sessions/changed ${message.params.map((s: SessionInfo) => `[${s.title}: ${s.status}${s.turnStartedAt ? ', turn' : ''}]`).join(' ')}`]
    }
    if (message.method === '_harness/workflowRuns/changed') {
      const run = message.params as WorkflowRun
      return [`⇐ workflowRuns/changed ${run.status} ${run.steps.map((s) => `${s.label}:${s.outcome ?? (s.endedAt ? 'ended' : 'open')}`).join(',')}`]
    }
    return [`⇐ ${message.method}`]
  }).map((line) => String(walk(line)))
  return { order, stream, broadcasts }
}

// ── The daemon and its client ────────────────────────────────────────────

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

/** How the person answers approvals: the first "allow" option. */
const answers: string[] = []

beforeAll(async () => {
  await folders.load()
  await sessions.load()
  // The floating workspace is the (temporary) user home; it must exist to be used.
  await mkdir(homedir(), { recursive: true })
  const app = createHarnessAgent(folders, sessions, terminals)
  // The daemon seeds the master bot, and its home folder as a place of no project, in the background
  // at start (docs/specs/master/overview.md); wait for it so the folder list is the same every run.
  const homeSeeded = async () => (await folders.snapshot()).folders.some((w) => w.projectId === null && w.id !== FLOATING_FOLDER_ID)
  for (let i = 0; i < 500 && !(await homeSeeded()); i++) await Bun.sleep(10)
  if (!(await homeSeeded())) throw new Error('The master bot’s home never appeared')
  const project = await folders.addProject(await repo('project'))
  projectId = project.id
  const found = (await folders.snapshot()).folders.find((w) => w.projectId === project.id && w.isPrimary)
  if (!found) throw new Error('No primary workspace')
  primary = found.id
  worktree = (await folders.createFolder({ projectId, name: 'side', branchName: 'side', runSetup: false })).id

  const toAgent = new TransformStream<Uint8Array, Uint8Array>()
  const toClient = new TransformStream<Uint8Array, Uint8Array>()
  app.connect(acp.ndJsonStream(toClient.writable, toAgent.readable))
  const fromDaemon = toClient.readable.pipeThrough(tap('daemon→client'))
  const toDaemon = tap('client→daemon')
  void toDaemon.readable.pipeTo(toAgent.writable)
  client = acp
    .client({ name: 'baseline' })
    .onRequest('session/request_permission', (ctx) => {
      const allow = ctx.params.options.find((o) => o.kind === 'allow_once')
      answers.push(allow?.optionId ?? 'cancelled')
      return allow ? { outcome: { outcome: 'selected', optionId: allow.optionId } } : { outcome: { outcome: 'cancelled' } }
    })
    .onNotification('session/update', () => undefined)
    .connect(acp.ndJsonStream(toDaemon.writable, fromDaemon))
  // As the desktop does (daemon-connection.ts): it carries manager calls for its host.
  await client.agent.request(acp.methods.agent.initialize, {
    protocolVersion: acp.PROTOCOL_VERSION,
    clientCapabilities: { _meta: { [MANAGER_ROUTING_CAPABILITY]: true } }
  })
  await settle()
})

beforeEach(() => {
  wire.length = 0
  answers.length = 0
})

// Each scenario starts with no threads, so a broadcast list holds only its own.
afterEach(async () => {
  for (const session of sessions.all()) await sessions.remove(session.id)
  await settle()
})

afterAll(async () => {
  // The fake agents' processes go with their chats.
  await Bun.sleep(300)
})

const request = <T>(method: string, params: unknown) => client.agent.request(method, params) as Promise<T>
const prompt = (sessionId: string, text: string) => client.agent.request(acp.methods.agent.session.prompt, { sessionId, prompt: [{ type: 'text', text }] })
const create = (folderId = primary) => request<SessionInfo>(HARNESS_METHODS.sessionCreate, { folderId, agent: AGENT, permissionMode: 'default' })

/** Waits until the thread's agent process has started: how long that takes is not behaviour. */
async function agentReady(id: string): Promise<void> {
  for (let i = 0; i < 1000 && sessions.get(id)?.agentState?.phase !== 'ready'; i++) await Bun.sleep(10)
  if (sessions.get(id)?.agentState?.phase !== 'ready') throw new Error(`The agent of ${id} never got ready`)
  await settle()
}

/** A thread made outside the recorded part of a scenario. */
async function freshThread(): Promise<string> {
  const { id } = await create()
  await agentReady(id)
  wire.length = 0
  return id
}

// ── Scenarios ────────────────────────────────────────────────────────────

test('connect: the lists a window asks for when it connects', async () => {
  // shellsList is left out: it reports this machine's shells.
  await request(HARNESS_METHODS.stateGet, {})
  await request(HARNESS_METHODS.sessionsList, {})
  await request(HARNESS_METHODS.terminalsList, {})
  await settle()
  expect(transcript()).toMatchSnapshot()
})

test('create a thread', async () => {
  const { id } = await create()
  await agentReady(id)
  expect(transcript()).toMatchSnapshot()
})

test('prompt and stream: the agent echoes; the turn starts and ends', async () => {
  const id = await freshThread()
  await prompt(id, 'hello')
  await settle()
  await prompt(id, 'again')
  await settle()
  expect(transcript()).toMatchSnapshot()
})

test('permission request answered by the window', async () => {
  const id = await freshThread()
  await prompt(id, 'ask')
  await settle()
  expect(answers).toEqual(['ok'])
  expect(transcript()).toMatchSnapshot()
})

test('cancel a running turn', async () => {
  const id = await freshThread()
  const running = prompt(id, 'wait')
  // The turn is running once the daemon has reported it working.
  for (let i = 0; i < 200 && sessions.get(id)?.status !== 'working'; i++) await Bun.sleep(10)
  await settle()
  await client.agent.notify(acp.methods.agent.session.cancel, { sessionId: id })
  await running
  await settle()
  expect(transcript()).toMatchSnapshot()
})

test('title: from the first prompt, the agent’s title, then the person’s name', async () => {
  const id = await freshThread()
  await prompt(id, 'fix the login form')
  await settle()
  await prompt(id, 'title:Login form fix')
  await settle()
  await request(HARNESS_METHODS.sessionRename, { sessionId: id, title: 'Mine' })
  await settle()
  expect(transcript()).toMatchSnapshot()
})

test('move a thread to another worktree of its project and go on there', async () => {
  const id = await freshThread()
  await prompt(id, 'before the move')
  await settle()
  await request(HARNESS_METHODS.sessionMove, { sessionId: id, folderId: worktree })
  await settle()
  await prompt(id, 'after the move')
  await settle()
  expect(sessions.get(id)?.folderId).toBe(worktree)
  expect(transcript()).toMatchSnapshot()
})

test('a workflow run with two agent steps', async () => {
  const workflow: Workflow = {
    id: 'baseline',
    projectId,
    name: 'Baseline',
    nodes: [
      { id: 'start', kind: 'start', label: 'Start', x: 0, y: 0, config: {} },
      { id: 'plan', kind: 'agent', label: 'Plan', x: 100, y: 0, config: { role: 'Planner', prompt: 'Plan it.', agent: AGENT, folder: 'main' } },
      { id: 'build', kind: 'agent', label: 'Build', x: 200, y: 0, config: { role: 'Developer', prompt: 'Build it.', agent: AGENT, folder: 'main' } },
      { id: 'done', kind: 'end', label: 'Done', x: 300, y: 0, config: { result: 'done' } }
    ],
    edges: [
      { id: 'e1', from: 'start', to: 'plan', outcome: 'next' },
      { id: 'e2', from: 'plan', to: 'build', outcome: 'next' },
      { id: 'e3', from: 'build', to: 'done', outcome: 'next' }
    ],
    updatedAt: 0
  }
  await request(WORKFLOW_METHODS.workflowSave, { workflow })
  await settle()
  const run = await request<WorkflowRun>(WORKFLOW_METHODS.workflowRunStart, { projectId, workflowId: workflow.id, task: 'Write the baseline' })
  for (let i = 0; i < 1000; i++) {
    const runs = await request<WorkflowRun[]>(WORKFLOW_METHODS.workflowRunsList, { projectId })
    if (runs.find((r) => r.id === run.id)?.status !== 'running') break
    await Bun.sleep(20)
  }
  await settle()
  // The polls are the scenario's, not the daemon's: only the stream it pushed is pinned.
  expect(transcript([WORKFLOW_METHODS.workflowRunsList])).toMatchSnapshot()
})
