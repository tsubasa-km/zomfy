import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deliverFeedback, feedbackPrompt, feedbackTarget } from './delivery.ts'

// docs/specs/dev-feedback-overlay.md, "Delivery to the chat that asked": the daemon against a
// fake daemon speaking the real one's JSON-RPC over a WebSocket, one message per text frame.

interface FakeSession {
  id: string
  title: string
  status: string
}

const TOKEN = 'secret'

async function fakeDaemon(sessions: FakeSession[], options: { refuse?: boolean } = {}) {
  const prompts: { sessionId: string; text: string; status: string }[] = []
  let connections = 0
  const server = Bun.serve({
    port: 0,
    fetch(req, srv) {
      const protocol = req.headers.get('sec-websocket-protocol') ?? ''
      if (protocol !== `zomfy.token.${TOKEN}`) return new Response('unauthorized', { status: 401 })
      return srv.upgrade(req, { headers: { 'sec-websocket-protocol': protocol } }) ? undefined : new Response('no upgrade', { status: 400 })
    },
    websocket: {
      open() {
        connections++
      },
      message(ws, raw) {
        const message = JSON.parse(String(raw)) as { id: number; method: string; params: any }
        const reply = (result: unknown): void => void ws.send(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }))
        if (message.method === 'initialize') return reply({ protocolVersion: 1 })
        if (message.method === '_harness/sessions/list') return reply(sessions)
        if (message.method === 'session/prompt') {
          const session = sessions.find((s) => s.id === message.params.sessionId)!
          prompts.push({ sessionId: session.id, text: message.params.prompt[0].text, status: session.status })
          if (options.refuse) return reply({ stopReason: 'refusal', _meta: { 'zomfy/notSent': true } })
          session.status = 'working'
          // The daemon echoes the prompt to every window; the turn's reply comes when it ends.
          ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'session/update', params: { sessionId: session.id, update: { sessionUpdate: 'user_message_chunk' } } }))
          return
        }
        ws.send(JSON.stringify({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } }))
      }
    }
  })
  const dir = await mkdtemp(join(tmpdir(), 'zomfy-feedback-delivery-'))
  const daemonFile = join(dir, 'daemon.json')
  await writeFile(daemonFile, JSON.stringify({ url: `ws://127.0.0.1:${server.port}/acp`, token: TOKEN, protocolPrefix: 'zomfy.token.' }))
  cleanups.push(async () => {
    server.stop(true)
    await rm(dir, { recursive: true, force: true })
  })
  return { prompts, daemonFile, connections: () => connections }
}

const cleanups: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

const fast = { pollMs: 20, echoMs: 500, connectMs: 1000 }

