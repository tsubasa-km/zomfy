import { describe, expect, test } from 'bun:test'
import { ChatGuard, passwordRows, type GuardContext } from './guard.ts'

// docs/specs/computer-use.md: "The computer-use server" and "Asked every time".

const target = { pid: 10, windowId: 100 }
const props = new Set(['pid', 'window_id', 'element_token', 'x', 'y', 'delivery_mode', 'text'])
const ctx = (over: Partial<GuardContext> = {}): GuardContext => ({ target, wholeScreen: null, agentMayPick: false, properties: props, pointerClicks: () => false, ...over })

function read(guard: ChatGuard, structured: Record<string, unknown>, window = target, args: Record<string, unknown> = {}) {
  guard.record('get_window_state', args, { content: [], structuredContent: structured }, window)
}

describe('ChatGuard.check', () => {
  test('withholds tools Zomfy does not offer', () => {
    for (const tool of ['launch_app', 'bring_to_front', 'run_script', 'run_steps', 'clipboard_read', 'get_desktop_state', 'set_config']) {
      expect(new ChatGuard().check(tool, {}, ctx()).kind).toBe('refuse')
    }
  })

  test('refuses the desktop scope', () => {
    const guard = new ChatGuard()
    expect(guard.check('click', { scope: 'desktop', x: 1, y: 2 }, ctx()).kind).toBe('refuse')
    expect(guard.check('click', { target: { kind: 'desktop', display_id: 'primary' }, x: 1, y: 2 }, ctx()).kind).toBe('refuse')
  })

  test('lists windows without a target', () => {
    expect(new ChatGuard().check('list_windows', {}, ctx({ target: null }))).toEqual({ kind: 'forward', args: {}, asks: [], window: null, foreground: false })
  })

  test('without a picked window, refuses unless the agent may pick', () => {
    const guard = new ChatGuard()
    expect(guard.check('get_window_state', { pid: 10, window_id: 100 }, ctx({ target: null })).kind).toBe('refuse')
    const verdict = guard.check('get_window_state', { pid: 10, window_id: 100 }, ctx({ target: null, agentMayPick: true }))
    expect(verdict).toMatchObject({ kind: 'forward', asks: ['pick'], window: { pid: 10, windowId: 100 } })
  })

  test('refuses another window and another process', () => {
    const guard = new ChatGuard()
    expect(guard.check('click', { pid: 11, window_id: 101, x: 1, y: 1 }, ctx()).kind).toBe('refuse')
    expect(guard.check('click', { pid: 11, x: 1, y: 1 }, ctx()).kind).toBe('refuse')
    expect(guard.check('click', { target: { kind: 'window', pid: 11, window_id: 101 }, x: 1, y: 1 }, ctx()).kind).toBe('refuse')
  })

  test('asks before acting in a window the agent picks over the target', () => {
    const verdict = new ChatGuard().check('click', { pid: 11, window_id: 101, x: 1, y: 1 }, ctx({ agentMayPick: true }))
    expect(verdict).toMatchObject({ kind: 'forward', asks: ['pick'], window: { pid: 11, windowId: 101 } })
  })

  test('fills in the target when the call names no window', () => {
    const verdict = new ChatGuard().check('click', { x: 5, y: 6 }, ctx())
    expect(verdict).toEqual({ kind: 'forward', args: { x: 5, y: 6, pid: 10, window_id: 100 }, asks: [], window: target, foreground: false })
  })

  test('asks for every foreground call', () => {
    const verdict = new ChatGuard().check('click', { x: 5, y: 6, delivery_mode: 'foreground' }, ctx())
    expect(verdict).toMatchObject({ kind: 'forward', asks: ['foreground'] })
  })

  test('takes element tokens only from reads of the target', () => {
    const guard = new ChatGuard()
    expect(guard.check('click', { element_token: 's00000001:3' }, ctx()).kind).toBe('refuse')
    read(guard, { snapshot_id: 's00000001', element_count: 4, tree_markdown: '- [3] Button "OK" [actions=[invoke]]' })
    const verdict = guard.check('click', { element_token: 's00000001:3' }, ctx())
    expect(verdict).toEqual({ kind: 'forward', args: { element_token: 's00000001:3' }, asks: [], window: target, foreground: false })
  })

  test('asks before typing into a password field', () => {
    const guard = new ChatGuard()
    read(guard, {
      snapshot_id: 's00000002',
      element_count: 2,
      tree_markdown: '- [0] Edit "User" [actions=[set_value]]\n- [1] Edit "PIN" [password actions=[set_value]]',
    })
    expect(guard.check('type_text', { element_token: 's00000002:0', text: 'a' }, ctx())).toMatchObject({ asks: [] })
    expect(guard.check('type_text', { element_token: 's00000002:1', text: 'a' }, ctx())).toMatchObject({ asks: ['password'] })
    expect(guard.check('set_value', { element_token: 's00000002:1', value: 'a' }, ctx())).toMatchObject({ asks: ['password'] })
    // Without an element the focused field is unknown: a window showing a password field asks.
    expect(guard.check('type_text', { text: 'a' }, ctx())).toMatchObject({ asks: ['password'] })
  })

  test('typing needs a read first, and a window with no readable tree asks once', () => {
    const guard = new ChatGuard()
    expect(guard.check('type_text', { text: 'a' }, ctx()).kind).toBe('refuse')
    read(guard, { snapshot_id: 's00000003', element_count: 0, tree_markdown: '- Window "Canvas"' })
    expect(guard.check('type_text', { text: 'a' }, ctx())).toMatchObject({ asks: ['unreadable'] })
    guard.approveUnreadable(100)
    expect(guard.check('type_text', { text: 'a' }, ctx())).toMatchObject({ asks: [] })
    // A read that ran out of time proves nothing, so the approval does not cover it.
    read(guard, { snapshot_id: 's00000004', element_count: 0, truncated: true })
    expect(guard.check('type_text', { text: 'a' }, ctx())).toMatchObject({ asks: ['unreadable'] })
    guard.reset()
    read(guard, { snapshot_id: 's00000003', element_count: 0 })
    expect(guard.check('type_text', { text: 'a' }, ctx())).toMatchObject({ asks: ['unreadable'] })
  })

  test('a read that leaves rows out does not hide a password field', () => {
    const guard = new ChatGuard()
    read(guard, { snapshot_id: 's00000001', element_count: 2, tree_markdown: '- [1] Edit "PIN" [password]' })
    for (const args of [{ query: 'User' }, { max_depth: 1 }]) {
      read(guard, { snapshot_id: 's00000002', element_count: 1, tree_markdown: '- [0] Edit "User"' }, target, args)
      expect(guard.check('type_text', { text: 'a' }, ctx())).toMatchObject({ asks: ['password'] })
    }
    guard.record('get_window_state', { include_accessibility_tree: false }, { content: [], structuredContent: { snapshot_id: 's00000003' } }, target)
    expect(guard.check('type_text', { text: 'a' }, ctx())).toMatchObject({ asks: ['password'] })
    read(guard, { snapshot_id: 's00000004', element_count: 1, truncated: true, tree_markdown: '- [0] Edit "User"' })
    expect(guard.check('type_text', { text: 'a' }, ctx()).kind).toBe('refuse')
    expect(guard.check('type_text', { element_token: 's00000004:0', text: 'a' }, ctx())).toMatchObject({ asks: [] })
  })

  test('a diff read keeps the password rows the earlier read found', () => {
    const guard = new ChatGuard()
    read(guard, { snapshot_id: 's00000004', element_count: 2, tree_markdown: '- [1] Edit "PIN" [password]' })
    read(guard, { snapshot_id: 's00000005', element_count: 0, since_status: 'diff', tree_markdown: 'no change since s00000004' })
    expect(guard.check('type_text', { element_token: 's00000005:1', text: 'a' }, ctx())).toMatchObject({ asks: ['password'] })
  })
})

