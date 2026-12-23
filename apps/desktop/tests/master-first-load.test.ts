import { afterAll, describe, expect, mock, spyOn, test } from 'bun:test'
import type { AccessRequest, Master, MasterNotice, RelayStatus } from '@zomfy/protocol'

// The window loads the Master when this computer's daemon connects: the Master row and the
// conversation's header depend on it, so a part that fails must not hide the others.

const master = { id: 'm1', name: 'Master', conversationId: 's1', homeFolderId: 'home' } as Master
const request = { access: { id: 'r1' } as AccessRequest, notice: { id: 'n1' } as MasterNotice }
const fails = new Set<string>()
const answer = <T>(part: string, value: T) => (fails.has(part) ? Promise.reject(new Error(`${part} failed`)) : Promise.resolve(value))

mock.module('../src/features/master/api/master-requests', () => ({
  requestMaster: () => answer('master', master),
  requestRelayStatus: () => answer('relay', { state: 'unpaired' } as RelayStatus),
  requestAccessRequests: () => answer('access', [request.access]),
  requestNotices: () => answer('notices', [request.notice]),
  requestAnswerAccess: async () => undefined,
  requestAskers: async () => master,
  requestDismissNotice: async () => undefined,
  requestConversation: async () => 's1',
  requestFresh: async () => undefined,
  requestPause: async () => master,
  requestRelayAction: async () => null,
  requestRelayPair: async () => ({}) as RelayStatus,
  requestRelayUnpair: async () => ({}) as RelayStatus,
  requestUpdate: async () => master
}))

const { getMaster, startMasterEvents } = await import('../src/features/master/model/master-store')
const { publish } = await import('../src/daemon/events')
const { LOCAL_HOST } = await import('../src/daemon/hosts')
const stop = startMasterEvents()
afterAll(stop)

async function connect(): Promise<void> {
  publish('host/connected', { hostId: LOCAL_HOST })
  await Bun.sleep(10)
}

describe('the first load of the Master', () => {
  test('a relay status that fails hides neither the Master nor what waits for the person, and is logged', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
    fails.add('relay')
    await connect()
    expect(getMaster().master).toEqual(master)
    expect(getMaster().accessRequests).toEqual([request.access])
    expect(getMaster().notices).toEqual([request.notice])
    expect(getMaster().relay).toBeNull()
    expect(warn.mock.calls.map((call) => String(call[0]))).toEqual(['Could not load the relay status from this computer\'s daemon'])
    // The next connect loads it.
    fails.clear()
    await connect()
    expect(getMaster().relay).toEqual({ state: 'unpaired' } as RelayStatus)
    warn.mockRestore()
  })
})
