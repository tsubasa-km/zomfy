import { describe, expect, test } from 'bun:test'
import { agentStepsOf, normalizeWrapUp, personActionsOf, wrapUpCommand } from '@zomfy/protocol'
import { commandFence, parseRecap } from '../src/components/native-chat/next-steps.ts'
import { buildTranscript } from '../src/components/native-chat/native-chat-transcript-model.ts'
import type { ThreadItem } from '../src/session-store.ts'

const RECAP = `Fixed the parser.

### やったこと
- Changed [parser](src/parser.ts)

### 確認状況
- 確認済み：bun test passed
- 未確認：the preview

### ネクストステップ
1. 〔Claude〕Run the preview
2. 〔あなた〕Decide whether to ship
   before Friday
3. 〔田中さん〕Review the PR`

describe('parseRecap', () => {
  test('splits the lead, the folded sections and the tagged steps', () => {
    const parsed = parseRecap(RECAP)
    expect(parsed?.lead).toBe('Fixed the parser.')
    // The reply keeps what was done and checked; only the steps go to the card.
    expect(parsed?.body).toContain('### 確認状況')
    expect(parsed?.body).not.toContain('ネクストステップ')
    expect(parsed?.sections.map((s) => s.title)).toEqual(['やったこと', '確認状況'])
    expect(parsed?.sections[1]?.body).toContain('未確認：the preview')
    expect(parsed?.steps).toEqual([
      { owner: 'agent', text: 'Run the preview' },
      { owner: 'person', text: 'Decide whether to ship before Friday' },
      { owner: '田中さん', text: 'Review the PR' }
    ])
  })

  test('reads English headings, bold headings and untagged steps', () => {
    const parsed = parseRecap('Done.\n\n**What I did**\n- a\n\n**Next steps:**\n- [You] Try it\n- Write docs')
    expect(parsed?.sections.map((s) => s.title)).toEqual(['What I did'])
    expect(parsed?.steps).toEqual([
      { owner: 'person', text: 'Try it' },
      { owner: 'agent', text: 'Write docs' }
    ])
  })

  test('leaves a message alone when next steps are not its end, or are not a list', () => {
    expect(parseRecap('### ネクストステップ\n1. 〔Claude〕a\n\nMore prose after the list.')).toBeNull()
    expect(parseRecap('### Next steps\nJust a paragraph.')).toBeNull()
    expect(parseRecap('No recap here.\n1. a')).toBeNull()
    // A heading inside a code block is not one.
    expect(parseRecap('```\n### Next steps\n1. a\n```')).toBeNull()
  })

  test('an unknown section before next steps stays in the lead', () => {
    const parsed = parseRecap('## Plan\nText\n\n### Next steps\n1. 〔Claude〕Go')
    expect(parsed?.sections).toEqual([])
    expect(parsed?.lead).toBe('## Plan\nText')
  })
})

