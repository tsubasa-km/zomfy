import { describe, expect, test } from 'bun:test'
import { claudeTurn, interleavedTools } from './fixtures/session-updates'
import { applyUpdate, stepCounts, stepFollowUp, toolName, toolSummary, transcriptFrom, shownItems, type TranscriptItem } from './transcript'

describe('transcript reducer', () => {
  test('a recorded Claude turn becomes merged messages, one tool item, the latest plan and a notice', () => {
    expect(transcriptFrom(claudeTurn)).toEqual([
      { kind: 'user', id: 'user:0', text: 'Run the tests\nand fix what fails', messageId: 'm1' },
      { kind: 'thought', id: 'thought:1', text: 'I should run bun test first.' },
      { kind: 'agent', id: 'agent:2', text: "I'll run the tests." },
      {
        kind: 'tool',
        id: 'tool:toolu_1',
        toolCallId: 'toolu_1',
        title: 'bun test',
        toolKind: 'execute',
        status: 'completed',
        toolName: 'Bash',
        input: { command: 'bun test', description: 'Run the tests' },
        output: '28 pass\n0 fail'
      },
      {
        kind: 'plan',
        id: 'plan:4',
        entries: [
          { content: 'Run the tests', status: 'completed', priority: 'medium' },
          { content: 'Fix failures', status: 'completed', priority: 'medium' }
        ]
      },
      { kind: 'agent', id: 'agent:5', text: 'All tests pass.' },
      { kind: 'notice', id: 'notice:6', title: 'Worked for 3s', severity: 'info' }
    ])
  })

  test('tool updates fold into their own call, even out of order or without a start', () => {
    const items = transcriptFrom(interleavedTools)
    const tools = items.filter((i): i is Extract<TranscriptItem, { kind: 'tool' }> => i.kind === 'tool')
    expect(tools.map((t) => [t.toolCallId, t.status, t.output])).toEqual([
      ['a', 'failed', 'File not found'],
      ['b', 'completed', ''],
      ['c', 'completed', '']
    ])
    expect(tools[2]!.title).toBe('Read c.ts')
    expect(items.filter((i) => i.kind === 'user').map((i) => (i as { text: string }).text)).toEqual(['Edit both files', 'Thanks'])
    expect(items.at(-1)).toEqual({
      kind: 'notice',
      id: 'notice:5',
      title: 'Usage limit reached',
      description: 'Resets at 5pm',
      severity: 'error'
    })
  })

  test('two prompts in a row stay two bubbles', () => {
    const items = transcriptFrom([
      { sessionUpdate: 'user_message_chunk', messageId: 'x', content: { type: 'text', text: 'one' } },
      { sessionUpdate: 'user_message_chunk', messageId: 'y', content: { type: 'text', text: 'two' } }
    ])
    expect(items.map((i) => i.kind)).toEqual(['user', 'user'])
  })

  test('updates it does not show leave the items as they were', () => {
    const items = transcriptFrom(claudeTurn)
    expect(applyUpdate(items, { sessionUpdate: 'usage_update', used: 1, size: 2 })).toBe(items)
    expect(applyUpdate(items, { sessionUpdate: 'current_mode_update', currentModeId: 'plan' })).toBe(items)
    expect(applyUpdate(items, { sessionUpdate: 'agent_message_chunk', content: { type: 'image', data: '', mimeType: 'image/png' } })).toBe(items)
  })

  test('a collapsed tool line shows its command', () => {
    const [tool] = transcriptFrom([
      { sessionUpdate: 'tool_call', toolCallId: 't', title: 'Terminal', kind: 'execute', rawInput: { command: 'ls -la\necho hi' } }
    ])
    expect(toolSummary(tool as Extract<TranscriptItem, { kind: 'tool' }>)).toBe('Terminal: ls -la')
  })
})