/** Every tool that sends input, with the least it needs besides its window. */
const INPUT: Record<string, Record<string, unknown>> = {
  click: { x: 1, y: 1 },
  double_click: { x: 1, y: 1 },
  right_click: { x: 1, y: 1 },
  drag: { from_x: 1, from_y: 1, to_x: 2, to_y: 2 },
  scroll: { direction: 'down' },
  press_key: { key: 'a' },
  hotkey: { keys: ['ctrl', 'a'] },
  type_text: { text: 'a' },
  set_value: { value: 'a' },
  invoke_menu: { path: ['File'] },
}

for (const [mode, over] of [
  ['one window', {}],
  ['the whole screen', { target: null, wholeScreen: [target, { pid: 20, windowId: 200 }] }],
] as const) {
  describe(`input never leaves its window, with ${mode}`, () => {
    const guard = new ChatGuard()
    read(guard, { snapshot_id: 's00000001', element_count: 2, tree_markdown: '- [0] Edit "User"' })
    for (const [tool, args] of Object.entries(INPUT)) {
      test(tool, () => {
        const check = (more: Record<string, unknown>) => guard.check(tool, { ...args, ...more }, ctx(over)).kind
        const named = { pid: 10, window_id: 100 }
        expect(check(named)).toBe('forward')
        // Screen coordinates, in each way the driver takes them.
        for (const scope of ['desktop', 'Desktop', 'screen', 1]) expect(check({ ...named, scope })).toBe('refuse')
        for (const target of [{ kind: 'desktop' }, { kind: 'desktop', display_id: 'primary' }, { kind: 'Desktop' }, {}, 'desktop'])
          expect(check({ ...named, target })).toBe('refuse')
        // A window the chat may not use, by each name, and two names that do not agree.
        expect(check({ pid: 30, window_id: 300 })).toBe('refuse')
        expect(check({ window_id: 300 })).toBe('refuse')
        expect(check({ pid: 30 })).toBe('refuse')
        expect(check({ pid: 30, window_id: 100 })).toBe('refuse')
        expect(check({ target: { kind: 'window', pid: 30, window_id: 300 } })).toBe('refuse')
        expect(check({ ...named, target: { kind: 'window', pid: 30, window_id: 300 } })).toBe('refuse')
        expect(check({ target: { kind: 'window', window_id: 100 } })).toBe('refuse')
        expect(check({ target: { kind: 'window', pid: 10 } })).toBe('refuse')
        expect(check({ window_id: '300' })).toBe('refuse')
        expect(check({ element_token: 's00000001:0', pid: 30, window_id: 300 })).toBe('refuse')
        expect(check({ element_token: 's00000009:0' })).toBe('refuse')
        // The driver reads the mode without regard to case: no spelling gets past the card.
        for (const delivery_mode of ['Foreground', 'FOREGROUND', ' foreground', true]) expect(check({ ...named, delivery_mode })).toBe('refuse')
        expect(guard.check(tool, { ...args, ...named, delivery_mode: 'foreground' }, ctx(over))).toMatchObject({ asks: ['foreground'], foreground: true })
      })
    }
  })
}

