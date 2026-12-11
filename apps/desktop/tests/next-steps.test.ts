import { describe, expect, test } from 'bun:test'
import { commandFence } from '../src/components/native-chat/command-fence.ts'
import { buildTranscript, createTranscriptBuilder, type TranscriptRowModel } from '../src/components/native-chat/native-chat-transcript-model.ts'
import { rowFindText } from '../src/components/native-chat/use-native-chat-find.ts'
import { lastReplyForAgents, replyForAgents } from '../src/lib/reply-text.ts'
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

  test('a block ending an earlier reply is the card, under the last reply', () => {
    const rows = buildTranscript([user('go'), agent(`A\n\n${BLOCK}`), tool('r1'), agent('More.'), user('Yes')], false, '').rows
    expect(rows).toEqual([
      { kind: 'user', item: { kind: 'user', text: 'go' } },
      { kind: 'agent', text: 'A' },
      expect.objectContaining({ kind: 'tools' }),
      { kind: 'agent', text: 'More.' },
      { kind: 'next-steps', card: CARD, followUp: 'Yes' },
      { kind: 'user', item: { kind: 'user', text: 'Yes' } }
    ])
    // A reply that was only its block leaves no row.
    expect(kinds(buildTranscript([user('go'), agent(BLOCK), tool('r1'), agent('More.')], false, '').rows)).toEqual(['user', 'tools', 'agent', 'next-steps'])
    // Work after the last reply does not move the card from under it.
    const late = buildTranscript([user('go'), agent(`A\n${BLOCK}`), tool('r1'), thought('hm')], false, '').rows
    expect(kinds(late)).toEqual(['user', 'agent', 'next-steps', 'tools', 'thought'])
  })

  test('a later block supersedes an earlier one', () => {
    const later = '```next-steps\nagent: Watch CI\n```'
    const rows = buildTranscript([user('go'), agent(`A\n${BLOCK}`), tool('r1'), agent(`B\n${later}`), tool('r2'), agent('C')], false, '').rows
    expect(rows.filter((r) => r.kind === 'agent' || r.kind === 'next-steps')).toEqual([
      { kind: 'agent', text: 'A' },
      { kind: 'agent', text: 'B' },
      { kind: 'agent', text: 'C' },
      { kind: 'next-steps', card: { you: [], agent: ['Watch CI'] } }
    ])
  })

  test("a block in the middle of an earlier reply stays text, and the turn's card still shows", () => {
    const mid = `${BLOCK}\n\nMore.`
    const rows = buildTranscript([user('go'), agent(mid), tool('r1'), agent(`B\n${BLOCK}`)], false, '').rows
    expect(rows.slice(1).map((r) => (r.kind === 'agent' ? r.text : r.kind))).toEqual([mid, 'tools', 'B', 'next-steps'])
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

  test("hides an earlier reply's block, and shows its card once the turn ends", () => {
    const build = createTranscriptBuilder()
    const items = [user('go'), agent(`A\n\n${BLOCK}`), tool('r1'), agent('Background result in.')]
    const running = build(items, true, '').rows
    expect(running.slice(1).map((r) => (r.kind === 'agent' ? r.text : r.kind))).toEqual(['A', 'tools', 'Background result in.'])
    expect(build(items.slice(0, 3), true, '').rows.slice(1).map((r) => (r.kind === 'agent' ? r.text : r.kind))).toEqual(['A', 'tools'])
    expect(kinds(build(items, false, '').rows)).toEqual(['user', 'agent', 'tools', 'agent', 'next-steps'])
  })

  test('a reply with nothing but the coming block has no row yet', () => {
    expect(kinds(buildTranscript([user('go'), tool('r1'), agent('```next-st')], true, '').rows)).toEqual(['user', 'tools'])
  })
})

describe('replyForAgents', () => {
  test("tells a turn's last block in a line after its last reply, and takes every ending block out", () => {
    const line = 'Next steps: for the person: Check it. asks: Ship? (Yes / No)'
    const items = [user('go'), agent(`A\n\n${BLOCK}`), tool('r1'), agent('B'), user('Yes'), agent(`${BLOCK}\n\nMid.`)]
    expect(replyForAgents(items, 1)).toBe('A')
    expect(replyForAgents(items, 3)).toBe(`B\n\n${line}`)
    expect(replyForAgents(items, 5)).toBe(`${BLOCK}\n\nMid.`)
    expect(replyForAgents(items, 0)).toBe('')
    expect(lastReplyForAgents(items.slice(0, 5))).toBe(`B\n\n${line}`)
    expect(lastReplyForAgents([user('go')])).toBeNull()
  })
})

describe('commandFence', () => {
  test('fences a command in its shell, longer than any backticks inside it', () => {
    expect(commandFence({ shell: 'powershell', code: 'Get-Date' })).toBe('```powershell\nGet-Date\n```')
    expect(commandFence({ shell: 'bash', code: 'echo ````x````' })).toBe('`````bash\necho ````x````\n`````')
  })
})
