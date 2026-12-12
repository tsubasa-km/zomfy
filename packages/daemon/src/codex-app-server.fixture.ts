import { createInterface } from 'node:readline'

// A real stdio child with App Server framing. It deliberately completes one turn before its
// start response and withholds a response during cancellation to exercise both event orderings.
let threadId = ''
let resume = false
let turnId = ''
let threadName = ''
let pendingStart: number | null = null
let sequence = 0
/** What the client sent to open the thread and start the last turn, for the `params` prompt. */
let opened: Record<string, unknown> = {}
let started: Record<string, unknown> = {}

type Message = {
  id?: number | string
  method?: string
  params?: { threadId?: string; turnId?: string; input?: { text?: string }[]; effort?: string; [key: string]: unknown }
  result?: { decision?: string; answers?: Record<string, { answers: string[] }>; action?: string; _meta?: unknown }
}
const send = (message: Record<string, unknown>) => process.stdout.write(JSON.stringify(message) + '\n')
const reply = (id: Message['id'], result: Record<string, unknown> = {}) => send({ id, result })
const event = (method: string, params: Record<string, unknown>) => send({ method, params: { threadId, turnId, ...params } })

function finish(status: string, text?: string): void {
  if (text) {
    event('item/agentMessage/delta', { itemId: 'answer', delta: text.slice(0, 3) })
    event('item/agentMessage/delta', { itemId: 'answer', delta: text.slice(3) })
    event('item/completed', { item: { type: 'agentMessage', id: 'answer', text } })
  }
  event('turn/completed', { turn: { id: turnId, status } })
}

createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params = {}, result } = JSON.parse(line) as Message
  if (!method) {
    if (id === 'approval') {
      if (result?.decision === 'cancel') return
      send({ method: 'item/tool/requestUserInput', id: 'question', params: {
        threadId, turnId, itemId: 'choice',
        questions: [{ id: 'color', header: 'Color', question: 'Which color?', options: [{ label: 'Blue', description: 'A color' }] }]
      } })
    } else if (id === 'elicit') {
      finish('completed', `elicitation ${result?.action}${result?._meta ? ` ${JSON.stringify(result._meta)}` : ''}`)
    } else if (id === 'question') {
      event('item/completed', { item: { id: 'cmd', type: 'commandExecution', command: 'echo preview', status: 'completed', aggregatedOutput: 'preview' } })
      finish('completed', `choice ${result?.answers?.color?.answers?.[0] ?? 'skipped'}`)
    }
    return
  }

  switch (method) {
    case 'initialize':
      reply(id)
      break
    case 'initialized':
      break
    case 'thread/resume':
      if (params.threadId === 'missing') {
        send({ id, error: { code: -32600, message: 'Thread does not exist' } })
        break
      }
      resume = true
      if (!params.threadId) throw new Error('Missing thread ID')
      threadId = params.threadId
      opened = params
      reply(id, { thread: { id: threadId }, model: 'test-model', reasoningEffort: 'low' })
      break
    case 'thread/start':
      threadId = 'direct-thread'
      opened = params
      reply(id, { thread: { id: threadId }, model: 'test-model', reasoningEffort: 'low' })
      break
    case 'thread/read':
      reply(id, { thread: { id: params.threadId, name: threadName } })
      break
    case 'model/list':
      reply(id, { data: [{ model: 'test-model', displayName: 'Test model', defaultReasoningEffort: 'low', serviceTiers: [
        { id: 'priority', name: 'Fast', description: '2x speed, increased usage' }
      ], additionalSpeedTiers: ['fast'], supportedReasoningEfforts: [
        { reasoningEffort: 'low' }, { reasoningEffort: 'high' }
      ] }, { model: 'second-model', displayName: 'Second model', defaultReasoningEffort: 'medium', supportedReasoningEfforts: [
        { reasoningEffort: 'medium' }, { reasoningEffort: 'high' }
      ] }] })
      break
    case 'turn/start': {
      if (params.threadId !== threadId) throw new Error('Wrong thread')
      turnId = `turn-${++sequence}`
      const text = params.input?.[0]?.text
      started = params
      event('turn/started', { turn: { id: turnId, status: 'inProgress' } })
      if (text === 'params') {
        const { input: _input, ...turn } = started
        finish('completed', JSON.stringify({ opened, turn }))
        reply(id, { turn: { id: turnId } })
        break
      }
      // A name Codex keeps without announcing it: only thread/read shows it.
      if (text?.startsWith('name:')) {
        threadName = text.slice('name:'.length)
        finish('completed', 'named')
        reply(id, { turn: { id: turnId } })
        break
      }
      if (text?.startsWith('title:')) {
        send({ method: 'thread/name/updated', params: { threadId, threadName: text.slice('title:'.length) } })
        finish('completed', 'titled')
        reply(id, { turn: { id: turnId } })
        break
      }
      if (text?.startsWith('mcp:')) {
        const [server, tool] = text.slice(4).split('.')
        reply(id, { turn: { id: turnId } })
        event('item/started', { item: { id: 'mcp-call', type: 'mcpToolCall', server, tool, status: 'inProgress' } })
        // As Codex does: the approval has no fields and no turn id.
        send({ id: 'elicit', method: 'mcpServer/elicitation/request', params: {
          threadId, turnId: null, serverName: server, mode: 'form', message: `Allow ${tool}?`,
          requestedSchema: { type: 'object', properties: {} },
          _meta: { codex_approval_kind: 'mcp_tool_call', persist: ['session', 'always'] }
        } })
        break
      }
      if (text === 'exit') process.exit(9)
      if (text === 'wait') {
        if (typeof id !== 'number') throw new Error('Wrong start ID')
        pendingStart = id
        break
      }
      if (text === 'secret') {
        reply(id, { turn: { id: turnId } })
        send({ id: 'question', method: 'item/tool/requestUserInput', params: {
          threadId, turnId, itemId: 'secret',
          questions: [{ id: 'color', question: 'A secret answer', isSecret: true }]
        } })
        break
      }
      if (text === 'ask') {
        reply(id, { turn: { id: turnId } })
        event('item/started', { item: { id: 'cmd', type: 'commandExecution', command: 'echo preview', status: 'inProgress' } })
        send({ id: 'approval', method: 'item/commandExecution/requestApproval', params: {
          threadId, turnId, itemId: 'cmd', command: 'echo preview', availableDecisions: ['accept', 'decline']
        } })
        break
      }
      finish('completed', `${resume ? 'resume' : 'new'} ${threadId}: ${text}${params.effort ? ` (${params.effort})` : ''}`)
      reply(id, { turn: { id: turnId } })
      break
    }
    case 'turn/interrupt':
      if (params.turnId !== turnId) throw new Error('Wrong interrupt ID')
      reply(id)
      finish('interrupted')
      if (pendingStart !== null) reply(pendingStart, { turn: { id: turnId } })
      pendingStart = null
      break
    default:
      send({ id, error: { code: -32601, message: 'Unknown method' } })
  }
})
