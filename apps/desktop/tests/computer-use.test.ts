import { describe, expect, test } from 'bun:test'
import type { ThreadRecord } from '@/features/threads'
import { framePlaces, frameUrl, wantedFrame } from '@/features/computer-use/model/frame-window'
import { operatingThreads } from '@/features/computer-use/model/selectors'
import { accelerator } from '@/features/computer-use/model/stop-shortcut'
import { projectAgentForm, projectAgentPatch } from '@/components/sidebar/ProjectAgentSettings'
import type { HostedProject } from '@/session-store'

// docs/specs/computer-use.md: the marks and the frame follow the chats operating a window; the stop
// key goes to the OS in the plugin's words; Project Settings saves the mode and the agent's pick.

const bounds = { x: 10, y: 20, width: 800, height: 600 }
function thread(id: string, hostId: string, computerUse: ThreadRecord['computerUse']): ThreadRecord {
  return { id, hostId, folderId: 'f', cwd: '/f', title: id, computerUse } as ThreadRecord
}
const target = (minimized = false) => ({ pid: 1, windowId: 2, title: 'Notes', app: 'notepad.exe', minimized, bounds })

describe('operating chats', () => {
  test('are the ones with a call running or a card waiting', () => {
    const threads = [
      thread('a', 'local', { on: true, target: target(), activity: 'acting' }),
      thread('b', 'local', { on: true, target: target() }),
      thread('c', 'ssh:x', { activity: 'asking', target: null })
    ]
    expect(operatingThreads(threads).map((t) => [t.id, t.activity, t.hostId])).toEqual([
      ['a', 'acting', 'local'],
      ['c', 'asking', 'ssh:x']
    ])
  })

  test('the frame shows a waiting card first, on this computer only, and never around a minimized window', () => {
    expect(wantedFrame([thread('a', 'local', { target: target(), activity: 'acting' }), thread('b', 'local', { target: { ...target(), bounds: { ...bounds, x: 99 } }, activity: 'asking' })])).toEqual({
      tone: 'asking',
      around: { ...bounds, x: 99 }
    })
    expect(wantedFrame([thread('a', 'ssh:x', { target: target(), activity: 'acting' })])).toBeNull()
    expect(wantedFrame([thread('a', 'local', { target: target(true), activity: 'acting' })])).toBeNull()
    expect(wantedFrame([thread('a', 'local', { target: target() })])).toBeNull()
    const whole = { wholeScreen: true as const, target: null }
    expect(wantedFrame([thread('a', 'local', { ...whole, activity: 'acting' })])).toEqual({ tone: 'acting', around: 'screens' })
    expect(wantedFrame([thread('a', 'ssh:x', { ...whole, activity: 'acting' })])).toBeNull()
    expect(wantedFrame([thread('a', 'local', whole)])).toBeNull()
    expect(frameUrl('asking')).toBe('computer-frame.html?tone=asking')
  })
})

test('frames go around the window, or just inside every monitor', async () => {
  expect(await framePlaces(bounds)).toEqual([{ x: 4, y: 14, width: 812, height: 612 }])
  const monitor = (x: number, width: number, height: number) => ({ position: { x, y: 0 }, size: { width, height } })
  const monitors = async () => [monitor(0, 1920, 1200), monitor(1920, 1920, 1080)] as never
  expect(await framePlaces('screens', monitors)).toEqual([
    { x: 1, y: 1, width: 1918, height: 1198 },
    { x: 1921, y: 1, width: 1918, height: 1078 }
  ])
})

test('the stop key in the global-shortcut plugin words', () => {
  expect(accelerator('Ctrl+Alt+Escape')).toBe('Control+Alt+Escape')
  expect(accelerator('Shift+Alt+F12')).toBe('Alt+Shift+F12')
  expect(accelerator('Nope+X')).toBeNull()
})

describe('Project Settings agent fields', () => {
  test('read a project with computer use unset as off', () => {
    expect(projectAgentForm({ kind: 'git' } as HostedProject)).toEqual({
      agentWorkflows: true,
      agentSplitWork: true,
      claudeChrome: 'host',
      computerUse: 'off',
      computerUseAgentPick: false,
      newThreadWorktrees: true
    })
  })

  test('save the mode, and the agent pick only while computer use is not off', () => {
    const form = { agentWorkflows: true, agentSplitWork: false, claudeChrome: 'on' as const, computerUse: 'ask' as const, computerUseAgentPick: true, newThreadWorktrees: true }
    expect(projectAgentPatch(form, true)).toEqual({ agentWorkflows: true, claudeChrome: true, computerUse: 'ask', computerUseAgentPick: true, agentSplitWork: false, newThreadWorktrees: true })
    expect(projectAgentPatch({ ...form, computerUse: 'off' }, false)).toEqual({ agentWorkflows: true, claudeChrome: true, computerUse: null, computerUseAgentPick: null, agentSplitWork: false })
  })
})
