import { expect, test } from 'bun:test'
import type * as acp from '@agentclientprotocol/sdk'
import { TURN_RECOVERY_META, type TurnEndMeta } from '@zomfy/protocol'
import { turnCutShort } from './turn-transcript.ts'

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
