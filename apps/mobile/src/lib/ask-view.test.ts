import { describe, expect, test } from 'bun:test'
import { answersOnTap, orderedOptions, planOf, splitViewOf } from './ask-view'

const options = [
  { optionId: 'no', name: 'Deny', kind: 'reject_once' as const },
  { optionId: 'yes', name: 'Allow', kind: 'allow_once' as const },
  { optionId: 'always', name: 'Always allow', kind: 'allow_always' as const }
]

describe('ask view', () => {
  test('allow comes first, unless the asker leads with the refusal', () => {
    expect(orderedOptions({ options }).map((o) => o.optionId)).toEqual(['yes', 'always', 'no'])
    expect(orderedOptions({ options, rejectFirst: true }).map((o) => o.optionId)).toEqual(['no', 'yes', 'always'])
  })

  test("a split's goal, parts and where it merges; other asks have none", () => {
    const input = {
      goal: ' Build both ',
      parts: [{ title: 'API', task: 'Add\n the  route', owns: ['src/api', 3] }, 'junk', { task: 'Docs', owns: [] }],
      zomfySplitFacts: { mergeInto: 'feat/x', newRepository: { leftOut: ['big.bin'] } }
    }
    expect(splitViewOf({ toolName: 'mcp__harness__split_work', input })).toEqual({
      goal: 'Build both',
      parts: [
        { title: 'API', task: 'Add the route', owns: ['src/api'] },
        { title: null, task: 'Docs', owns: [] }
      ],
      facts: { mergeInto: 'feat/x', newRepository: { leftOut: ['big.bin'] } }
    })
    expect(splitViewOf({ toolName: 'mcp__harness__split_work', input: { parts: [] } })).toBeNull()
    expect(splitViewOf({ toolName: 'Write', input })).toBeNull()
    expect(splitViewOf({ toolName: 'mcp__harness__split_work', input: { parts: [{ task: 't', owns: [] }] } })?.facts).toBeNull()
  })

  test('a plan to start, and which questions answer on a tap', () => {
    expect(planOf({ plan: '# Plan\n- a' })).toBe('# Plan\n- a')
    expect(planOf({ plan: '  ' })).toBeNull()
    expect(planOf(null)).toBeNull()
    const q = { question: 'Ship?', options: [], multiSelect: false }
    expect(answersOnTap([q])).toBe(true)
    expect(answersOnTap([{ ...q, multiSelect: true }])).toBe(false)
    expect(answersOnTap([q, q])).toBe(false)
  })
})
