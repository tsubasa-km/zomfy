import { expect, test } from 'bun:test'
import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NEW_CHAT_TITLE } from '@zomfy/protocol'
import { SessionRegistry, type SessionRecord } from './session-registry.ts'
import {
  adoptAgentTitle,
  isAutoTitled,
  promptTitle,
  refreshClaudeThreadTitle,
  summarizeThreadTitle,
  type ThreadTitleModel
} from './thread-title.ts'

function thread(agent: 'claude' | 'codex' = 'codex', title = 'First message') {
  const record: SessionRecord = {
    id: 'thread', workspaceId: 'workspace', cwd: '/work', title,
    status: 'idle', createdAt: 0, turnStartedAt: null, claudeSessionId: null,
    options: { model: null, permissionMode: 'default', effort: null },
    agent, autoTitle: title, autoTitleSource: 'prompt'
  }
  const sessions = new SessionRegistry()
  const listeners = new Set<Parameters<SessionRegistry['onChange']>[0]>()
  sessions.get = (id) => id === record.id ? record : undefined
  sessions.update = (id, patch) => {
    if (id !== record.id) return
    Object.assign(record, patch)
    for (const callback of listeners) callback([])
  }
  sessions.onChange = (callback) => {
    listeners.add(callback)
    return () => listeners.delete(callback)
  }
  return { sessions, record }
}

/** What the rename handler stores: the person's name, no automatic title. */
function rename(sessions: SessionRegistry, id: string, title: string) {
  sessions.update(id, { title, autoTitle: null, autoTitleSource: null })
}

const model = (readTitle: ThreadTitleModel['readTitle']): ThreadTitleModel => ({
  model: 'turn-model', env: {}, cwd: '/work', readTitle
})
const enabled = async () => true

test('the first prompt names a thread from its first 40 characters, on one line', () => {
  expect(promptTitle('  Fix   the\nlogin  ')).toBe('Fix the login')
  expect(promptTitle('x'.repeat(60))).toBe('x'.repeat(40))
  expect(promptTitle(' \n ')).toBeNull()
})

test('an agent title replaces New thread and the first-prompt title, never the person\'s name', () => {
  const { sessions, record } = thread('codex', NEW_CHAT_TITLE)
  Object.assign(record, { autoTitle: null, autoTitleSource: null })
  adoptAgentTitle(sessions, record.id, 'Agent  title')
  expect(record.title).toBe('Agent title')
  expect(record.autoTitleSource).toBe('agent')
  adoptAgentTitle(sessions, record.id, 'Later agent title')
  expect(record.title).toBe('Later agent title')
  rename(sessions, record.id, 'Later agent title')
  expect(isAutoTitled(record)).toBe(false)
  adoptAgentTitle(sessions, record.id, 'Another agent title')
  expect(record.title).toBe('Later agent title')
})

test('a native name matching the prompt still prevents the supplemental request', async () => {
  const { sessions, record } = thread()
  let calls = 0
  await summarizeThreadTitle(sessions, record.id, record.title, model(async () => record.title), true, async () => {
    calls++
    return 'Summary'
  }, enabled)
  expect(calls).toBe(0)
  expect(record.title).toBe('First message')
  expect(record.autoTitleSource).toBe('agent')
})

test('a native name is applied with the supplemental setting off', async () => {
  const { sessions, record } = thread()
  let calls = 0
  await summarizeThreadTitle(sessions, record.id, record.title, model(async () => 'Backend title'), false, async () => {
    calls++
    return 'Summary'
  }, enabled)
  expect(calls).toBe(0)
  expect(record.title).toBe('Backend title')
})

test('with the setting off and no native name, no request is made and the prompt title stays', async () => {
  const { sessions, record } = thread()
  let calls = 0
  await summarizeThreadTitle(sessions, record.id, record.title, model(async () => undefined), false, async () => {
    calls++
    return 'Summary'
  }, enabled)
  expect(calls).toBe(0)
  expect(record.title).toBe('First message')
  expect(record.autoTitleSource).toBe('prompt')
})