describe('feedback delivery', () => {
  test('prompts an idle chat at once with the summary', async () => {
    const daemon = await fakeDaemon([{ id: 'lead', title: 'Fix the drawer', status: 'idle' }])
    const delivery = await deliverFeedback('UI feedback: `C:/tmp/x`', { sessionId: 'lead', daemonFile: daemon.daemonFile }, fast)
    expect(delivery).toEqual({ kind: 'sent', title: 'Fix the drawer' })
    expect(daemon.prompts).toEqual([{ sessionId: 'lead', text: feedbackPrompt('UI feedback: `C:/tmp/x`'), status: 'idle' }])
  })

  test('waits for a working chat to finish, then prompts it', async () => {
    const sessions = [{ id: 'lead', title: 'Fix the drawer', status: 'working' }]
    const daemon = await fakeDaemon(sessions)
    const lines: string[] = []
    const delivery = await deliverFeedback('summary', { sessionId: 'lead', daemonFile: daemon.daemonFile }, { ...fast, log: (l) => lines.push(l) })
    expect(delivery).toEqual({ kind: 'queued', title: 'Fix the drawer' })
    await Bun.sleep(100)
    expect(daemon.prompts).toEqual([])
    sessions[0]!.status = 'idle'
    for (let i = 0; i < 50 && daemon.prompts.length === 0; i++) await Bun.sleep(20)
    // Sent only once the chat was idle: never into the running turn.
    expect(daemon.prompts).toEqual([{ sessionId: 'lead', text: feedbackPrompt('summary'), status: 'idle' }])
    expect(lines).toContain('feedback sent to Fix the drawer')
  })

  test('a second send while one waits queues behind it, so neither stops the other', async () => {
    const sessions = [{ id: 'lead', title: 'Lead', status: 'needs-you' }]
    const daemon = await fakeDaemon(sessions)
    const target = { sessionId: 'lead', daemonFile: daemon.daemonFile }
    expect((await deliverFeedback('one', target, fast)).kind).toBe('queued')
    sessions[0]!.status = 'idle'
    // Idle now, but the first is still waiting: the second goes after it.
    expect((await deliverFeedback('two', target, fast)).kind).toBe('queued')
    for (let i = 0; i < 50 && daemon.prompts.length === 0; i++) await Bun.sleep(20)
    expect(daemon.prompts.map((p) => p.text)).toEqual([feedbackPrompt('one')])
    // The first prompt's turn runs; the second waits for it to end.
    await Bun.sleep(100)
    expect(daemon.prompts).toHaveLength(1)
    sessions[0]!.status = 'idle'
    for (let i = 0; i < 50 && daemon.prompts.length < 2; i++) await Bun.sleep(20)
    expect(daemon.prompts.map((p) => [p.text, p.status])).toEqual([
      [feedbackPrompt('one'), 'idle'],
      [feedbackPrompt('two'), 'idle']
    ])
  })

  test('falls back to the clipboard with no target, an unknown chat, a refused prompt or no daemon', async () => {
    expect((await deliverFeedback('s', null, fast)).kind).toBe('clipboard')
    const daemon = await fakeDaemon([{ id: 'lead', title: 'Lead', status: 'idle' }])
    expect(await deliverFeedback('s', { sessionId: 'other', daemonFile: daemon.daemonFile }, fast)).toEqual({ kind: 'clipboard', reason: 'Zomfy has no chat other.' })
    const refusing = await fakeDaemon([{ id: 'lead', title: 'Lead', status: 'idle' }], { refuse: true })
    expect((await deliverFeedback('s', { sessionId: 'lead', daemonFile: refusing.daemonFile }, fast)).kind).toBe('clipboard')
    expect((await deliverFeedback('s', { sessionId: 'lead', daemonFile: join(tmpdir(), 'no-such-daemon.json') }, fast)).kind).toBe('clipboard')
    const dir = await mkdtemp(join(tmpdir(), 'zomfy-feedback-gone-'))
    cleanups.push(() => rm(dir, { recursive: true, force: true }))
    await writeFile(join(dir, 'daemon.json'), JSON.stringify({ url: 'ws://127.0.0.1:1/acp', token: TOKEN }))
    expect((await deliverFeedback('s', { sessionId: 'lead', daemonFile: join(dir, 'daemon.json') }, fast)).kind).toBe('clipboard')
  })

  test('the target: the chat the window names, else the preview one, on the daemon the preview names or this one', () => {
    expect(feedbackTarget(undefined, 'C:/own/daemon.json', {})).toBeNull()
    expect(feedbackTarget(undefined, 'C:/own/daemon.json', { ZOMFY_SESSION_ID: 'agent' })).toBeNull()
    expect(feedbackTarget(undefined, 'C:/own/daemon.json', { ZOMFY_FEEDBACK_REPORT_TO: 'a', ZOMFY_FEEDBACK_DAEMON: 'C:/real/daemon.json' })).toEqual({
      sessionId: 'a',
      daemonFile: 'C:/real/daemon.json'
    })
    expect(feedbackTarget('b', 'C:/own/daemon.json', { ZOMFY_FEEDBACK_REPORT_TO: 'a' })).toEqual({ sessionId: 'b', daemonFile: 'C:/own/daemon.json' })
  })
})
