import { describe, expect, test } from 'bun:test'
import type { ChatMcpServer } from '@zomfy/protocol'
import { parseChatMentions, runMentionText, workflowMentionText } from '../src/lib/chat-mentions.ts'
import { matchMentions, type MentionRun } from '../src/components/native-chat/composer-menu-items.ts'

// docs/specs/workflows-in-chat.md

const RUN = '019997f1-7895-48c8-a185-8fca7f58773c'

describe('workflow and run mentions', () => {
  test('are written as one word with a space after it', () => {
    expect(workflowMentionText('移植ループ: 共通 #1', 'wf-1')).toBe('@workflow:移植ループ:%20共通%20%231#wf-1 ')
    expect(runMentionText('Lane D', RUN)).toBe(`@run:Lane%20D#${RUN} `)
  })

  test('read back as chips naming the workflow, with the id to open', () => {
    const text = `See ${workflowMentionText('移植ループ: 共通 #1', 'wf-1')}and ${runMentionText('Lane D', RUN)}`
    expect(parseChatMentions(text, { sent: true }).map((m) => [m.kind, m.label, m.sourceId])).toEqual([
      ['workflow', '移植ループ: 共通 #1', 'wf-1'],
      ['run', 'Lane D', RUN]
    ])
  })

  test('@file: names a file from the chat folder', () => {
    expect(parseChatMentions('open @file:src/app%20x.ts', { sent: true }).map((m) => [m.kind, m.path, m.label])).toEqual([
      ['file', 'src/app x.ts', 'app x.ts']
    ])
  })

  test("an agent's reply draws only mentions with a prefix", () => {
    const reply = `Install @types/node, then stop @run:Lane%20D#${RUN} and see @project:acp`
    expect(parseChatMentions(reply, { sent: true, agent: true }).map((m) => m.kind)).toEqual(['run', 'project'])
    expect(parseChatMentions(reply, { sent: true }).map((m) => m.kind)).toEqual(['file', 'run', 'project'])
  })
})

describe('the @ menu with workflows and runs', () => {
  const files = ['src/lane.ts', 'docs/common.md']
  const servers: ChatMcpServer[] = []
  const workflows = [{ id: 'wf-1', name: '移植ループ: 共通' }, { id: 'wf-2', name: 'Lane D' }]
  const runs: MentionRun[] = [
    { id: 'old', workflowName: 'Lane D', status: 'done', step: null, createdAt: 3 },
    { id: 'waits', workflowName: '移植ループ: 共通', status: 'waiting', step: 'Ask', createdAt: 1 },
    { id: 'runs', workflowName: 'Lane D', status: 'running', step: 'Implement', createdAt: 2 }
  ]
  const ids = (rows: ReturnType<typeof matchMentions>) =>
    rows.map((r) => (r.kind === 'file' ? r.path : r.kind === 'workflow' ? `wf:${r.workflow.id}` : r.kind === 'run' ? `run:${r.run.id}` : r.server.name))

  test('with nothing typed: files, then workflows, then runs live first', () => {
    expect(ids(matchMentions(files, servers, '', workflows, runs))).toEqual([
      'src/lane.ts',
      'docs/common.md',
      'wf:wf-1',
      'wf:wf-2',
      'run:runs',
      'run:waits',
      'run:old'
    ])
  })

  test('a query puts names that start with it before files', () => {
    expect(ids(matchMentions(files, servers, 'lane', workflows, runs))).toEqual(['wf:wf-2', 'run:runs', 'run:old', 'src/lane.ts'])
  })

  test('@workflow: and @run: list only their kind', () => {
    expect(ids(matchMentions(files, servers, 'workflow:', workflows, runs))).toEqual(['wf:wf-1', 'wf:wf-2'])
    expect(ids(matchMentions(files, servers, 'run:共通', workflows, runs))).toEqual(['run:waits'])
  })
})
