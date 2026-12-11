import { describe, expect, test } from 'bun:test'
import { pickableWindows, windowsText } from './windows.ts'

// docs/specs/computer-use.md, "Picking the target window": what the picker leaves out.

const listed = (windows: Record<string, unknown>[]) => ({ content: [], structuredContent: { windows } })
const w = (over: Record<string, unknown>) => ({ app_name: 'notepad.exe', pid: 10, window_id: 100, title: 'Notes', minimized: false, bounds: { x: 0, y: 0, width: 800, height: 600 }, ...over })

describe('pickableWindows', () => {
  test('keeps ordinary windows and minimized ones', () => {
    const result = pickableWindows(listed([w({}), w({ window_id: 101, minimized: true, bounds: { x: -32000, y: -32000, width: 0, height: 0 } })]), () => false)
    expect(result).toEqual([
      { pid: 10, windowId: 100, title: 'Notes', app: 'notepad.exe', minimized: false, bounds: { x: 0, y: 0, width: 800, height: 600 } },
      { pid: 10, windowId: 101, title: 'Notes', app: 'notepad.exe', minimized: true, bounds: { x: -32000, y: -32000, width: 0, height: 0 } },
    ])
  })

  test('leaves out Zomfy, the cursor overlay, shell helpers, tiny windows and elevated ones', () => {
    const result = pickableWindows(
      listed([
        w({ app_name: 'zomfy.exe' }),
        w({ app_name: 'cua-driver.exe', title: 'Cua.AgentCursorOverlay.default' }),
        w({ app_name: 'explorer.exe', title: 'Program Manager' }),
        w({ title: 'io.github.example-siw', bounds: { x: 0, y: 0, width: 16, height: 16 } }),
        w({ pid: 99, app_name: 'regedit.exe' }),
      ]),
      (pid) => pid === 99,
    )
    expect(result).toEqual([])
  })

  test('reads nothing from a result without windows', () => {
    expect(pickableWindows({ content: [{ type: 'text', text: 'error' }], isError: true }, () => false)).toEqual([])
  })
})

test('windowsText names each window with its pid and window_id', () => {
  expect(windowsText([{ pid: 1, windowId: 2, title: 'T', app: 'a.exe', minimized: true, bounds: { x: 0, y: 0, width: 1, height: 1 } }])).toBe(
    '- a.exe (pid 1) "T" [window_id: 2] minimized',
  )
  expect(windowsText([])).toBe('No windows can be used.')
})