describe('the whole screen', () => {
  const other = { pid: 20, windowId: 200 }
  const whole = (over: Partial<GuardContext> = {}) => ctx({ target: null, wholeScreen: [target, other], ...over })

  test('acts in any window of the list without a card, named by window_id', () => {
    const guard = new ChatGuard()
    expect(guard.check('click', { window_id: 200, x: 1, y: 1 }, whole())).toEqual({
      kind: 'forward',
      args: { window_id: 200, pid: 20, x: 1, y: 1 },
      asks: [],
      window: other,
      foreground: false,
    })
    expect(guard.check('click', { x: 1, y: 1 }, whole())).toMatchObject({ kind: 'refuse', text: expect.stringContaining('window_id') })
    expect(guard.check('click', { pid: 20, x: 1, y: 1 }, whole()).kind).toBe('refuse')
  })

  test('a window off the list is refused, not asked about, also where agents may pick', () => {
    for (const tool of ['click', 'get_window_state', 'zoom', 'verify_state'])
      expect(new ChatGuard().check(tool, { pid: 30, window_id: 300 }, whole({ agentMayPick: true })).kind).toBe('refuse')
  })

  test('the desktop picture needs it, and is never written to a file', () => {
    const guard = new ChatGuard()
    expect(guard.check('get_desktop_state', {}, ctx({ agentMayPick: true }))).toMatchObject({ kind: 'refuse', text: expect.stringContaining('Only the person') })
    expect(guard.check('get_desktop_state', {}, whole())).toMatchObject({ kind: 'forward', asks: [], window: null })
    expect(guard.check('get_desktop_state', { screenshot_out_file: 'C:/x.png' }, whole()).kind).toBe('refuse')
    expect(guard.check('get_window_state', { window_id: 100, screenshot_out_file: 'C:/x.png' }, whole()).kind).toBe('refuse')
  })

  test('a password field and an unreadable window still ask, each window on its own', () => {
    const guard = new ChatGuard()
    read(guard, { snapshot_id: 's00000001', element_count: 1, tree_markdown: '- [1] Edit "PIN" [password]' })
    read(guard, { snapshot_id: 's00000002', element_count: 0 }, other)
    expect(guard.check('type_text', { window_id: 100, text: 'a' }, whole())).toMatchObject({ asks: ['password'] })
    expect(guard.check('set_value', { element_token: 's00000001:1', value: 'a' }, whole())).toMatchObject({ asks: ['password'] })
    expect(guard.check('type_text', { window_id: 200, text: 'a' }, whole())).toMatchObject({ asks: ['unreadable'] })
    guard.approveUnreadable(100)
    expect(guard.check('type_text', { window_id: 200, text: 'a' }, whole())).toMatchObject({ asks: ['unreadable'] })
    guard.approveUnreadable(200)
    expect(guard.check('type_text', { window_id: 200, text: 'a' }, whole())).toMatchObject({ asks: [] })
  })
})

