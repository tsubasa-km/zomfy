import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type * as acp from '@agentclientprotocol/sdk'
import { getSessionMessages } from '@anthropic-ai/claude-agent-sdk'
import { HARNESS_METHODS, type SessionInfo } from '@zomfy/protocol'
import { DEFAULT_SESSION_OPTIONS, type SessionRecord } from './session-registry.ts'
import type { HandlerContext } from './handlers/handler-context.ts'

// Rewind and Fork from here on a Claude conversation that was compacted
// (docs/specs/claude-rewind-across-compaction.md), against small synthetic session files in a temp
// CLAUDE_CONFIG_DIR: nothing of the person's own Claude record is read or written.

const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'zomfy-rewind-')))
const project = join(root, 'project')
mkdirSync(project, { recursive: true })
process.env.CLAUDE_CONFIG_DIR = join(root, 'claude')
const projectDir = join(root, 'claude', 'projects', project.replace(/[^a-zA-Z0-9]/g, '-'))
mkdirSync(projectDir, { recursive: true })

const { registerSessionHandlers } = await import('./handlers/session-handlers.ts')
const { conversationUpdates } = await import('./claude-history.ts')

afterAll(() => rmSync(root, { recursive: true, force: true }))

// --- A conversation compacted once, written as Claude Code writes it.
const SESSION = '55555555-5555-4555-8555-555555555555'
const NAMES = [
  'first',
  'firstAnswer',
  'second',
  'tools',
  'resultA',
  'resultB',
  'bothDone',
  'meta',
  'interrupt',
  'third',
  'thirdAnswer',
  'boundary',
  'summary',
  'fourth',
  'fourthAnswer',
  'fifth',
  'fifthAnswer'
] as const
const ID = Object.fromEntries(NAMES.map((name, i) => [name, `aaaaaaaa-0000-4000-8000-${String(i + 1).padStart(12, '0')}`])) as Record<
  (typeof NAMES)[number],
  string
>

let clock = Date.UTC(2026, 0, 1)
const base = () => ({ sessionId: SESSION, cwd: project, isSidechain: false, userType: 'external', version: '2.1.0', gitBranch: 'main', timestamp: new Date((clock += 1000)).toISOString() })
const user = (id: string, parent: string | null, content: unknown, extra: object = {}) => ({ ...base(), type: 'user', uuid: id, parentUuid: parent, message: { role: 'user', content }, ...extra })
const assistant = (id: string, parent: string, content: unknown[]) => ({ ...base(), type: 'assistant', uuid: id, parentUuid: parent, message: { role: 'assistant', model: 'claude-test', content } })
const said = (text: string) => [{ type: 'text', text }]
const result = (toolUseId: string, text: string) => [{ type: 'tool_result', tool_use_id: toolUseId, content: text }]

const LINES = [
  user(ID.first, null, 'First ask'),
  assistant(ID.firstAnswer, ID.first, said('First answer')),
  user(ID.second, ID.firstAnswer, 'Second ask'),
  // Two tool calls at once: Claude records the second result beside the chain, its parent on it.
  assistant(ID.tools, ID.second, [
    { type: 'tool_use', id: 'tool-a', name: 'Read', input: { file_path: 'a.ts' } },
    { type: 'tool_use', id: 'tool-b', name: 'Read', input: { file_path: 'b.ts' } }
  ]),
  user(ID.resultA, ID.tools, result('tool-a', 'contents of a')),
  user(ID.resultB, ID.tools, result('tool-b', 'contents of b')),
  assistant(ID.bothDone, ID.resultA, said('Read both')),
  user(ID.meta, ID.bothDone, 'Continue from where you left off.', { isMeta: true }),
  user(ID.interrupt, ID.meta, said('[Request interrupted by user]')),
  user(ID.third, ID.interrupt, 'Third ask'),
  assistant(ID.thirdAnswer, ID.third, said('Third answer')),
  {
    ...base(),
    type: 'system',
    subtype: 'compact_boundary',
    uuid: ID.boundary,
    parentUuid: null,
    logicalParentUuid: ID.thirdAnswer,
    content: 'Conversation compacted',
    compactMetadata: { trigger: 'auto', preTokens: 180000 }
  },
  user(ID.summary, ID.boundary, 'This session is being continued from a previous conversation. Summary: three asks.', { isCompactSummary: true }),
  user(ID.fourth, ID.summary, 'Fourth ask'),
  assistant(ID.fourthAnswer, ID.fourth, said('Fourth answer')),
  user(ID.fifth, ID.fourthAnswer, 'Fifth ask'),
  assistant(ID.fifthAnswer, ID.fifth, said('Fifth answer'))
]
writeFileSync(join(projectDir, `${SESSION}.jsonl`), LINES.map((l) => `${JSON.stringify(l)}\n`).join(''))