describe('normalizeWrapUp', () => {
  test('keeps what it can show and drops what it cannot', () => {
    expect(
      normalizeWrapUp({
        summary: ' Did it. ',
        steps: [{ owner: 'Claude', text: 'Next' }, { owner: 'person' }, 'Plain'],
        question: { text: 'Ship?', options: ['Yes', '', 'No', 'Later', 'Never', 'Extra'] }
      })
    ).toEqual({
      summary: 'Did it.',
      steps: [
        { owner: 'agent', text: 'Next' },
        { owner: 'agent', text: 'Plain' }
      ],
      question: { text: 'Ship?', options: ['Yes', 'No', 'Later', 'Never'] }
    })
    expect(normalizeWrapUp({ steps: [] })).toBeNull()
    expect(normalizeWrapUp(null)).toBeNull()
  })

  test("reads the person's actions first, then the agent's steps", () => {
    const card = normalizeWrapUp({ personActions: ['Update the app', ' '], agentSteps: ['Run the preview'] })
    expect(card).toEqual({
      summary: '',
      steps: [
        { owner: 'person', text: 'Update the app' },
        { owner: 'agent', text: 'Run the preview' }
      ]
    })
    expect(personActionsOf(card!)).toEqual([{ owner: 'person', text: 'Update the app' }])
    expect(agentStepsOf(card!)).toEqual([{ owner: 'agent', text: 'Run the preview' }])
  })

  test('person actions as objects carry their command; strings stay plain', () => {
    const card = normalizeWrapUp({
      personActions: [
        'Review the PR',
        { text: 'Open the report', command: { shell: 'PowerShell', code: '\r\nStart-Process "$env:TEMP\\r\\index.html"\r\n\r\n' } },
        { text: 'Release', command: { shell: 'bash', code: 'bun run release' } },
        { text: 'No code', command: { shell: 'bash', code: '  ' } },
        { text: '  ' }
      ]
    })!
    expect(personActionsOf(card)).toEqual([
      { owner: 'person', text: 'Review the PR' },
      { owner: 'person', text: 'Open the report', command: { shell: 'powershell', code: 'Start-Process "$env:TEMP\\r\\index.html"' } },
      { owner: 'person', text: 'Release', command: { shell: 'bash', code: 'bun run release' } },
      { owner: 'person', text: 'No code' }
    ])
  })

  test('a command without a shell is PowerShell, and one without text is named by its first line', () => {
    expect(wrapUpCommand({ code: 'Get-Date' })).toEqual({ shell: 'powershell', code: 'Get-Date' })
    expect(wrapUpCommand('Get-Date')).toEqual({ shell: 'powershell', code: 'Get-Date' })
    expect(wrapUpCommand({ shell: 'rm -rf /; x', code: 'ls' })).toEqual({ shell: 'powershell', code: 'ls' })
    expect(wrapUpCommand({ shell: 'cmd' })).toBeUndefined()
    expect(wrapUpCommand(null)).toBeUndefined()
    expect(personActionsOf(normalizeWrapUp({ personActions: [{ command: { code: '  cd app\n  bun test' } }] })!)).toEqual([
      { owner: 'person', text: 'cd app', command: { shell: 'powershell', code: '  cd app\n  bun test' } }
    ])
  })

  test('an empty personActions is a card saying nothing needs the person', () => {
    expect(normalizeWrapUp({ personActions: [] })).toEqual({ summary: '', steps: [] })
  })

  test("an older card's named owner is someone the person chases", () => {
    const card = normalizeWrapUp({ summary: 'Did it.', steps: [{ owner: '田中さん', text: 'Review' }, { owner: 'agent', text: 'Go' }] })!
    expect(personActionsOf(card)).toEqual([{ owner: '田中さん', text: 'Review' }])
    expect(agentStepsOf(card).map((s) => s.text)).toEqual(['Go'])
  })
})

const user = (text: string): ThreadItem => ({ kind: 'user', text })
const agent = (text: string): ThreadItem => ({ kind: 'agent', text })
const wrapUp = (input: unknown): ThreadItem => ({
  kind: 'tool',
  id: 'w',
  title: 'wrap_up',
  toolKind: 'other',
  status: 'completed',
  input,
  output: '',
  toolName: 'mcp__harness__wrap_up'
})
const card = { summary: 'Did it.', steps: [{ owner: 'person', text: 'Check' }] }

