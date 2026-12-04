import { describe, expect, mock, test } from 'bun:test'
import type { HarnessState, SessionInfo } from '@zomfy/protocol'

// The threads store keeps session-store's rules for records, pending sends and overlays, so that the
// switch to it (plan step L18) changes no behaviour.

const storage = new Map<string, string>()
Object.assign(globalThis, {
  localStorage: { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => void storage.set(key, value) }
})
mock.module('@/lib/window-role', () => ({ WINDOW_ROLE: 'main', WINDOW_WORKSPACE_ID: null }))

const harness = { host: { id: 'local', label: 'This computer' }, projects: [], workspaces: [] } as unknown as HarnessState
const info = (id: string, fields: Partial<SessionInfo> = {}) =>
  ({ id, title: id, status: 'idle', createdAt: 1, turnStartedAt: null, workspaceId: 'w1', ...fields }) as unknown as SessionInfo

const store = await import('../src/features/threads/model/threads-store.ts')
// Seeded through the snapshot module itself: another test file may have loaded it already.
const snapshots = await import('../src/lib/host-snapshots.ts')
const ids = () => store.getThreadsState().records.map((r) => `${r.hostId}:${r.id}`)

describe('threads store', () => {
  test('restores the snapshot of hosts that have one, and the first list takes those threads over once', () => {
    snapshots.forgetHostSnapshot('ssh:box')
    snapshots.saveHostSnapshot('local', harness)
    snapshots.saveSessionsSnapshot('local', [info('old', { createdAt: 5 })])
    snapshots.saveSessionsSnapshot('ssh:box', [info('lost')])
    store.restoreThreads(['local', 'local', 'ssh:box'])
    expect(ids()).toEqual(['local:old'])
    expect([...store.applyThreadList('local', [info('old', { createdAt: 5 })])]).toEqual(['old'])
    expect([...store.applyThreadList('local', [info('old', { createdAt: 5 })])]).toEqual([])
  })

  test("a host's list replaces only that host's threads, skips folderless ones and keeps creation order", () => {
    store.applyThreadList('wsl:ubuntu', [info('w2', { createdAt: 3 }), info('w1', { createdAt: 2 }), info('nofolder', { workspaceId: null })])
    store.applyThreadList('local', [info('l1', { createdAt: 4 })])
    expect(ids()).toEqual(['wsl:ubuntu:w1', 'wsl:ubuntu:w2', 'local:l1'])
  })

  test('a thread started here joins the list in place of one with its id', () => {
    store.addThread({ ...info('l1', { createdAt: 4, title: 'renamed' }), hostId: 'local', workspaceId: 'w1' })
    expect(store.getThreadsState().records.filter((r) => r.id === 'l1').map((r) => r.title)).toEqual(['renamed'])
  })

  test('a pending send stays until its request settles; another send token changes nothing', () => {
    const token = store.beginSend('l1')
    expect(store.getThreadsState().pendingSends.l1?.token).toBe(token)
    store.endSend('l1', Symbol('other'), 'not-sent')
    expect(store.getThreadsState().pendingSends.l1?.token).toBe(token)
    store.endSend('l1', token, 'not-sent')
    expect(store.getThreadsState().pendingSends.l1).toBeUndefined()
  })

  test('an ask marks a known thread only', () => {
    store.beginAsk('nobody')
    expect(store.getThreadsState().pendingSends.nobody).toBeUndefined()
    store.beginAsk('l1')
    expect(store.getThreadsState().pendingSends.l1?.asks).toBe(true)
  })

  test("an overlay shows until the thread's host reports it again; other threads keep theirs", () => {
    store.overlayThread('l1', { title: 'mine' })
    store.overlayThread('w1', { archived: true })
    store.overlayThread('l1', { archived: true })
    expect(store.getThreadsState().overlays.l1).toEqual({ title: 'mine', archived: true })
    store.applyThreadList('local', [info('l1', { createdAt: 4 })])
    expect(store.getThreadsState().overlays.l1).toBeUndefined()
    expect(store.getThreadsState().overlays.w1).toEqual({ archived: true })
  })

  test('removing threads drops their records only, as session-store does', () => {
    store.overlayThread('w2', { title: 'kept' })
    store.removeThreads(new Set(['w2']))
    expect(ids()).not.toContain('wsl:ubuntu:w2')
    expect(store.getThreadsState().overlays.w2).toEqual({ title: 'kept' })
  })
})
