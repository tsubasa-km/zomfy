import { expect, test } from 'bun:test'
import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CHAT_AGENT_IDS, DEFAULT_HOST_SETTINGS, NEW_CHAT_TITLE, type ChatAgentId, type HostSettings, type ThreadTitleSummarizer } from '@zomfy/protocol'
import { SessionRegistry, type SessionRecord } from './session-registry.ts'
import {
  adoptAgentTitle,
  cleanThreadTitle,
  isAutoTitled,
  messageLanguage,
  pickSummarizer,
  promptTitle,
  refreshClaudeThreadTitle,
  summarizeThreadTitle,
  summaryPrompt,
  type TitleSummarizer
} from './thread-title.ts'

function thread(agent: ChatAgentId = 'codex', title = 'First message') {
  const record: SessionRecord = {
    id: 'thread', workspaceId: 'workspace', projectId: null, cwd: '/work', title,
    status: 'idle', createdAt: 0, turnStartedAt: null, claudeSessionId: null,
    options: { model: null, permissionMode: 'default', effort: null },
    agent, autoTitle: title, autoTitleSource: 'prompt'
  }
  const sessions = new SessionRegistry({ projectIdOf: () => null })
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


/** A summarizer that records what it was sent and answers with `answer`. */
function fake(
  answer: string | ((prompt: string, signal: AbortSignal) => string | Promise<string>),
  id: ThreadTitleSummarizer = 'claude',
  available = true
) {
  const sent: string[] = []
  const summarizer: TitleSummarizer = {
    id,
    available: async () => available,
    summarize: async (prompt, signal) => {
      sent.push(prompt)
      return typeof answer === 'string' ? answer : answer(prompt, signal)
    }
  }
  return { summarizer, sent }
}

const on = (summarizer?: ThreadTitleSummarizer) => async (): Promise<HostSettings> => ({
  ...DEFAULT_HOST_SETTINGS, summarizeThreadTitles: true, ...(summarizer ? { threadTitleSummarizer: summarizer } : {})
})
const off = async (): Promise<HostSettings> => ({ ...DEFAULT_HOST_SETTINGS })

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

test('with the switch on, every agent\'s thread gets one summary that replaces the first-prompt title', async () => {
  for (const agent of CHAT_AGENT_IDS) {
    const { sessions, record } = thread(agent)
    const { summarizer, sent } = fake('Fix the login redirect')
    await summarizeThreadTitle(sessions, record.id, { message: 'First message' }, on(), [summarizer])
    expect(sent).toHaveLength(1)
    expect(record.title).toBe('Fix the login redirect')
    expect(record.autoTitleSource).toBe('summary')
    // At most once: a thread already on its summary gets no second request.
    await summarizeThreadTitle(sessions, record.id, { message: 'First message' }, on(), [summarizer])
    expect(sent).toHaveLength(1)
  }
})

test('with the switch off, no request is made and the first-prompt title stays', async () => {
  const { sessions, record } = thread('claude')
  const { summarizer, sent } = fake('Summary')
  await summarizeThreadTitle(sessions, record.id, { message: 'First message' }, off, [summarizer])
  expect(sent).toHaveLength(0)
  expect(record.title).toBe('First message')
  expect(record.autoTitleSource).toBe('prompt')
})

test('a summary replaces an agent title, before or during the request, and no later agent title replaces it', async () => {
  const { sessions, record } = thread('claude')
  adoptAgentTitle(sessions, record.id, 'English agent title')
  let abortedByAgentTitle = true
  const { summarizer } = fake((_, signal) => {
    adoptAgentTitle(sessions, record.id, 'Another agent title')
    abortedByAgentTitle = signal.aborted
    return 'ログインのリダイレクトを直す'
  })
  await summarizeThreadTitle(sessions, record.id, { message: 'ログイン後のリダイレクトが壊れている' }, on(), [summarizer])
  expect(abortedByAgentTitle).toBe(false)
  expect(record.title).toBe('ログインのリダイレクトを直す')
  adoptAgentTitle(sessions, record.id, 'Later agent title')
  expect(record.title).toBe('ログインのリダイレクトを直す')
  expect(record.autoTitleSource).toBe('summary')
})

test('a rename during the request cancels it and keeps the person\'s title, even one equal to the prompt', async () => {
  const { sessions, record } = thread()
  let aborted = false
  const { summarizer } = fake((_, signal) => {
    rename(sessions, record.id, 'First message')
    aborted = signal.aborted
    return 'Summary'
  })
  await summarizeThreadTitle(sessions, record.id, { message: 'First message' }, on(), [summarizer])
  expect(aborted).toBe(true)
  expect(record.title).toBe('First message')
  expect(isAutoTitled(record)).toBe(false)
})

test('the thread going away during the request cancels it', async () => {
  const { sessions, record } = thread()
  const get = sessions.get
  let aborted = false
  const { summarizer } = fake((_, signal) => {
    sessions.get = () => undefined
    sessions.update(record.id, {})
    aborted = signal.aborted
    return 'Summary'
  })
  await summarizeThreadTitle(sessions, record.id, { message: 'First message' }, on(), [summarizer])
  sessions.get = get
  expect(aborted).toBe(true)
  expect(record.title).toBe('First message')
})

test('turning the switch off during the request drops the result', async () => {
  const { sessions, record } = thread()
  let enabled = true
  const { summarizer } = fake(() => {
    enabled = false
    return 'Summary'
  })
  await summarizeThreadTitle(sessions, record.id, { message: 'First message' }, () => (enabled ? on() : off)(), [summarizer])
  expect(record.title).toBe('First message')
})

test('a renamed or New thread gets no summary; errors and unusable answers keep the title', async () => {
  for (const setup of [
    (r: SessionRecord) => Object.assign(r, { title: 'Renamed', autoTitle: null, autoTitleSource: null }),
    (r: SessionRecord) => Object.assign(r, { title: NEW_CHAT_TITLE, autoTitle: null, autoTitleSource: null })
  ]) {
    const { sessions, record } = thread()
    setup(record)
    const { summarizer, sent } = fake('Summary')
    await summarizeThreadTitle(sessions, record.id, { message: 'First message' }, on(), [summarizer])
    expect(sent).toHaveLength(0)
  }
  const answers: Array<() => string> = [() => { throw new Error('signed out') }, () => 'Line one\nLine two', () => '  ']
  for (const answer of answers) {
    const { sessions, record } = thread()
    await summarizeThreadTitle(sessions, record.id, { message: 'First message' }, on(), [fake(answer).summarizer])
    expect(record.title).toBe('First message')
  }
})

test('the host picks one summarizer: the one named, else Claude when found, else Codex, never a swap', async () => {
  const claudeMissing = fake('', 'claude', false).summarizer
  const claude = fake('', 'claude').summarizer
  const codex = fake('', 'codex').summarizer
  expect(await pickSummarizer({ summarizeThreadTitles: true }, [claude, codex])).toBe(claude)
  expect(await pickSummarizer({ summarizeThreadTitles: true }, [claudeMissing, codex])).toBe(codex)
  expect(await pickSummarizer({ summarizeThreadTitles: true, threadTitleSummarizer: 'claude' }, [claudeMissing, codex])).toBeNull()
  expect(await pickSummarizer({ summarizeThreadTitles: true, threadTitleSummarizer: 'codex' }, [claude, codex])).toBe(codex)
  expect(await pickSummarizer({ summarizeThreadTitles: false, threadTitleSummarizer: 'codex' }, [claude, codex])).toBeNull()
  const failing: TitleSummarizer = { id: 'claude', available: () => Promise.reject(new Error('bad config')), summarize: async () => '' }
  expect(await pickSummarizer({ summarizeThreadTitles: true }, [failing, codex])).toBe(codex)
  // The chosen summarizer writes every agent's summary.
  const { sessions, record } = thread('gemini')
  const named = fake('From Codex', 'codex')
  await summarizeThreadTitle(sessions, record.id, { message: 'First message' }, on('codex'), [fake('From Claude').summarizer, named.summarizer])
  expect(record.title).toBe('From Codex')
})

test('the request sends at most 4000 characters, and the start of the reply only after a short message', async () => {
  const long = summaryPrompt('a'.repeat(10_000), 'REPLY')
  expect(long).toContain('a'.repeat(4000))
  expect(long).not.toContain('a'.repeat(4001))
  expect(long).not.toContain('REPLY')
  expect(summaryPrompt('a'.repeat(300), 'REPLY')).not.toContain('REPLY')
  const short = summaryPrompt('Help', 'b'.repeat(5000))
  expect(short).toContain('<reply>\n' + 'b'.repeat(1000) + '\n</reply>')
  expect(short).not.toContain('b'.repeat(1001))
  const { sessions, record } = thread()
  const { summarizer, sent } = fake('Summary')
  await summarizeThreadTitle(sessions, record.id, { message: 'Hi', reply: async () => 'The reply' }, on(), [summarizer])
  expect(sent[0]).toContain('<reply>\nThe reply\n</reply>')
})

test('the instructions name the language of the person\'s message, not of the reply', () => {
  expect(messageLanguage('ログインを直して')).toBe('Japanese')
  expect(messageLanguage('로그인 수정')).toBe('Korean')
  expect(messageLanguage('Fix the login')).toBeNull()
  expect(summaryPrompt('ログインを直して', 'Sure, I will fix the login.')).toContain('Write it in Japanese')
  const english = summaryPrompt('Fix the login', 'ログインを直します')
  expect(english).not.toContain('Japanese')
  expect(english).toContain("the language of the person's message")
  expect(english).toContain('about 30 characters')
})

test('a summary is cleaned to one short line without labels, quotes or a closing full stop', () => {
  expect(cleanThreadTitle('Title: "Fix the login redirect."')).toBe('Fix the login redirect')
  expect(cleanThreadTitle('「ログインの修正」。')).toBe('ログインの修正')
  expect(cleanThreadTitle('タイトル：ビルドが遅い理由?')).toBe('ビルドが遅い理由?')
  expect(cleanThreadTitle('**Bold title**')).toBe('Bold title')
  expect(cleanThreadTitle('x'.repeat(80))).toBe('x'.repeat(60))
  expect(cleanThreadTitle('One\nTwo')).toBe('')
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

// docs/specs/mention-sigils.md: a title never shows a mention's link.
test('titles and the summarizer read mentions as their sigil and label', () => {
  const message = 'Compare [main](zomfy://branch/main) using [drawio](zomfy://skill/drawio) on [app.ts](zomfy://file/src/app.ts)'
  expect(promptTitle('Fix [main](zomfy://branch/main) with [drawio](zomfy://skill/drawio)')).toBe('Fix #main with $drawio')
  const prompt = summaryPrompt(message, 'See [Fix cart](zomfy://thread/t-1).')
  expect(prompt).toContain('Compare #main using $drawio on @src/app.ts')
  expect(prompt).toContain('See #Fix cart.')
  expect(prompt).not.toContain('zomfy://')
  expect(cleanThreadTitle('Review [main](zomfy://branch/main)')).toBe('Review #main')
})
