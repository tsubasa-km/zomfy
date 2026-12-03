import { describe, expect, test } from 'bun:test'
import { parseChatMentions, runMentionText, workflowMentionText } from '../src/lib/chat-mentions.ts'

// docs/specs/workflows-in-chat.md (written in mention-sigils.md's canonical form)

const RUN = '019997f1-7895-48c8-a185-8fca7f58773c'

describe('workflow and run mentions', () => {
  test('are written as their link with a space after it', () => {
    expect(workflowMentionText('移植ループ: 共通 #1', 'wf-1')).toBe('[移植ループ: 共通 #1](zomfy://workflow/wf-1) ')
    expect(runMentionText('Lane D', RUN)).toBe(`[Lane D](zomfy://run/${RUN}) `)
  })

  test('read back as chips naming the workflow, with the id to open', () => {
    const text = `See ${workflowMentionText('移植ループ: 共通 #1', 'wf-1')}and ${runMentionText('Lane D', RUN)}`
    expect(parseChatMentions(text, { sent: true }).map((m) => [m.kind, m.label, m.sourceId])).toEqual([
      ['workflow', '移植ループ: 共通 #1', 'wf-1'],
      ['run', 'Lane D', RUN]
    ])
  })

  test('the older tokens still read as chips', () => {
    expect(parseChatMentions(`see @workflow:A%20b#wf-1 and @run:Lane%20D#${RUN} and @file:src/app%20x.ts`, { sent: true }).map((m) => [m.kind, m.label])).toEqual([
      ['workflow', 'A b'],
      ['run', 'Lane D'],
      ['file', 'app x.ts']
    ])
  })

  test("an agent's reply draws links and prefixed tokens, not a bare @word", () => {
    const reply = `Install @types/node, then stop [Lane D](zomfy://run/${RUN}) and see @project:acp`
    expect(parseChatMentions(reply, { sent: true, agent: true }).map((m) => m.kind)).toEqual(['run', 'project'])
    expect(parseChatMentions(reply, { sent: true }).map((m) => m.kind)).toEqual(['file', 'run', 'project'])
  })
})
