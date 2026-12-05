import { afterAll, beforeAll, expect, mock, test } from 'bun:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import * as acp from '@agentclientprotocol/sdk'
import { HARNESS_METHODS, type SessionInfo } from '@zomfy/protocol'
import * as launchSpecs from './chat-agent-launch-specs.ts'
import { git } from './git-cli.ts'

// A turn's reply comes after the turn's last update (docs/specs/turn-reply-after-its-updates.md):
// a whole harness agent with the scripted ACP agent, whose transcript writes of the agent's chunks
// are held back as a slow disk would hold them. turn-reply-order.test.ts runs it in a process of its
// own with a temporary ZOMFY_HOME.

const home = process.env.ZOMFY_HOME
if (!home || !process.env.ZOMFY_SCENARIO) throw new Error('Run through turn-reply-order.test.ts, which gives it its own ZOMFY_HOME')

mock.module('./chat-agent-launch-specs.ts', () => ({
  ...launchSpecs,
  resolveChatAgent: async () => ({ status: 'ready', argv: [process.execPath, join(import.meta.dir, 'acp-fake-agent.fixture.ts')], env: {}, display: 'fake' }),
  listChatAgents: async () => [],
  checkUpdates: async () => false
}))

const { createHarnessAgent } = await import('./harness-agent.ts')
const { WorkspaceManager } = await import('./workspace-manager.ts')
const { SessionRegistry } = await import('./session-registry.ts')
const { folderProjects } = await import('./thread-project.ts')
const { TerminalManager } = await import('./terminal-manager.ts')

/** How long a write of the agent's own chunk takes: far longer than the agent takes to end its turn. */
const SLOW_WRITE_MS = 500

/** A disk on which writing the agent's chunks is slow; everything else is written as usual. */
class SlowChunkWrites extends SessionRegistry {
  slow = false
  override async record(id: string, update: acp.SessionUpdate): Promise<number> {
    if (this.slow && update.sessionUpdate === 'agent_message_chunk') await Bun.sleep(SLOW_WRITE_MS)
    return super.record(id, update)
  }
}

const workspaces = new WorkspaceManager(join(home, 'state.json'))
const sessions = new SlowChunkWrites(folderProjects(workspaces))
const terminals = new TerminalManager()
/** What the daemon sent the client, in the order it arrived. */
const received: Record<string, unknown>[] = []
let client: acp.ClientConnection
let primary = ''

function tap(): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder()
  let buffer = ''
  return new TransformStream({
    transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true })
      for (let newline = buffer.indexOf('\n'); newline !== -1; newline = buffer.indexOf('\n')) {
        const line = buffer.slice(0, newline).trim()
        buffer = buffer.slice(newline + 1)
        if (line) received.push(JSON.parse(line))
      }
      controller.enqueue(chunk)
    }
  })
}

beforeAll(async () => {
  await workspaces.load()
  await sessions.load()
  await mkdir(homedir(), { recursive: true })
  const app = createHarnessAgent(workspaces, sessions, terminals)
  const path = join(home, 'project')
  await mkdir(path, { recursive: true })
  await git(path, ['init', '-b', 'main'])
  for (const [k, v] of [['user.name', 't'], ['user.email', 't@example.com'], ['commit.gpgsign', 'false']] as const) await git(path, ['config', k, v])
  await writeFile(join(path, 'a.txt'), 'one\n')
  await git(path, ['add', 'a.txt'])
  await git(path, ['commit', '-m', 'one'])
  const project = await workspaces.addProject(path)
  const found = (await workspaces.snapshot()).workspaces.find((w) => w.projectId === project.id && w.isPrimary)
  if (!found) throw new Error('No primary workspace')
  primary = found.id

  const toAgent = new TransformStream<Uint8Array, Uint8Array>()
  const toClient = new TransformStream<Uint8Array, Uint8Array>()
  app.connect(acp.ndJsonStream(toClient.writable, toAgent.readable))
  client = acp
    .client({ name: 'turn-order' })
    .onNotification('session/update', () => undefined)
    .connect(acp.ndJsonStream(toAgent.writable, toClient.readable.pipeThrough(tap())))
  await client.agent.request(acp.methods.agent.initialize, { protocolVersion: acp.PROTOCOL_VERSION, clientCapabilities: {} })
})

afterAll(async () => {
  for (const session of sessions.all()) await sessions.remove(session.id)
  // The fake agent's process goes with its chat.
  await Bun.sleep(300)
})

test('the prompt reply reaches the client after the turn’s last chunk, however slow the disk', async () => {
  const { id } = (await client.agent.request(HARNESS_METHODS.sessionCreate, { workspaceId: primary, agent: 'goose', permissionMode: 'default' })) as SessionInfo
  // How long the agent's process takes to start is not what this checks.
  while (sessions.get(id)?.agentState?.phase !== 'ready') await Bun.sleep(10)
  sessions.slow = true
  received.length = 0

  const reply = await client.agent.request(acp.methods.agent.session.prompt, { sessionId: id, prompt: [{ type: 'text', text: 'hello' }] })
  expect(reply.stopReason).toBe('end_turn')

  const isChunk = (m: Record<string, unknown>) =>
    m.method === 'session/update' && ((m.params as { update?: { sessionUpdate?: string } }).update?.sessionUpdate === 'agent_message_chunk')
  const isReply = (m: Record<string, unknown>) => m.method === undefined && (m.result as { stopReason?: string } | undefined)?.stopReason === 'end_turn'
  // The echo arrives either way; what matters is whether it came before the reply.
  for (let i = 0; i < 200 && !received.some(isChunk); i++) await Bun.sleep(25)
  const order = received.flatMap((m) => (isChunk(m) ? ['chunk'] : isReply(m) ? ['reply'] : []))
  expect(order).toEqual(['chunk', 'reply'])
})
