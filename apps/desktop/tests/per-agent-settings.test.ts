import { describe, expect, test } from 'bun:test'
import { SETTINGS_SECTIONS, searchedAgent } from '../src/components/settings/settings-navigation'

// docs/specs/per-agent-settings.md

describe('per-agent settings', () => {
  test("a search for one agent's own setting shows that agent", () => {
    expect(searchedAgent('chrome')).toBe('claude')
    expect(searchedAgent('codex connection')).toBe('codex')
    expect(searchedAgent('gemini')).toBe('gemini')
  })

  test('a search for a setting every agent has, or none, keeps the remembered agent', () => {
    expect(searchedAgent('environment')).toBeNull()
    expect(searchedAgent('')).toBeNull()
    expect(searchedAgent('   ')).toBeNull()
  })

  test('the settings for every agent come just before the agents, and name no agent', () => {
    const ids = SETTINGS_SECTIONS.map((s) => s.id)
    expect(ids.indexOf('agent-defaults')).toBe(ids.indexOf('agents') - 1)
    const defaults = SETTINGS_SECTIONS.find((s) => s.id === 'agent-defaults')!
    expect(defaults.entries.every((entry) => entry.agent === undefined)).toBe(true)
  })
})
