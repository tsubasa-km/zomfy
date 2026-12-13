// Push through the Hub (docs/specs/mobile/push.md#acceptance), with Expo's API faked: the request
// carries the token, title, body, data and channel; the access token is sent only when set; an
// error Expo names for the token (DeviceNotRegistered) reaches the host; a host cannot push to a
// device that is not its own.

import { runInDurableObject } from 'cloudflare:test'
import { afterEach, describe, expect, it } from 'vitest'
import type { Hub } from '../src/hub'
import { EXPO_PUSH_URL, expoMessage, sendExpoPush } from '../src/push'
import { connect, hubStub, type Link, newHostKey, registerHost } from './helpers'
import { apiCalls, fakeApi, until } from './sources-helpers'

const TOKEN = 'ExponentPushToken[abcdefgh12345678]'
const push = {
  ch: 'phone' as const,
  type: 'push' as const,
  deviceId: 'd_phone0001',
  token: TOKEN,
  title: 'Fix the build',
  body: 'Needs approval',
  data: { hostId: 'host-1', sessionId: 's-1', kind: 'approval' },
  tag: 'host-1/s-1',
  channel: 'approvals' as const
}

const links: Link[] = []

afterEach(async () => {
  for (const link of links.splice(0)) link.close()
  await fakeApi('reset', {})
  await runInDurableObject(hubStub(), async (_hub: Hub, state) => {
    const sql = state.storage.sql
    for (const { name } of sql.exec<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'sqlite_%'").toArray()) {
      sql.exec(`DELETE FROM "${name}"`)
    }
  })
})

async function hostWithDevice() {
  const { hostId, key } = await registerHost()
  const link = await connect(hostId, key)
  links.push(link)
  const device = await newHostKey()
  link.send({ ch: 'phone', type: 'device-add', deviceId: push.deviceId, publicKey: device.publicKey })
  await link.settle(50)
  return { hostId, link }
}

describe('the Expo request', () => {
  it('carries the token, the short text, what to open with its tag, and the channel', () => {
    expect(expoMessage(push)).toEqual({
      to: TOKEN,
      title: 'Fix the build',
      body: 'Needs approval',
      data: { hostId: 'host-1', sessionId: 's-1', kind: 'approval', tag: 'host-1/s-1' },
      channelId: 'approvals',
      priority: 'high',
      sound: 'default'
    })
  })

  it('sends the access token only when it is set, and names a rejected one', async () => {
    const seen: (string | null)[] = []
    const transport = (status: number, answer: unknown) =>
      ({
        fetch: async (request: Request) => {
          seen.push(request.headers.get('Authorization'))
          expect(request.url).toBe(EXPO_PUSH_URL)
          return Response.json(answer, { status })
        }
      }) as unknown as Fetcher
    const ok = { data: [{ status: 'ok', id: 't' }] }
    expect(await sendExpoPush({ SOURCES_TRANSPORT: transport(200, ok) }, push)).toBeNull()
    expect(await sendExpoPush({ SOURCES_TRANSPORT: transport(200, ok), EXPO_ACCESS_TOKEN: 'expo-marker' }, push)).toBeNull()
    expect(seen).toEqual([null, 'Bearer expo-marker'])
    expect(await sendExpoPush({ SOURCES_TRANSPORT: transport(401, { errors: [{ code: 'UNAUTHORIZED' }] }) }, push)).toBe('InvalidCredentials')
    expect(await sendExpoPush({ SOURCES_TRANSPORT: transport(500, {}) }, push)).toBe('failed')
  })
})

describe('pushes on the host link', () => {
  it("posts a host's push for its device to Expo", async () => {
    const { link } = await hostWithDevice()
    link.send(push)
    const [call] = await until(() => apiCalls((c) => c.host === 'exp.host'))
    expect(call!.method).toBe('POST')
    expect(call!.path).toBe('/--/api/v2/push/send')
    expect(call!.auth).toBeNull()
    expect(call!.body).toEqual([expoMessage(push)])
  })

  it('tells the host when Expo no longer knows the token', async () => {
    const { link } = await hostWithDevice()
    await fakeApi('config', { answers: { 'expo:send': { data: [{ status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }] } } })
    link.send(push)
    expect(await link.take((f) => f.type === 'push-result')).toEqual({ ch: 'phone', type: 'push-result', deviceId: push.deviceId, error: 'DeviceNotRegistered' })
  })

  it("refuses a push for a device that is not the host's", async () => {
    const { link } = await hostWithDevice()
    link.send({ ...push, deviceId: 'd_stranger01' })
    const error = await link.take((f) => f.type === 'error')
    expect(error.code).toBe('bad_message')
    await link.settle(100)
    expect(await apiCalls((c) => c.host === 'exp.host')).toEqual([])
  })
})
