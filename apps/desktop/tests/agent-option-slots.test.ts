import { describe, expect, test } from 'bun:test'
import type { ChatAgentOption } from '@zomfy/protocol'
import { agentOptionSlots, agentPickerLabels } from '../src/components/native-chat/NativeChatAgentOptionPickers.tsx'

// docs/specs/codex-fast-mode.md

const option = (patch: Partial<ChatAgentOption>): ChatAgentOption => ({
  id: 'x',
  name: 'X',
  category: null,
  currentValue: 'on',
  choices: [{ value: 'on', name: 'On', description: null }],
  ...patch
})

describe('agent option slots', () => {
  test("Codex's Fast mode sits with model and effort, not among the others", () => {
    const model = option({ id: 'harness/model', category: 'model' })
    const effort = option({ id: 'reasoning_effort', category: 'thought_level' })
    const speed = option({ id: 'fast-mode', category: 'speed', name: 'Fast mode' })
    const mode = option({ id: 'mode', category: 'mode' })
    const slots = agentOptionSlots([model, effort, speed, mode])
    expect(slots.speed).toBe(speed)
    expect(slots.others).toEqual([])
  })

  test('the trigger detail names Fast while it is on', () => {
    const model = option({ id: 'harness/model', category: 'model' })
    const speed = option({ id: 'fast-mode', category: 'speed', name: 'Fast mode' })
    expect(agentPickerLabels([model, speed], false)).toMatchObject({ fastOn: true, detail: 'Fast' })
    expect(agentPickerLabels([model, { ...speed, currentValue: 'off' }], false)).toMatchObject({ fastOn: false, detail: null })
  })

  test('without a model there is no speed slot', () => {
    const speed = option({ id: 'fast-mode', category: 'speed' })
    const slots = agentOptionSlots([speed])
    expect(slots.speed).toBeNull()
    expect(slots.others).toEqual([speed])
  })
})
