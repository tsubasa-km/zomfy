import { describe, expect, test } from 'bun:test'
import type { ChatAgentOption, ChatModel, SessionInfo } from '@zomfy/protocol'
import { agentLetter, agentSlots, chipText, currentPermission, permissionModes } from './chat-options'
import { createTranslator } from './i18n'

const en = createTranslator('en')

const models: ChatModel[] = [
  { value: 'default', displayName: 'Default (Opus)', description: '', efforts: ['high'], supportsAutoMode: true },
  { value: 'haiku', displayName: 'Haiku', description: '', efforts: [], supportsAutoMode: false }
]

const claude = (extra: Partial<SessionInfo> = {}): Pick<SessionInfo, 'agent' | 'options' | 'agentState' | 'defaultEffort'> => ({
  agent: 'claude',
  options: { model: null, permissionMode: 'default', effort: null },
  ...extra
})

const option = (id: string, category: string, currentValue: string, choices: [string, string][]): ChatAgentOption => ({
  id,
  name: id,
  category,
  currentValue,
  choices: choices.map(([value, name]) => ({ value, name, description: null }))
})

const codexOptions = [
  option('model', 'model', 'gpt-6', [['gpt-6', 'GPT-6'], ['gpt-6-mini', 'GPT-6 mini']]),
  option('reasoning', 'thought_level', 'high', [['low', 'Low'], ['high', 'High']]),
  option('fast-mode', 'speed', 'on', [['off', 'Off'], ['on', 'On']])
]

describe("the open chat's chip", () => {
  test("Claude: the model, then the effort picked or the model's default marked as such", () => {
    expect(chipText(claude({ options: { model: 'haiku', permissionMode: 'default', effort: null } }), models, en)).toBe('Haiku')
    expect(chipText(claude({ options: { model: null, permissionMode: 'default', effort: 'max' } }), models, en)).toBe('Default · Max')
    expect(chipText(claude({ defaultEffort: { model: null, effort: 'high' } }), models, en)).toBe('Default · High (default)')
    expect(chipText(claude({ options: { model: 'claude-x', permissionMode: 'default', effort: null } }), [], en)).toBe('claude-x')
  })

  test("Codex and ACP agents: the agent's own options, Fast while it is on", () => {
    const codex = { agent: 'codex' as const, options: { model: null, permissionMode: 'default' as const, effort: null }, agentState: { phase: 'ready' as const, error: null, options: codexOptions, commands: [] } }
    expect(chipText(codex, [], en)).toBe('GPT-6 · High · Fast')
    expect(agentSlots(codexOptions).speed?.id).toBe('fast-mode')
    const starting = { ...codex, agentState: { ...codex.agentState, phase: 'starting' as const, options: [] } }
    expect(chipText(starting, [], en)).toBe('Starting…')
  })

  test('permission modes: Auto only where the Claude model supports it; the mode the chat is in', () => {
    expect(permissionModes(claude(), models)).toEqual(['plan', 'default', 'acceptEdits', 'auto', 'bypassPermissions'])
    expect(permissionModes(claude({ options: { model: 'haiku', permissionMode: 'plan', effort: null } }), models)).not.toContain('auto')
    expect(currentPermission(claude({ options: { model: null, permissionMode: 'plan', effort: null } }))).toBe('plan')
    expect(agentLetter('Command Code')).toBe('C')
  })
})
