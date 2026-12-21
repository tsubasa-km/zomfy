import { describe, expect, test } from 'bun:test'
import { DEFAULT_SETTINGS, migrateSettings } from '../src/stores/settings-store.ts'

describe('terminal defaults', () => {
  test('right-click copies or pastes, and the terminal keeps its own shortcuts', () => {
    expect(DEFAULT_SETTINGS.terminalRightClick).toBe('copy-paste')
    expect(DEFAULT_SETTINGS.terminalShortcutPolicy).toBe('terminal-first')
  })

  test('a window that saved the old values keeps them: no move rewrites a pick', () => {
    const saved = { settingsRevision: 0, terminalRightClick: 'menu', terminalShortcutPolicy: 'orca-first' }
    const moved = migrateSettings(saved)
    expect(moved.terminalRightClick).toBe('menu')
    expect(moved.terminalShortcutPolicy).toBe('orca-first')
  })

  test('a window that never saved them reads the new defaults', () => {
    expect(migrateSettings({ settingsRevision: 0, theme: 'dark' })).not.toHaveProperty('terminalRightClick')
  })
})