describe('shownItems', () => {
  const user = (id: string): TranscriptItem => ({ kind: 'user', id, text: 'go' })
  const agent = (id: string, text: string): TranscriptItem => ({ kind: 'agent', id, text })
  const tool: TranscriptItem = { kind: 'tool', id: 't', toolCallId: 't', title: 'Read', toolKind: 'read', status: 'completed', input: null, output: '' }
  const BLOCK = '```next-steps\nyou: Update the app\n```'

  test("a block ending a turn's last reply is its card", () => {
    const shown = shownItems([user('u1'), agent('a1', `Done.\n\n${BLOCK}`), user('u2'), agent('a2', BLOCK)], false)
    expect(shown.map((item) => item.id)).toEqual(['u1', 'a1', 'next-steps:a1', 'u2', 'next-steps:a2'])
    expect(shown[1]).toMatchObject({ text: 'Done.' })
    expect(shown[2]).toMatchObject({ steps: { you: [{ text: 'Update the app' }] } })
  })

  test('a block ending an earlier reply of the turn is its card, under the last reply', () => {
    const items = [user('u1'), agent('a1', `A\n${BLOCK}`), tool, agent('a2', 'More.')]
    expect(shownItems(items, false).map((item) => [item.id, 'text' in item ? item.text : ''])).toEqual([
      ['u1', 'go'], ['a1', 'A'], ['steps:t', ''], ['a2', 'More.'], ['next-steps:a2', '']
    ])
  })

  test('a later block supersedes it; a block mid-reply stays text', () => {
    const later = '```next-steps\nagent: Watch CI\n```'
    const mid = `${BLOCK}\n\nMore.`
    const shown = shownItems([user('u1'), agent('a1', BLOCK), tool, agent('a2', `B\n${later}`), agent('a3', mid)], false)
    expect(shown.map((item) => item.id)).toEqual(['u1', 'steps:t', 'a2', 'a3', 'next-steps:a3'])
    expect(shown[3]).toMatchObject({ text: mid })
    expect(shown[4]).toMatchObject({ steps: { you: [], agent: ['Watch CI'] } })
  })

  test("the running turn hides an earlier reply's block with no card yet", () => {
    const items = [user('u1'), agent('a1', `A\n${BLOCK}`), tool, agent('a2', 'B')]
    expect(shownItems(items, true).map((item) => [item.id, 'text' in item ? item.text : ''])).toEqual([['u1', 'go'], ['a1', 'A'], ['t', ''], ['a2', 'B']])
  })

  test('the running turn hides it; earlier turns show theirs', () => {
    const items = [user('u1'), agent('a1', `A\n${BLOCK}`), user('u2'), agent('a2', 'B\n```next-st')]
    expect(shownItems(items, true).map((item) => [item.id, 'text' in item ? item.text : ''])).toEqual([['u1', 'go'], ['a1', 'A'], ['next-steps:a1', ''], ['u2', 'go'], ['a2', 'B']])
  })

  test("a finished turn's thinking and tool calls fold into one row where the first was; the running turn's do not", () => {
    const thought: TranscriptItem = { kind: 'thought', id: 'th', text: 'hmm' }
    const failed: TranscriptItem = { ...tool, id: 'f', toolCallId: 'f', status: 'failed' }
    const items = [user('u1'), thought, tool, agent('a1', 'Checking.'), failed, agent('a2', 'Done.'), user('u2'), thought, tool]
    const shown = shownItems(items, true)
    expect(shown.map((item) => item.id)).toEqual(['u1', 'steps:th', 'a1', 'a2', 'u2', 'th', 't'])
    const steps = shown[1]!
    expect(steps.kind === 'steps' && steps.items.map((s) => s.id)).toEqual(['th', 't', 'f'])
    expect(steps.kind === 'steps' && stepCounts(steps.items)).toEqual({ done: 1, failed: 1, stopped: 0, open: 0, thoughts: 1 })
    expect(stepCounts([{ ...tool, status: 'pending' }])).toEqual({ done: 0, failed: 0, stopped: 0, open: 1, thoughts: 0 })
  })
})

describe("a card's follow-up", () => {
  test("the prompt sent after a turn is its card's follow-up; the last card has none yet", () => {
    const items: TranscriptItem[] = [
      { kind: 'user', id: 'u1', text: 'go' },
      { kind: 'agent', id: 'a1', text: '```next-steps\nask: Ship it?\noptions: [Yes, No]\n```' },
      { kind: 'user', id: 'u2', text: 'Yes' },
      { kind: 'agent', id: 'a2', text: '```next-steps\nagent: Watch CI\n```' }
    ]
    const cards = shownItems(items, false).filter((item) => item.kind === 'next-steps')
    expect(cards.map((card) => card.kind === 'next-steps' && card.followUp)).toEqual(['Yes', undefined])
    expect(stepFollowUp('Watch CI', (key, vars) => key.replace('{step}', vars!.step!))).toBe('Please go ahead with this next step: Watch CI')
  })
})

describe('tool calls', () => {
  test('a call a stopped turn left open reads as stopped, not failed', () => {
    const items = transcriptFrom([
      { sessionUpdate: 'tool_call', toolCallId: 'c', title: 'Bash', kind: 'execute', status: 'in_progress' },
      { sessionUpdate: 'tool_call_update', toolCallId: 'c', status: 'failed', _meta: { 'harness/toolStopped': true } },
      { sessionUpdate: 'tool_call', toolCallId: 'd', title: 'Bash', kind: 'execute', status: 'in_progress' },
      { sessionUpdate: 'tool_call_update', toolCallId: 'd', status: 'failed' }
    ])
    expect(items.map((item) => (item.kind === 'tool' ? item.status : ''))).toEqual(['stopped', 'failed'])
  })

  test('a notice keeps the workflow run its chat started', () => {
    const [notice] = transcriptFrom([{ sessionUpdate: 'notice', title: 'Started Review', severity: 'info', _meta: { 'harness/workflowRun': 'run-1' } } as never])
    expect(notice).toMatchObject({ kind: 'notice', title: 'Started Review', runId: 'run-1' })
  })

  test("an MCP tool's wire name reads as server and tool", () => {
    expect(toolName('mcp__fastsh__run')).toBe('fastsh · run')
    expect(toolName('mcp__claude_ai_Notion__notion-search')).toBe('claude_ai_Notion · notion-search')
    expect(toolName('Bash')).toBe('Bash')
  })
})