describe('ChatGuard.reach: the real pointer stays in the window', () => {
  const now = { x: 40, y: 50, width: 800, height: 600 }
  const picture = { screenshot_width: 400, screenshot_height: 300, window_bounds: now }
  const looked = () => {
    const guard = new ChatGuard()
    read(guard, { snapshot_id: 's00000001', element_count: 1, ...picture })
    return guard
  }

  test('a point is checked against the picture it was taken from', () => {
    const guard = looked()
    expect(guard.reach({ x: 399, y: 299 }, target, now)).toBeNull()
    for (const point of [{ x: 400, y: 1 }, { x: 1, y: 300 }, { x: -1, y: 1 }, { x: 1 }, { x: '1', y: 1 }, { x: NaN, y: 1 }]) expect(guard.reach(point, target, now)).not.toBeNull()
    expect(new ChatGuard().reach({ x: 1, y: 1 }, target, now)).not.toBeNull()
  })

  test('both ends of a drag', () => {
    const guard = looked()
    expect(guard.reach({ from_x: 1, from_y: 1, to_x: 10, to_y: 10 }, target, now)).toBeNull()
    expect(guard.reach({ from_x: 1, from_y: 1, to_x: 900, to_y: 10 }, target, now)).not.toBeNull()
    expect(guard.reach({ from_x: 900, from_y: 1, to_x: 1, to_y: 10 }, target, now)).not.toBeNull()
  })

  test('a window of another size is read again; a moved one is fine, the driver adds its place', () => {
    const guard = looked()
    expect(guard.reach({ x: 1, y: 1 }, target, { ...now, width: 300 })).toMatch(/changed size/)
    expect(guard.reach({ x: 1, y: 1 }, target, { ...now, x: 900 })).toBeNull()
  })

  test('a zoomed point is checked against the last zoom, of this window', () => {
    const guard = looked()
    expect(guard.reach({ x: 1, y: 1, from_zoom: true }, target, now)).not.toBeNull()
    guard.record('zoom', {}, { content: [], structuredContent: { width: 100, height: 80 } }, target)
    expect(guard.reach({ x: 99, y: 79, from_zoom: true }, target, now)).toBeNull()
    expect(guard.reach({ x: 100, y: 79, from_zoom: true }, target, now)).not.toBeNull()
    // Cua Driver keeps one zoom per process: a sibling window's replaces it.
    guard.record('zoom', {}, { content: [], structuredContent: { width: 100, height: 80 } }, { pid: 10, windowId: 101 })
    expect(guard.reach({ x: 1, y: 1, from_zoom: true }, target, now)).not.toBeNull()
  })

  test('a picture for display only gives no coordinates', () => {
    const guard = new ChatGuard()
    read(guard, picture, target, { display_only: true })
    expect(guard.reach({ x: 1, y: 1 }, target, now)).not.toBeNull()
  })

  test('an element the driver clicks with the real pointer asks, and must be where it was read', () => {
    const guard = looked()
    const call = { element_token: 's00000001:0' }
    expect(guard.check('click', call, ctx({ pointerClicks: () => true }))).toMatchObject({ asks: ['foreground'], foreground: true })
    expect(guard.reach(call, target, now)).toBeNull()
    expect(guard.reach(call, target, { ...now, x: 900 })).toMatch(/moved/)
  })
})

describe('passwordRows', () => {
  test('reads is_password from elements and the password mark from Markdown, not from labels', () => {
    expect([...passwordRows({ elements: [{ element_token: 's00000001:4', is_password: true }, { element_index: 5, is_password: false }] })]).toEqual([4])
    expect([...passwordRows({ tree_markdown: '- [7] Edit "password hint" [actions=[set_value]]\n  - [8] Edit "x" [password]' })]).toEqual([8])
  })
})