test('a native notification during generation cancels the request and keeps the native title', async () => {
  const { sessions, record } = thread()
  let aborted = false
  const calledModels: string[] = []
  await summarizeThreadTitle(sessions, record.id, record.title, model(async () => undefined), true, async (turnModel, _, signal) => {
    calledModels.push(turnModel.model)
    adoptAgentTitle(sessions, record.id, 'First message')
    aborted = signal.aborted
    return 'Late summary'
  }, enabled)
  expect(calledModels).toEqual(['turn-model'])
  expect(aborted).toBe(true)
  expect(record.title).toBe('First message')
  expect(record.autoTitleSource).toBe('agent')
})

test('a native name replaces a completed summary and a manual rename takes precedence', async () => {
  const { sessions, record } = thread()
  await summarizeThreadTitle(sessions, record.id, record.title, model(async () => undefined), true, async () => 'Summary', enabled)
  expect(record.title).toBe('Summary')
  expect(record.autoTitleSource).toBe('summary')
  adoptAgentTitle(sessions, record.id, 'Native title')
  expect(record.title).toBe('Native title')
  rename(sessions, record.id, 'My title')
  adoptAgentTitle(sessions, record.id, 'Later native title')
  expect(record.title).toBe('My title')
})

test('a manual rename during generation keeps the person\'s title, even one equal to the prompt', async () => {
  const { sessions, record } = thread()
  let aborted = false
  await summarizeThreadTitle(sessions, record.id, record.title, model(async () => undefined), true, async (_, __, signal) => {
    rename(sessions, record.id, 'First message')
    aborted = signal.aborted
    return 'Summary'
  }, enabled)
  expect(aborted).toBe(true)
  expect(record.title).toBe('First message')
  expect(isAutoTitled(record)).toBe(false)
})

test('turning the switch off during generation drops the result', async () => {
  const { sessions, record } = thread()
  let on = true
  await summarizeThreadTitle(sessions, record.id, record.title, model(async () => undefined), true, async () => {
    on = false
    return 'Summary'
  }, async () => on)
  expect(record.title).toBe('First message')
})

test('the summary request sends at most 4000 characters of the first message', async () => {
  const { sessions, record } = thread()
  let sent = ''
  const long = 'a'.repeat(10_000)
  await summarizeThreadTitle(sessions, record.id, long, model(async () => undefined), true, async (_, prompt) => {
    sent = prompt
    return 'Summary'
  }, enabled)
  expect(sent).toContain('a'.repeat(4000))
  expect(sent).not.toContain('a'.repeat(4001))
})

test('a thread that is no longer on its first-prompt title, or not Codex, gets no summary', async () => {
  for (const setup of [
    (r: SessionRecord) => Object.assign(r, { autoTitleSource: 'agent' }),
    (r: SessionRecord) => Object.assign(r, { agent: 'claude' }),
    (r: SessionRecord) => Object.assign(r, { title: 'Renamed', autoTitle: null, autoTitleSource: null })
  ]) {
    const { sessions, record } = thread()
    setup(record)
    let calls = 0
    await summarizeThreadTitle(sessions, record.id, 'First message', model(async () => undefined), true, async () => {
      calls++
      return 'Summary'
    }, enabled)
    expect(calls).toBe(0)
  }
})

test('Claude reads a native title from its active transcript and ignores the prompt preview', async () => {
  const { sessions, record } = thread('claude')
  const cwd = await mkdtemp(join(tmpdir(), 'zomfy-claude-title-'))
  const id = crypto.randomUUID()
  const transcriptPath = join(cwd, id + '.jsonl')
  sessions.update(record.id, { claudeSessionId: id, cwd })
  try {
    const backend = { id, cwd, transcriptPath, firstTurn: false }
    const preview = JSON.stringify({ type: 'last-prompt', sessionId: id, lastPrompt: 'First message' })
    await writeFile(transcriptPath, preview + '\n')
    await refreshClaudeThreadTitle(sessions, record.id, backend)
    expect(record.autoTitleSource).toBe('prompt')
    const name = JSON.stringify({ type: 'ai-title', sessionId: id, aiTitle: 'Claude title' })
    await writeFile(transcriptPath, preview + '\n' + name + '\n')
    await refreshClaudeThreadTitle(sessions, record.id, backend)
    expect(record.title).toBe('Claude title')
    expect(record.autoTitleSource).toBe('agent')
  } finally {
    await rm(transcriptPath, { force: true })
    await rmdir(cwd)
  }
})
