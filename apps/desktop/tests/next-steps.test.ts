import { describe, expect, test } from 'bun:test'
import { commandFence } from '../src/components/native-chat/command-fence.ts'
import { buildTranscript, createTranscriptBuilder, type TranscriptRowModel } from '../src/components/native-chat/native-chat-transcript-model.ts'
import { rowFindText } from '../src/components/native-chat/use-native-chat-find.ts'
import { replyForAgents } from '../src/lib/reply-text.ts'
import type { ThreadItem } from '@/features/threads'

const user = (text: string): ThreadItem => ({ kind: 'user', text })
const agent = (text: string): ThreadItem => ({ kind: 'agent', text })
const thought = (text: string): ThreadItem => ({ kind: 'thought', text })
const tool = (id: string, name = 'Read'): ThreadItem => ({ kind: 'tool', id, title: name, toolKind: 'read', status: 'completed', input: {}, output: '', toolName: name })
const BLOCK = '```next-steps\nyou:\n  - Check it\nask: Ship?\noptions: [Yes, No]\n```'
const CARD = { you: [{ text: 'Check it' }], agent: [], ask: { text: 'Ship?', options: ['Yes', 'No'] } }
const kinds = (rows: readonly TranscriptRowModel[]) => rows.map((r) => r.kind)

describe('a finished turn', () => {
  test('the block that ends its last reply is the card under that reply', () => {
    const { rows } = buildTranscript([user('go'), tool('r1'), agent(`All done.\n\n${BLOCK}\n`)], false, '')
    expect(rows.slice(2)).toEqual([{ kind: 'agent', text: 'All done.' }, { kind: 'next-steps', card: CARD }])
    expect(rows.map(rowFindText).join('')).not.toContain('next-steps')
  })

  test('the next prompt is noted on the card', () => {
    const { rows } = buildTranscript([user('go'), agent(`Done.\n\n${BLOCK}`), user('Yes')], false, '')
    expect(kinds(rows)).toEqual(['user', 'agent', 'next-steps', 'user'])
    expect(rows[2]).toMatchObject({ followUp: 'Yes' })
  })

  test('a reply that is only the block leaves only the card', () => {
    const { rows } = buildTranscript([user('go'), agent('The answer.'), tool('r1'), agent(BLOCK)], false, '')
    expect(kinds(rows)).toEqual(['user', 'agent', 'tools', 'next-steps'])
  })

  test('of several replies only the last one counts', () => {
    const early = buildTranscript([user('go'), agent(BLOCK), tool('r1'), agent('More.')], false, '').rows
    expect(kinds(early)).toEqual(['user', 'agent', 'tools', 'agent'])
    expect(early[1]).toEqual({ kind: 'agent', text: BLOCK })
    // Work after it does not make it less the last reply.
    const late = buildTranscript([user('go'), agent(`A\n${BLOCK}`), tool('r1'), thought('hm')], false, '').rows
    expect(kinds(late)).toEqual(['user', 'agent', 'next-steps', 'tools', 'thought'])
  })

  test('a block in the middle, or one that cannot be read, stays text', () => {
    for (const reply of [`${BLOCK}\n\nMore.`, '```next-steps\nwhat: ever\n```', 'Just an answer.']) {
      expect(buildTranscript([user('go'), agent(reply)], false, '').rows[1]).toEqual({ kind: 'agent', text: reply })
    }
  })

  test('an empty block is dropped', () => {
    expect(buildTranscript([user('go'), agent('A\n```next-steps\n```')], false, '').rows.slice(1)).toEqual([{ kind: 'agent', text: 'A' }])
  })

  test('the old ways are ordinary rows', () => {
    const recap = 'Done.\n\n### Next steps\n1. Review'
    const { rows } = buildTranscript([user('go'), tool('w', 'mcp__harness__wrap_up'), agent(recap)], false, '')
    expect(kinds(rows)).toEqual(['user', 'tools', 'agent'])
    expect(rows[2]).toEqual({ kind: 'agent', text: recap })
  })
})

describe('a running turn', () => {
  test('hides the block as it streams, then shows the card', () => {
    const build = createTranscriptBuilder()
    const reply = `All done.\n\n${BLOCK}`
    const prompt = user('go')
    for (let end = reply.indexOf('`'); end <= reply.length; end += 1) {
      expect(build([prompt, agent(reply.slice(0, end))], true, '').rows.slice(1).map((r) => r.kind === 'agent' && r.text.trimEnd())).toEqual(['All done.'])
    }
    expect(kinds(build([prompt, agent(reply)], false, '').rows)).toEqual(['user', 'agent', 'next-steps'])
  })

  test('keeps the cards of the turns before it', () => {
    const items = [user('go'), agent(`A\n${BLOCK}`), user('on'), agent('B')]
    expect(kinds(buildTranscript(items, true, '').rows)).toEqual(['user', 'agent', 'next-steps', 'user', 'agent'])
  })

  test('a reply with nothing but the coming block has no row yet', () => {
    expect(kinds(buildTranscript([user('go'), tool('r1'), agent('```next-st')], true, '').rows)).toEqual(['user', 'tools'])
  })
})

describe('replyForAgents', () => {
  test("tells a turn's next steps in a line, and leaves earlier replies alone", () => {
    const items = [user('go'), agent(BLOCK), tool('r1'), agent(`A\n\n${BLOCK}`), user('Yes')]
    expect(replyForAgents(items, 1)).toBe(BLOCK)
    expect(replyForAgents(items, 3)).toBe('A\n\nNext steps: for the person: Check it. asks: Ship? (Yes / No)')
    expect(replyForAgents(items, 0)).toBe('')
  })
})

describe('commandFence', () => {
  test('fences a command in its shell, longer than any backticks inside it', () => {
    expect(commandFence({ shell: 'powershell', code: 'Get-Date' })).toBe('```powershell\nGet-Date\n```')
    expect(commandFence({ shell: 'bash', code: 'echo ````x````' })).toBe('`````bash\necho ````x````\n`````')
  })
})
