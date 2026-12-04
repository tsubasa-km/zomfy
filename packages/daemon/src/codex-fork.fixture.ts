import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

// A saved conversation survives separate agent processes, as it does with either Codex connection.
const [connection, path] = process.argv.slice(2)
if (!path) throw new Error('Missing fixture history path')
const acp = connection === 'acp'
const envelope = acp ? { jsonrpc: '2.0' } : {}
type Turn = { id: string; prompt: string; answer: string }
const read = (): Record<string, Turn[]> => existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}
const send = (message: object) => process.stdout.write(JSON.stringify({ ...envelope, ...message }) + '\n')

createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params = {} } = JSON.parse(line)
  const reply = (result: object = {}) => send({ id, result })
  const history = read()
  const sourceId = (params.sessionId ?? params.threadId) as string
  const turns = history[sourceId] ?? []
  const store = (threadId: string, turns: Turn[]) => {
    history[threadId] = turns
    writeFileSync(path, JSON.stringify(history))
  }
  if (method === 'initialize') {
    reply(acp ? {
      protocolVersion: 1,
      agentInfo: { name: '@agentclientprotocol/codex-acp', version: '2.12.1' },
      agentCapabilities: { sessionCapabilities: { resume: {}, fork: {} } }
    } : {})
  } else if (method === 'session/new' || method === 'thread/start') {
    const id = crypto.randomUUID()
    store(id, [])
    reply(acp ? { sessionId: id } : { thread: { id } })
  } else if (method === 'session/resume' || method === 'thread/resume') {
    if (history[sourceId]) reply(acp ? {} : { thread: { id: sourceId } })
    else send({ id, error: { code: -32602, message: 'Unknown Codex conversation' } })
  } else if (method === 'model/list') {
    reply({ data: [] })
  } else if (method === 'thread/read') {
    reply({ thread: { id: sourceId } })
  } else if (method === 'thread/archive') {
    delete history[sourceId]
    writeFileSync(path, JSON.stringify(history))
    reply()
  } else if (method === 'thread/turns/list') {
    reply({ data: turns.map((turn) => ({
      id: turn.id, status: 'completed',
      items: [{ id: turn.id, type: 'agentMessage', text: turn.answer }]
    })) })
  } else if (method === 'session/prompt' || method === 'turn/start') {
    const input = (params.prompt ?? params.input) as { text?: string }[]
    const prompt = input.at(-1)?.text ?? ''
    const answer = prompt === 'recall' ? turns.map((turn) => turn.prompt).join(', ') : `Answer to ${prompt}`
    const turnId = crypto.randomUUID()
    store(sourceId, [...turns, { id: turnId, prompt, answer }])
    if (acp) {
      send({ method: 'session/update', params: {
        sessionId: sourceId,
        update: { sessionUpdate: 'agent_message_chunk', messageId: turnId, content: { type: 'text', text: answer } }
      } })
      reply({ stopReason: 'end_turn' })
    } else {
      send({ method: 'turn/started', params: { threadId: sourceId, turn: { id: turnId, status: 'inProgress' } } })
      reply({ turn: { id: turnId } })
      send({ method: 'item/agentMessage/delta', params: { threadId: sourceId, turnId, itemId: turnId, delta: answer } })
      send({ method: 'turn/completed', params: { threadId: sourceId, turn: { id: turnId, status: 'completed' } } })
    }
  } else if (method === 'session/fork' || method === 'thread/fork') {
    const checkpoint = params._meta?.jetbrains?.air?.fork
    const turnId = params.lastTurnId ?? checkpoint?.messageId
    const position = turns.findIndex((turn) => turn.id === turnId ||
      (checkpoint?.messageFingerprint === `sha256:${createHash('sha256').update(turn.answer).digest('hex')}`))
    const forkId = crypto.randomUUID()
    const copied = position === -1 || turns[0]?.prompt === 'ignore cutoff' ? turns : turns.slice(0, position + 1)
    store(forkId, copied)
    reply(acp ? { sessionId: forkId } : { thread: { id: forkId } })
  }
})