describe('buildTranscript next steps', () => {
  test('a wrap_up call becomes a card under the reply, not a tool line', () => {
    const { rows } = buildTranscript([user('go'), wrapUp(card), agent('All done.')], false, '')
    expect(rows.map((r) => r.kind)).toEqual(['user', 'agent', 'next-steps'])
    expect(rows[2]).toMatchObject({ kind: 'next-steps', card })
  })

  test('the card waits for the turn to end', () => {
    const { rows } = buildTranscript([user('go'), wrapUp(card), agent('All')], true, '')
    expect(rows.map((r) => r.kind)).toEqual(['user', 'agent'])
  })

  test('a recap reply becomes the card, with the reply kept and the next prompt noted', () => {
    const { rows } = buildTranscript([user('go'), agent('Working…'), agent(RECAP), user('Yes')], false, '')
    expect(rows.map((r) => r.kind)).toEqual(['user', 'agent', 'next-steps', 'user'])
    const row = rows[2]
    if (row?.kind !== 'next-steps') throw new Error('no card')
    expect(row.recap?.text).toBe(RECAP)
    expect(row.card.steps).toHaveLength(3)
    expect(row.followUp).toBe('Yes')
  })

  test('with both, the call supplies the card and the reply its folded recap', () => {
    const { rows } = buildTranscript([user('go'), wrapUp(card), agent(RECAP)], false, '')
    const row = rows.at(-1)
    if (row?.kind !== 'next-steps') throw new Error('no card')
    expect(row.card).toEqual(card)
    expect(row.recap?.parsed.sections).toHaveLength(2)
  })

  test('answer, then wrap_up, then a short line: the card ends the turn under the reply', () => {
    const { rows } = buildTranscript([user('go'), agent('The full answer.'), wrapUp(card), agent('Done.')], false, '')
    expect(rows.map((r) => r.kind)).toEqual(['user', 'agent', 'agent', 'next-steps'])
    expect(rows[1]).toMatchObject({ kind: 'agent', text: 'The full answer.' })
    expect(rows[3]).toMatchObject({ kind: 'next-steps', card })
  })

  test('answer, then wrap_up, and no text after it: the card sits under the answer', () => {
    const { rows } = buildTranscript([user('go'), agent('The full answer.'), wrapUp(card)], false, '')
    expect(rows.map((r) => r.kind)).toEqual(['user', 'agent', 'next-steps'])
  })

  test('a recap in the answer before wrap_up still folds into the card, the short line kept after it', () => {
    const { rows } = buildTranscript([user('go'), agent(RECAP), wrapUp(card), agent('Done.'), user('Next')], false, '')
    expect(rows.map((r) => r.kind)).toEqual(['user', 'next-steps', 'agent', 'user'])
    const row = rows[1]
    if (row?.kind !== 'next-steps') throw new Error('no card')
    expect(row.card).toEqual(card)
    expect(row.recap?.text).toBe(RECAP)
    expect(row.followUp).toBe('Next')
  })

  describe('wrap_up first, the answer after it', () => {
    const read = (id: string): ThreadItem => ({ kind: 'tool', id, title: 'Read', toolKind: 'read', status: 'completed', input: {}, output: '', toolName: 'Read' })
    const thought = (text: string): ThreadItem => ({ kind: 'thought', text })
    const ANSWER = 'The cause is in the daemon.\n\n```powershell\nbun test\n```'

    test('after work, the card sits under the answer written after wrap_up', () => {
      const items = [user('go'), read('r1'), thought('Done looking.'), wrapUp(card), agent(ANSWER)]
      const { rows } = buildTranscript(items, false, '')
      expect(rows.map((r) => r.kind)).toEqual(['user', 'tools', 'thought', 'agent', 'next-steps'])
      expect(rows[3]).toMatchObject({ kind: 'agent', text: ANSWER })
      expect(rows[4]).toMatchObject({ kind: 'next-steps', card })
    })

    test('a recap the answer ends with is found past wrap_up and folds into the card', () => {
      const { rows } = buildTranscript([user('go'), read('r1'), wrapUp(card), agent(RECAP), user('Next')], false, '')
      expect(rows.map((r) => r.kind)).toEqual(['user', 'tools', 'next-steps', 'user'])
      const row = rows[2]
      if (row?.kind !== 'next-steps') throw new Error('no card')
      expect(row.card).toEqual(card)
      expect(row.recap?.text).toBe(RECAP)
      expect(row.followUp).toBe('Next')
    })

    test('an answer streamed in parts after wrap_up keeps the card under its last part', () => {
      const { rows } = buildTranscript([user('go'), read('r1'), wrapUp(card), agent('Part one.'), agent('Part two.')], false, '')
      expect(rows.map((r) => r.kind)).toEqual(['user', 'tools', 'agent', 'agent', 'next-steps'])
    })

    test('a tool called after wrap_up hides a recap before it, and the card goes under the last reply', () => {
      const { rows } = buildTranscript([user('go'), wrapUp(card), agent(RECAP), read('r2'), agent('Checked again.')], false, '')
      expect(rows.map((r) => r.kind)).toEqual(['user', 'agent', 'tools', 'agent', 'next-steps'])
    })

    test('the card waits while the answer after wrap_up streams', () => {
      const { rows } = buildTranscript([user('go'), read('r1'), wrapUp(card), agent('The cause')], true, '')
      expect(rows.map((r) => r.kind)).toEqual(['user', 'tools', 'agent'])
    })
  })

  test('a recap before the turn’s last tool call is not the turn’s recap', () => {
    const tool: ThreadItem = { kind: 'tool', id: 't', title: 'Read', toolKind: 'read', status: 'completed', input: {}, output: '', toolName: 'Read' }
    const { rows } = buildTranscript([user('go'), agent(RECAP), tool, agent('More.')], false, '')
    expect(rows.map((r) => r.kind)).toEqual(['user', 'agent', 'tools', 'agent'])
  })

  test('a reply without a recap stays as it was', () => {
    const { rows } = buildTranscript([user('go'), agent('Just an answer.')], false, '')
    expect(rows.map((r) => r.kind)).toEqual(['user', 'agent'])
  })
})

describe('commandFence', () => {
  test('fences a command in its shell, longer than any backticks inside it', () => {
    expect(commandFence({ shell: 'powershell', code: 'Get-Date' })).toBe('```powershell\nGet-Date\n```')
    expect(commandFence({ shell: 'bash', code: 'echo ````x````' })).toBe('`````bash\necho ````x````\n`````')
  })
})