// --- A daemon's sessions, stood in for.
function host() {
  const handlers = new Map<string, (params: unknown) => Promise<unknown>>()
  const records: SessionRecord[] = []
  const transcripts = new Map<string, acp.SessionUpdate[]>()
  const create = (fields: Partial<SessionRecord>) => {
    const record = {
      id: `s${records.length + 1}`,
      folderId: 'w-project',
      cwd: project,
      title: 'Compacted chat',
      status: 'idle',
      createdAt: 0,
      turnStartedAt: null,
      claudeSessionId: null,
      options: { ...DEFAULT_SESSION_OPTIONS },
      agent: 'claude',
      ...fields
    } as SessionRecord
    records.push(record)
    return record
  }
  const ctx = {
    handle: (method: string, run: (params: unknown) => Promise<unknown>) => handlers.set(method, run),
    sessions: {
      all: () => records,
      get: (id: string) => records.find((r) => r.id === id),
      create,
      replaceTranscript: async (id: string, updates: acp.SessionUpdate[]) => void transcripts.set(id, updates),
      transcript: async (id: string) => transcripts.get(id) ?? [],
      update: (id: string, patch: Partial<SessionRecord>) => Object.assign(records.find((r) => r.id === id) ?? {}, patch)
    },
    pendingTurns: new Map(),
    folderRoot: () => project
  } as unknown as HandlerContext
  registerSessionHandlers(ctx)
  const call = <T>(method: string, params: unknown) => handlers.get(method)?.(params) as Promise<T>
  return {
    records,
    transcripts,
    /** A thread on the conversation, its transcript as Zomfy shows it. */
    thread: async (transcript?: acp.SessionUpdate[]) => {
      const record = create({ claudeSessionId: SESSION })
      transcripts.set(record.id, transcript ?? (await conversationUpdates(SESSION, project)))
      return record
    },
    rewind: (sessionId: string, messageId: string) => call<{ text: string }>(HARNESS_METHODS.sessionRewind, { sessionId, messageId }),
    fork: (sessionId: string, fromMessageId?: string) => call<SessionInfo>(HARNESS_METHODS.sessionFork, { sessionId, fromMessageId })
  }
}

const shape = (updates: acp.SessionUpdate[] | undefined) =>
  (updates ?? []).map((u) => {
    if (u.sessionUpdate === 'user_message_chunk' || u.sessionUpdate === 'agent_message_chunk') {
      return `${u.sessionUpdate.split('_')[0]}: ${u.content.type === 'text' ? u.content.text : u.content.type}`
    }
    if (u.sessionUpdate === 'tool_call') return `call ${u.toolCallId}`
    if (u.sessionUpdate === 'tool_call_update') return `result ${u.toolCallId} ${u.status}`
    return u.sessionUpdate
  })

const prompts = (updates: acp.SessionUpdate[] | undefined) =>
  (updates ?? []).flatMap((u) => (u.sessionUpdate === 'user_message_chunk' && u.content.type === 'text' ? [{ text: u.content.text, id: u.messageId }] : []))

/** The lines of a fork's file. */
const forkLines = (claudeSessionId: string): { uuid?: string; forkedFrom?: { messageUuid?: string }; isCompactSummary?: boolean }[] =>
  readFileSync(join(projectDir, `${claudeSessionId}.jsonl`), 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l))

/** The message of the source a fork's conversation ends at, as Claude will resume it. */
async function forkEndsAt(claudeSessionId: string): Promise<string | undefined> {
  const last = (await getSessionMessages(claudeSessionId, { dir: project })).at(-1)
  return forkLines(claudeSessionId).find((l) => l.uuid === last?.uuid)?.forkedFrom?.messageUuid
}

const WHOLE = [
  'user: First ask',
  'agent: First answer',
  'user: Second ask',
  'call tool-a',
  'call tool-b',
  'result tool-a completed',
  'result tool-b completed',
  'agent: Read both',
  'user: Continue from where you left off.',
  'user: [Request interrupted by user]',
  'user: Third ask',
  'agent: Third answer',
  'compaction_update',
  'user: Fourth ask',
  'agent: Fourth answer',
  'user: Fifth ask',
  'agent: Fifth answer'
]

test('a compacted conversation reads whole: every part, a marker in place of the summary, parallel tool results', async () => {
  expect(shape(await conversationUpdates(SESSION, project))).toEqual(WHOLE)
  // Without a folder it is looked for in every folder's record, as an import does.
  expect(shape(await conversationUpdates(SESSION))).toEqual(WHOLE)
})

