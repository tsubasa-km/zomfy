import { describe, expect, test } from 'bun:test'
import { DEFAULT_SETTINGS, migrateSettings } from '../src/stores/settings-store.ts'

describe('terminal defaults', () => {
  test('right-click copies or pastes, and the terminal keeps its own shortcuts', () => {
    expect(DEFAULT_SETTINGS.terminalRightClick).toBe('copy-paste')
    expect(DEFAULT_SETTINGS.terminalShortcutPolicy).toBe('terminal-first')
  })

  test('a window that saved the old defaults moves to the new ones, once', () => {
    const moved = migrateSettings({ settingsRevision: 5, terminalRightClick: 'menu', terminalShortcutPolicy: 'orca-first' })
    expect(moved.terminalRightClick).toBe('copy-paste')
    expect(moved.terminalShortcutPolicy).toBe('terminal-first')
    // Picked again after the move, they stay.
    const later = migrateSettings({ ...moved, terminalRightClick: 'menu', terminalShortcutPolicy: 'orca-first' })
    expect(later.terminalRightClick).toBe('menu')
    expect(later.terminalShortcutPolicy).toBe('orca-first')
  })

  test('a window that never saved them reads the new defaults', () => {
    expect(migrateSettings({ settingsRevision: 0, theme: 'dark' })).not.toHaveProperty('terminalRightClick')
  })
})
