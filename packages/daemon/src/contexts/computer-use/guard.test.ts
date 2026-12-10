import { describe, expect, test } from 'bun:test'
import { ChatGuard, passwordRows, type GuardContext } from './guard.ts'

// docs/specs/computer-use.md: "The computer-use server" and "Asked every time".

const target = { pid: 10, windowId: 100 }
const props = new Set(['pid', 'window_id', 'element_token', 'x', 'y', 'delivery_mode', 'text'])
const ctx = (over: Partial<GuardContext> = {}): GuardContext => ({ target, agentMayPick: false, properties: props, ...over })

function read(guard: ChatGuard, structured: Record<string, unknown>, window = target) {
  guard.record('get_window_state', { content: [], structuredContent: structured }, window)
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
    expect(new ChatGuard().check('list_windows', {}, ctx({ target: null }))).toEqual({ kind: 'forward', args: {}, asks: [], window: null })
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
    expect(verdict).toEqual({ kind: 'forward', args: { x: 5, y: 6, pid: 10, window_id: 100 }, asks: [], window: target })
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
    expect(verdict).toEqual({ kind: 'forward', args: { element_token: 's00000001:3' }, asks: [], window: target })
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

  test('typing needs a read first, and a window with no readable tree asks once per chat', () => {
    const guard = new ChatGuard()
    expect(guard.check('type_text', { text: 'a' }, ctx()).kind).toBe('refuse')
    read(guard, { snapshot_id: 's00000003', element_count: 0, tree_markdown: '- Window "Canvas"' })
    expect(guard.check('type_text', { text: 'a' }, ctx())).toMatchObject({ asks: ['unreadable'] })
    guard.unreadableApproved = true
    expect(guard.check('type_text', { text: 'a' }, ctx())).toMatchObject({ asks: [] })
    guard.reset()
    expect(guard.unreadableApproved).toBe(false)
  })

  test('a diff read keeps the password rows the earlier read found', () => {
    const guard = new ChatGuard()
    read(guard, { snapshot_id: 's00000004', element_count: 2, tree_markdown: '- [1] Edit "PIN" [password]' })
    read(guard, { snapshot_id: 's00000005', element_count: 0, since_status: 'diff', tree_markdown: 'no change since s00000004' })
    expect(guard.check('type_text', { element_token: 's00000005:1', text: 'a' }, ctx())).toMatchObject({ asks: ['password'] })
  })
})

describe('passwordRows', () => {
  test('reads is_password from elements and the password mark from Markdown, not from labels', () => {
    expect([...passwordRows({ elements: [{ element_token: 's00000001:4', is_password: true }, { element_index: 5, is_password: false }] })]).toEqual([4])
    expect([...passwordRows({ tree_markdown: '- [7] Edit "password hint" [actions=[set_value]]\n  - [8] Edit "x" [password]' })]).toEqual([8])
  })
})