test('rewinding to a prompt before the compaction forks the conversation Claude had then', async () => {
  const h = host()
  const thread = await h.thread()
  expect(await h.rewind(thread.id, ID.third)).toEqual({ text: 'Third ask' })
  const fork = thread.claudeSessionId
  expect(fork).not.toBeNull()
  expect(fork).not.toBe(SESSION)
  // Up to the message just before the prompt, with what came before it and no summary.
  expect(await forkEndsAt(fork!)).toBe(ID.interrupt)
  expect(forkLines(fork!).some((l) => l.isCompactSummary)).toBe(false)
  expect(shape(await conversationUpdates(fork!, project))).toEqual(WHOLE.slice(0, WHOLE.indexOf('user: Third ask')))
  expect(shape(h.transcripts.get(thread.id))).toEqual(WHOLE.slice(0, WHOLE.indexOf('user: Third ask')))
})

test('rewinding to the first prompt after the compaction keeps the summary Claude was handed', async () => {
  const h = host()
  const thread = await h.thread()
  await h.rewind(thread.id, ID.fourth)
  expect(await forkEndsAt(thread.claudeSessionId!)).toBe(ID.summary)
  const resumed = await getSessionMessages(thread.claudeSessionId!, { dir: project })
  expect(resumed).toHaveLength(1)
  expect(JSON.stringify(resumed[0]?.message)).toContain('being continued from a previous conversation')
})

test('rewinding to the first prompt starts a new conversation', async () => {
  const h = host()
  const thread = await h.thread()
  await h.rewind(thread.id, ID.first)
  expect(thread.claudeSessionId).toBeNull()
  expect(h.transcripts.get(thread.id)).toEqual([])
})

test('after a rewind the kept prompts carry the fork’s ids, and a second rewind finds its prompt by them', async () => {
  const h = host()
  const thread = await h.thread()
  await h.rewind(thread.id, ID.fifth)
  const firstFork = thread.claudeSessionId!
  const kept = prompts(h.transcripts.get(thread.id))
  expect(kept.map((p) => p.text)).toEqual(['First ask', 'Second ask', 'Continue from where you left off.', '[Request interrupted by user]', 'Third ask', 'Fourth ask'])
  // Each is the fork's own uuid for the prompt it was copied from.
  const copied = new Map(forkLines(firstFork).flatMap((l) => (l.uuid && l.forkedFrom?.messageUuid ? [[l.uuid, l.forkedFrom.messageUuid]] : [])))
  expect(kept.map((p) => copied.get(p.id!))).toEqual([ID.first, ID.second, ID.meta, ID.interrupt, ID.third, ID.fourth])

  // Back again, before the compaction, by the new id.
  const second = kept.find((p) => p.text === 'Second ask')!
  expect(await h.rewind(thread.id, second.id!)).toEqual({ text: 'Second ask' })
  const secondFork = thread.claudeSessionId!
  expect(secondFork).not.toBe(firstFork)
  expect(shape(await conversationUpdates(secondFork, project))).toEqual(['user: First ask', 'agent: First answer'])
  expect(prompts(h.transcripts.get(thread.id)).map((p) => p.text)).toEqual(['First ask'])
})

test('a thread whose ids Claude does not have finds its prompt by counting only the person’s prompts', async () => {
  const h = host()
  // Rewound before rewinds carried ids over: the transcript's ids are not in Claude's file.
  const stale = (await conversationUpdates(SESSION, project)).flatMap((u): acp.SessionUpdate[] => {
    if (u.sessionUpdate !== 'user_message_chunk') return [u]
    const text = u.content.type === 'text' ? u.content.text : ''
    // Zomfy showed the person's own prompts, not Claude Code's meta and interrupt lines.
    if (text.startsWith('Continue from') || text.startsWith('[Request interrupted')) return []
    return [{ ...u, messageId: `zomfy-${text.replace(/\W+/g, '-')}` }]
  })
  const thread = await h.thread(stale)
  await h.rewind(thread.id, 'zomfy-Third-ask')
  expect(await forkEndsAt(thread.claudeSessionId!)).toBe(ID.interrupt)

  const after = await h.thread(stale)
  await h.rewind(after.id, 'zomfy-Fifth-ask')
  expect(await forkEndsAt(after.claudeSessionId!)).toBe(ID.fourthAnswer)
})

test('Fork from here on a prompt before the compaction ends with that exchange, and a whole fork shows every part', async () => {
  const h = host()
  const thread = await h.thread()
  const fromHere = await h.fork(thread.id, ID.second)
  // An imported thread shows Claude Code's meta line as the next message: the exchange ends before it.
  expect(shape(h.transcripts.get(fromHere.id))).toEqual(WHOLE.slice(0, WHOLE.indexOf('user: Continue from where you left off.')))
  expect(await forkEndsAt(h.records.find((r) => r.id === fromHere.id)!.claudeSessionId!)).toBe(ID.bothDone)

  const whole = await h.fork(thread.id)
  expect(shape(h.transcripts.get(whole.id))).toEqual(WHOLE)
})
