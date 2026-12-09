import { expect, test } from 'bun:test'
import capability from '../src-tauri/capabilities/default.json'
import { DASHBOARD_WINDOW_LABEL } from '../src/lib/dashboard-window'
import { isPaneWindowKey } from '../src/lib/layout-key'

// Tauri grants a window its permissions (minimize, maximize, close, dragging and resizing a window that
// draws its own title bar) only when its label matches the capability's `windows`. Pane windows were
// renamed from `workspace-<id>` to `pane-<id>` without it, and lost every control (2026-12-09).

const covered = (label: string) =>
  capability.windows.some((pattern) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(label))

test('every window Zomfy opens is covered by the capability', () => {
  const pane = `pane-${crypto.randomUUID()}`
  expect(isPaneWindowKey(pane)).toBe(true)
  for (const label of ['main', DASHBOARD_WINDOW_LABEL, pane]) expect(covered(label)).toBe(true)
})

test('the capability names no window Zomfy no longer opens', () => {
  for (const pattern of capability.windows) {
    const example = pattern.replace(/\*/g, crypto.randomUUID())
    expect(example === 'main' || example === DASHBOARD_WINDOW_LABEL || isPaneWindowKey(example)).toBe(true)
  }
})
