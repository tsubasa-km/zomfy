import { expect, test } from 'bun:test'
import type * as acp from '@agentclientprotocol/sdk'
import { TURN_RECOVERY_META, type TurnEndMeta } from '@zomfy/protocol'
import { turnCutShort, turnReply } from './turn-transcript.ts'

const notice = (title: string, end?: TurnEndMeta) => ({ sessionUpdate: 'notice', severity: 'error', title, ...(end ? { _meta: { [TURN_RECOVERY_META.turnEnd]: end } } : {}) }) as acp.SessionUpdate

test('a turn its agent ended on a limit or an error is cut short, with what it said', () => {
  const end: TurnEndMeta = { reason: 'usage-limit', resetsAt: 5 }
  expect(turnCutShort([notice('a warning'), notice('Usage limit reached', end)])).toEqual({ end, why: 'Usage limit reached' })
  expect(turnCutShort([notice('API Error: 529', { reason: 'error' })])?.why).toBe('API Error: 529')
})

test('one that ran its course, or was stopped, is not', () => {
  expect(turnCutShort([notice('a warning')])).toBeNull()
  expect(turnCutShort([notice('Stopped', { reason: 'interrupted' })])).toBeNull()
})

const said = (text: string) => ({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } }) as acp.SessionUpdate
const read = { sessionUpdate: 'tool_call', toolCallId: 't', title: 'Read' } as acp.SessionUpdate

test("a turn's reply takes out every block that ends a reply; the last one written is its next steps", () => {
  const ask = { you: [], agent: [], ask: { text: 'Ship?', options: ['Yes', 'No'] } }
  expect(turnReply([said('Done.\n\n```next-steps\nask: Ship?\n'), said('options: [Yes, No]\n```'), read, said('The background build passed.')])).toEqual({
    text: 'Done.\n\nThe background build passed.',
    nextSteps: ask
  })
  expect(turnReply([said('A\n```next-steps\nyou: B\n```'), read, said('C\n```next-steps\nagent: D\n```')])).toEqual({ text: 'A\n\nC', nextSteps: { you: [], agent: ['D'] } })
})
