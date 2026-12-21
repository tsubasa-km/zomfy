import { describe, expect, test } from 'bun:test'
import { encodePairingOffer, type DeviceScope, type HarnessState, type Master, type SessionInfo } from '@zomfy/protocol'
import { AskStore } from './asks'
import { HostConnection } from './host-connection'
import { pairFromOffer } from './host-registry'
import { canTalk, masterAvatar, masterColour, NOTHING_TO_SEND, recentMasterChats, startMasterChat } from './master'
import { readOffer } from './pairing'
import { FakeGateway, FakeTimers, flush, testRandomBytes } from './testing'

const master = (patch: Partial<Master> = {}): Master => ({
  id: 'm1',
  name: 'Master',
  avatar: null,
  agent: 'claude',
  model: null,
  permissionMode: 'default',
  homeFolderId: 'home',
  owner: {},
  askers: {},
  paused: false,
  createdAt: 0,
  ...patch
})

const chat = (id: string, patch: Partial<SessionInfo> = {}): SessionInfo => ({
  id,
  projectId: null,
  agent: 'claude',
  options: { model: null, permissionMode: 'default', effort: null },
  folderId: 'w1',
  cwd: '/repo',
  title: id,
  status: 'idle',
  createdAt: 0,
  turnStartedAt: null,
  ...patch
})

describe('master', () => {
  test('an avatar is a picture for image URLs, else its first two characters, else the name initial', () => {
    expect(masterAvatar(master({ avatar: 'https://x/y.png' }))).toEqual({ kind: 'image', uri: 'https://x/y.png' })
    expect(masterAvatar(master({ avatar: 'data:image/png;base64,AAA' }))).toEqual({ kind: 'image', uri: 'data:image/png;base64,AAA' })
    expect(masterAvatar(master({ avatar: '🦊🐻🐼' }))).toEqual({ kind: 'text', text: '🦊🐻' })
    expect(masterAvatar(master({ name: 'secretary' }))).toEqual({ kind: 'text', text: 'S' })
    expect(masterAvatar(master({ name: '  ' }))).toEqual({ kind: 'text', text: 'M' })
    expect(masterColour('m1')).toBe(masterColour('m1'))
  })

  test('its conversations: Master chats only, newest first, archived left out, at most the limit', () => {
    const sessions = [
      chat('old', { origin: 'master', createdAt: 1 }),
      chat('new', { origin: 'master', createdAt: 2, lastActivityAt: 50 }),
      chat('mid', { origin: 'master', createdAt: 10 }),
      chat('archived', { origin: 'master', createdAt: 99, archived: true }),
      chat('plain', { createdAt: 100 }),
      chat('step', { origin: 'workflow', createdAt: 100 })
    ]
    expect(recentMasterChats(sessions, 2).map((s) => s.id)).toEqual(['new', 'mid'])
    expect(recentMasterChats(sessions).map((s) => s.id)).toEqual(['new', 'mid', 'old'])
  })

  test('talking needs chats:operate and a Master that is not paused', () => {
    expect(canTalk(master(), ['chats:read', 'chats:operate'])).toBe(true)
    expect(canTalk(master(), ['chats:read', 'master:read'])).toBe(false)
    expect(canTalk(master({ paused: true }), ['chats:operate'])).toBe(false)
  })

  test('starting a chat sends the trimmed first message and returns the new chat', async () => {
    const calls: { method: string; params: unknown }[] = []
    const connection = {
      request: async <T>(method: string, params?: unknown): Promise<T> => {
        calls.push({ method, params })
        return { sessionId: 'new-chat' } as T
      }
    }
    expect(await startMasterChat(connection, '  hello  ')).toBe('new-chat')
    expect(calls).toEqual([{ method: '_harness/master/chatCreate', params: { text: 'hello' } }])
    await expect(startMasterChat(connection, '   ')).rejects.toThrow(NOTHING_TO_SEND)
    expect(calls).toHaveLength(1)
  })
})

const LAN = 'http://192.168.1.20:7802'
const harness: HarnessState = { host: { id: 'local', label: 'Desk', platform: 'win32' }, projects: [], folders: [], floatingFolderId: 'float', projectGroups: [] }

async function connected(scopes: DeviceScope[], answer: Master | null | 'missing' = master()) {
  const g = new FakeGateway('host-1', 'Desk')
  g.live.add(LAN)
  g.grants.add('grant-1')
  g.scopes = scopes
  g.handlers.set('initialize', () => ({ protocolVersion: 1, agentCapabilities: {} }))
  g.handlers.set('_harness/state/get', () => harness)
  g.handlers.set('_harness/sessions/list', () => [])
  if (answer !== 'missing') g.handlers.set('_harness/master/get', () => ({ master: answer }))
  const link = encodePairingOffer({
    v: 1,
    hostId: 'host-1',
    hostName: 'Desk',
    routes: [{ kind: 'lan', url: LAN }],
    hostBoxPublicKey: 'AAAA',
    grant: 'grant-1',
    expiresAt: Date.now() + 600_000,
    scopes
  })
  const host = await pairFromOffer({ offer: readOffer(link), name: 'Pixel', model: null, fetch: g.fetch, randomBytes: testRandomBytes })
  const connection = new HostConnection(host, { fetch: g.fetch, createSocket: g.createSocket, asks: new AskStore(), clientVersion: '0.1.0', timers: new FakeTimers(), random: () => 0 })
  connection.start()
  for (let i = 0; i < 100 && connection.state.get().status !== 'connected'; i++) await flush(2)
  expect(connection.state.get().status).toBe('connected')
  return { g, connection }
}

describe('the connection keeps the host Master', () => {
  test('loads it with master:read and follows master/changed', async () => {
    const { g, connection } = await connected(['chats:read', 'chats:operate', 'master:read'])
    expect(connection.state.get().master?.id).toBe('m1')
    g.notify('_harness/master/changed', { master: master({ paused: true }) })
    for (let i = 0; i < 50 && !connection.state.get().master?.paused; i++) await flush(2)
    expect(connection.state.get().master?.paused).toBe(true)
    g.notify('_harness/master/changed', { master: null })
    for (let i = 0; i < 50 && connection.state.get().master; i++) await flush(2)
    expect(connection.state.get().master).toBeNull()
    connection.stop()
  })

  test('a host that keeps no Master has none', async () => {
    const { connection } = await connected(['chats:read', 'master:read'], null)
    expect(connection.state.get().master).toBeNull()
    connection.stop()
  })

  test('does not ask for it without master:read', async () => {
    const { g, connection } = await connected(['chats:read', 'chats:operate'])
    expect(connection.state.get().master).toBeNull()
    expect(g.received.some((m) => m.method === '_harness/master/get')).toBe(false)
    connection.stop()
  })

  test('a host that cannot answer still connects', async () => {
    const { connection } = await connected(['chats:read', 'master:read'], 'missing')
    expect(connection.state.get().master).toBeNull()
    connection.stop()
  })
})
