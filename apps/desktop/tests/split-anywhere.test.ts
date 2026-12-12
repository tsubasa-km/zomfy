import { describe, expect, test } from 'bun:test'
import { splitFactsOf } from '../src/components/native-chat/split-plan'
import { projectAgentForm, projectAgentPatch } from '@/components/sidebar/ProjectAgentSettings'
import type { HostedProject } from '@/session-store'

// docs/specs/split-work.md: the approval card reads where the parts merge and whether the folder
// becomes a git repository; Project Settings saves the split switch for every project and where a
// git project's new threads start.

const toolName = 'mcp__harness__split_work'
const parts = [
  { title: 'A', task: 'a', owns: ['a'] },
  { title: 'B', task: 'b', owns: ['b'] }
]

describe('splitFactsOf', () => {
  test('reads the branch the parts merge into, and a new repository with what it leaves out', () => {
    expect(splitFactsOf({ title: 'x', toolName, input: { parts, zomfySplitFacts: { mergeInto: 'main' } } })).toEqual({ mergeInto: 'main' })
    const fresh = { parts, zomfySplitFacts: { mergeInto: 'main', newRepository: { leftOut: ['data/big.bin', 3] } } }
    expect(splitFactsOf({ title: 'x', toolName, input: fresh })).toEqual({ mergeInto: 'main', newRepository: { leftOut: ['data/big.bin'] } })
  })

  test('is null without facts, for another tool, or with facts it cannot read', () => {
    expect(splitFactsOf({ title: 'x', toolName, input: { parts } })).toBeNull()
    expect(splitFactsOf({ title: 'x', toolName: 'mcp__harness__send_prompt', input: { parts, zomfySplitFacts: { mergeInto: 'main' } } })).toBeNull()
    expect(splitFactsOf({ title: 'x', toolName, input: { parts, zomfySplitFacts: { mergeInto: 3 } } })).toBeNull()
  })
})

describe('Project Settings for split work and new threads', () => {
  const project = (fields: Partial<HostedProject>) => ({ id: 'p', name: 'p', path: '/p', kind: 'folder', hostId: 'local', ...fields }) as HostedProject

  test('saves the split switch for a folder project too, and no thread placement for it', () => {
    const form = projectAgentForm(project({ agentSplitWork: false }))
    expect(form.agentSplitWork).toBe(false)
    const patch = projectAgentPatch(form, false)
    expect(patch.agentSplitWork).toBe(false)
    expect('newThreadWorktrees' in patch).toBe(false)
  })

  test('a git project made one by a split keeps new threads in its main checkout until switched', () => {
    const form = projectAgentForm(project({ kind: 'git', newThreadWorktrees: false }))
    expect(form.newThreadWorktrees).toBe(false)
    expect(projectAgentPatch({ ...form, newThreadWorktrees: true }, true).newThreadWorktrees).toBe(true)
    expect(projectAgentForm(project({ kind: 'git' })).newThreadWorktrees).toBe(true)
  })
})
