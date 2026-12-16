import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type * as acp from '@agentclientprotocol/sdk'
import type { ChatComputerUse, Project } from '@zomfy/protocol'
import { ComputerUse, type ComputerUseDeps } from './computer-use.ts'
import type { DriverConnection, DriverResult } from './driver-client.ts'

// docs/specs/computer-use.md: turning it on, the target window, the cards, Stop.

const WINDOWS = [
  { app_name: 'notepad.exe', pid: 10, window_id: 100, title: 'Notes', minimized: false, bounds: { x: 0, y: 0, width: 800, height: 600 } },
  { app_name: 'calc.exe', pid: 20, window_id: 200, title: 'Calculator', minimized: true, bounds: { x: 0, y: 0, width: 0, height: 0 } },
  { app_name: 'msedgewebview2.exe', pid: 41, window_id: 400, title: 'DevTools', minimized: false, bounds: { x: 0, y: 0, width: 800, height: 600 } },
  { app_name: 'regedit.exe', pid: 30, window_id: 300, title: 'Registry', minimized: false, bounds: { x: 0, y: 0, width: 800, height: 600 } },
]

class FakeDriver implements DriverConnection {
  closed = false
  calls: { name: string; args: Record<string, unknown> }[] = []
  hold: Promise<void> | null = null
  async listTools() {
    return ['list_windows', 'get_window_state', 'get_desktop_state', 'click', 'scroll', 'type_text', 'launch_app'].map((name) => ({
      name,
      inputSchema: { properties: { pid: {}, window_id: {}, element_token: {}, delivery_mode: {}, text: {}, screenshot_out_file: {} } },
    }))
  }
  async call(name: string, args: Record<string, unknown>): Promise<DriverResult> {
    this.calls.push({ name, args })
    if (this.hold) await this.hold
    if (this.closed) throw new Error('Stopped.')
    if (name === 'list_windows') return { content: [{ type: 'text', text: 'raw' }], structuredContent: { windows: WINDOWS } }
    if (name === 'get_window_state')
      return {
        content: [{ type: 'image', data: 'PNG' }],
        structuredContent: {
          snapshot_id: 's00000001',
          element_count: 2,
          tree_markdown: '- [0] Edit "Name"\n- [1] Edit "PIN" [password]',
          screenshot_width: 800,
          screenshot_height: 600,
          window_bounds: WINDOWS.find((w) => w.window_id === args.window_id)?.bounds,
        },
      }
    return { content: [{ type: 'text', text: `${name} done` }] }
  }
  close() {
    this.closed = true
  }
}

let home: string
let drivers: FakeDriver[]
let sessions: Map<string, { computerUse?: ChatComputerUse; status: string; title: string }>
let project: Project | null
let answers: string[]
let asked: acp.RequestPermissionRequest[]
let activities: string[]
let aborted: string[]
let covered: (windowId: number, raised: boolean) => boolean

function service(over: Partial<ComputerUseDeps> = {}) {
  return new ComputerUse({
    home,
    unavailable: () => null,
    locate: async () => ({ state: 'installed', version: '0.73.7', path: 'cua-driver.exe' }),
    install: async () => 'cua-driver.exe',
    startDriver: async () => {
      const d = new FakeDriver()
      drivers.push(d)
      return d
    },
    outOfReach: (pid) => pid === 30,
    zomfyWindows: async () => ({ owns: (id) => id === 400, covers: (id, raised) => covered(id, raised) }),
    pointerClicks: () => false,
    session: (id) => sessions.get(id),
    updateSession: (id, patch) => {
      Object.assign(sessions.get(id)!, patch)
      if (patch.computerUse) activities.push(patch.computerUse.activity ?? 'idle')
    },
    project: () => project,
    ask: async (request) => {
      asked.push(request)
      const optionId = answers.shift()
      return optionId ? { outcome: { outcome: 'selected', optionId } } : { outcome: { outcome: 'cancelled' } }
    },
    turnRunning: () => true,
    abortTurn: (id) => aborted.push(id),
    log: () => undefined,
    ...over,
  })
}

const text = (reply: { content: { text?: string }[] }) => reply.content.map((c) => c.text ?? '').join('')
const actions = () => drivers.flatMap((d) => d.calls).filter((c) => c.name !== 'list_windows')

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'zomfy-cu-'))
  drivers = []
  sessions = new Map([['s1', { status: 'working', title: 'Chat' }]])
  project = { computerUse: 'on' } as Project
  answers = []
  asked = []
  activities = []
  aborted = []
  covered = () => false
})
afterEach(async () => {
  await rm(home, { recursive: true, force: true })
})

async function allowedService(over: Partial<ComputerUseDeps> = {}) {
  const cu = service(over)
  await cu.setAllowed(true)
  return cu
}

describe('turning it on', () => {
  test('is off until the host allows it, and the switch is saved', async () => {
    const cu = service()
    await cu.load()
    expect(cu.enabledFor('s1')).toBe(false)
    await cu.setAllowed(true)
    expect(cu.enabledFor('s1')).toBe(true)
    expect(JSON.parse(await readFile(join(home, 'computer-use.json'), 'utf8'))).toEqual({ allowed: true })
  })

  test('follows the project, and a chat turns it on where the project asks', async () => {
    const cu = await allowedService()
    project = { computerUse: 'off' } as Project
    expect(cu.enabledFor('s1')).toBe(false)
    project = { computerUse: 'ask' } as Project
    expect(cu.enabledFor('s1')).toBe(false)
    await cu.setChat('s1', true)
    expect(cu.enabledFor('s1')).toBe(true)
    project = null
    expect(cu.enabledFor('s1')).toBe(true)
  })

  test('is never on without a usable driver or a desktop', async () => {
    const missing = await allowedService({ locate: async () => ({ state: 'path-other-version', version: '0.70.0', path: null }) })
    expect(missing.enabledFor('s1')).toBe(false)
    const headless = await allowedService({ unavailable: () => 'no-desktop' })
    expect(headless.enabledFor('s1')).toBe(false)
    expect(headless.install()).rejects.toThrow()
  })

  test('a call while it is off is refused', async () => {
    const cu = service()
    expect(text(await cu.call('s1', 'click', { x: 1, y: 1 }))).toBe('Computer use is off for this chat.')
  })
})

describe('the target window', () => {
  test('the picker lists usable windows and refuses an elevated one', async () => {
    const cu = await allowedService()
    expect((await cu.windows()).map((w) => w.windowId)).toEqual([100, 200])
    expect(cu.pick('s1', { pid: 30, windowId: 300 })).rejects.toThrow(/administrator/)
    expect(cu.pick('s1', { pid: 41, windowId: 400 })).rejects.toThrow(/cannot be used/)
    const picked = await cu.pick('s1', { pid: 10, windowId: 100 })
    expect(picked.target).toMatchObject({ windowId: 100, title: 'Notes', app: 'notepad.exe' })
  })

  test('calls go to the target only, filled in when the call names no window', async () => {
    const cu = await allowedService()
    expect(text(await cu.call('s1', 'click', { x: 1, y: 1 }))).toMatch(/No window is picked/)
    await cu.pick('s1', { pid: 10, windowId: 100 })
    expect(text(await cu.call('s1', 'click', { pid: 20, window_id: 200, x: 1, y: 1 }))).toMatch(/not the one this chat may use/)
    expect(text(await cu.call('s1', 'launch_app', { name: 'x' }))).toMatch(/not offered/)
    expect(text(await cu.call('s1', 'click', { x: 1, y: 1 }))).toBe('click done')
    expect(actions()).toEqual([{ name: 'click', args: { x: 1, y: 1, pid: 10, window_id: 100 } }])
  })

  test('the agent picks a window only where the project lets it, with a card', async () => {
    const cu = await allowedService()
    project = { computerUse: 'on', computerUseAgentPick: true } as Project
    answers = ['allow']
    expect(text(await cu.call('s1', 'click', { pid: 20, window_id: 200, x: 1, y: 1 }))).toBe('click done')
    expect(asked[0]?.toolCall.title).toBe('Use calc.exe · Calculator')
    expect(sessions.get('s1')?.computerUse?.target?.windowId).toBe(200)
  })

  test('a call follows the target where it now is', async () => {
    const cu = await allowedService()
    await cu.pick('s1', { pid: 10, windowId: 100 })
    WINDOWS[0]!.bounds = { x: 50, y: 60, width: 800, height: 600 }
    await cu.call('s1', 'click', { x: 1, y: 1 })
    await Bun.sleep(5)
    expect(sessions.get('s1')?.computerUse?.target?.bounds).toEqual({ x: 50, y: 60, width: 800, height: 600 })
    WINDOWS[0]!.bounds = { x: 0, y: 0, width: 800, height: 600 }
  })

  test('list_windows reaches the agent filtered', async () => {
    const cu = await allowedService()
    const reply = await cu.call('s1', 'list_windows', {})
    expect(text(reply)).not.toMatch(/regedit/)
    expect(text(reply)).toMatch(/notepad\.exe \(pid 10\)/)
  })
})

describe('asked every time', () => {
  test('a foreground call waits for the card; Deny sends no input', async () => {
    const cu = await allowedService()
    await cu.pick('s1', { pid: 10, windowId: 100 })
    await cu.call('s1', 'get_window_state', {})
    drivers.at(-1)!.calls = []
    activities = []
    answers = ['deny']
    expect(text(await cu.call('s1', 'click', { x: 1, y: 1, delivery_mode: 'foreground' }))).toBe('The person did not allow this.')
    expect(actions()).toEqual([])
    expect(asked[0]?.options[0]?.optionId).toBe('allow')
    answers = ['allow']
    expect(text(await cu.call('s1', 'click', { x: 1, y: 1, delivery_mode: 'foreground' }))).toBe('click done')
    expect(activities.filter((a, i) => a !== activities[i - 1])).toEqual(['asking', 'idle', 'asking', 'idle', 'acting', 'idle'])
    expect(sessions.get('s1')?.computerUse?.activity).toBeUndefined()
  })

  test('typing into a password field asks with Deny first', async () => {
    const cu = await allowedService()
    await cu.pick('s1', { pid: 10, windowId: 100 })
    await cu.call('s1', 'get_window_state', {})
    expect(text(await cu.call('s1', 'type_text', { element_token: 's00000001:0', text: 'name' }))).toBe('type_text done')
    expect(asked).toEqual([])
    expect(text(await cu.call('s1', 'type_text', { element_token: 's00000001:1', text: 'secret' }))).toBe('The person did not allow this.')
    expect(asked[0]?.toolCall.title).toBe('Type into a password field in notepad.exe · Notes')
    expect(asked[0]?.options.map((o) => o.optionId)).toEqual(['deny', 'allow'])
    expect(asked[0]?._meta?.['harness/rejectFirst']).toBe(true)
    expect(actions().some((c) => c.args.text === 'secret')).toBe(false)
  })
})

describe('the whole screen', () => {
  async function whole(over: Partial<ComputerUseDeps> = {}) {
    const cu = await allowedService(over)
    await cu.pick('s1', 'whole-screen')
    return cu
  }

  test('the person gives it and takes it back; a window, nothing or turning the chat off ends it', async () => {
    const cu = await allowedService()
    await cu.pick('s1', { pid: 10, windowId: 100 })
    expect(await cu.pick('s1', 'whole-screen')).toEqual({ target: null, wholeScreen: true })
    expect((await cu.pick('s1', { pid: 10, windowId: 100 })).wholeScreen).toBeUndefined()
    await cu.pick('s1', 'whole-screen')
    expect(await cu.pick('s1', null)).toEqual({ target: null })
    await cu.pick('s1', 'whole-screen')
    expect((await cu.setChat('s1', true)).wholeScreen).toBe(true)
    expect((await cu.setChat('s1', false)).wholeScreen).toBeUndefined()
    expect((await cu.setChat('s1', true)).wholeScreen).toBeUndefined()
  })

  test('holds for that chat only', async () => {
    const cu = await whole()
    sessions.set('s2', { status: 'working', title: 'Other' })
    expect(text(await cu.call('s1', 'get_desktop_state', {}))).toBe('get_desktop_state done')
    expect(text(await cu.call('s2', 'get_desktop_state', {}))).toMatch(/Only the person can give it/)
    expect(text(await cu.call('s2', 'click', { pid: 10, window_id: 100, x: 1, y: 1 }))).toMatch(/No window is picked/)
  })

  test('an agent that may pick its window still cannot give itself the whole screen', async () => {
    const cu = await allowedService()
    project = { computerUse: 'on', computerUseAgentPick: true } as Project
    answers = ['allow', 'allow']
    expect(text(await cu.call('s1', 'get_desktop_state', {}))).toMatch(/Only the person can give it/)
    await cu.call('s1', 'click', { pid: 20, window_id: 200, x: 1, y: 1 })
    expect(sessions.get('s1')?.computerUse?.wholeScreen).toBeUndefined()
    expect(asked.length).toBe(1)
  })

  test('looks and acts in any window without a card, and never in elevated or Zomfy windows', async () => {
    const cu = await whole()
    expect(text(await cu.call('s1', 'click', { pid: 10, window_id: 100, x: 1, y: 1 }))).toBe('click done')
    expect(text(await cu.call('s1', 'click', { pid: 20, window_id: 200, x: 1, y: 1 }))).toBe('click done')
    const before = actions().length
    for (const [pid, window_id] of [[30, 300], [41, 400]])
      for (const tool of ['click', 'get_window_state', 'scroll', 'type_text'])
        expect(text(await cu.call('s1', tool, { pid, window_id, x: 1, y: 1, text: 'a' }))).toMatch(/cannot be used/)
    expect(text(await cu.call('s1', 'click', { scope: 'desktop', x: 1, y: 1 }))).toMatch(/never by screen coordinates/)
    expect(actions().length).toBe(before)
    expect(asked).toEqual([])
    expect(text(await cu.call('s1', 'list_windows', {}))).not.toMatch(/regedit|DevTools/)
  })

  test('foreground and passwords still ask, naming the window', async () => {
    const cu = await whole()
    await cu.call('s1', 'get_window_state', { window_id: 100 })
    await cu.call('s1', 'click', { window_id: 100, x: 1, y: 1, delivery_mode: 'foreground' })
    await cu.call('s1', 'type_text', { element_token: 's00000001:1', text: 'secret' })
    expect(asked.map((a) => a.toolCall.title)).toEqual(['Bring notepad.exe · Notes to the front for click', 'Type into a password field in notepad.exe · Notes'])
    expect(actions().map((c) => c.name)).toEqual(['get_window_state'])
  })

  test('its looks need no approval of the agent either; nothing else is answered', async () => {
    const cu = await allowedService()
    expect(cu.readsFreely('s1', 'get_window_state')).toBe(false)
    await cu.pick('s1', 'whole-screen')
    for (const tool of ['list_windows', 'get_window_state', 'get_desktop_state', 'zoom']) expect(cu.readsFreely('s1', tool)).toBe(true)
    for (const tool of ['click', 'type_text', 'launch_app']) expect(cu.readsFreely('s1', tool)).toBe(false)
    await cu.setAllowed(false)
    expect(cu.readsFreely('s1', 'get_window_state')).toBe(false)
  })

  test('the desktop picture is offered as something to look at, without its file', async () => {
    const tool = (await (await allowedService()).offeredTools()).find((t) => t.name === 'get_desktop_state')
    expect(tool?.description).toMatch(/not for acting/)
    expect(Object.keys(tool?.inputSchema?.properties ?? {})).not.toContain('screenshot_out_file')
  })
})

describe('right before a foreground call is sent', () => {
  const foreground = { window_id: 100, x: 1, y: 1, delivery_mode: 'foreground' }
  const sent = () => actions().filter((c) => c.name !== 'get_window_state')

  async function read(pick: { pid: number; windowId: number } | 'whole-screen', over: Partial<ComputerUseDeps> = {}) {
    const cu = await allowedService(over)
    await cu.pick('s1', pick)
    await cu.call('s1', 'get_window_state', { window_id: 100 })
    answers = ['allow', 'allow']
    return cu
  }

  for (const pick of [{ pid: 10, windowId: 100 }, 'whole-screen'] as const) {
    test(`a point outside the window is not sent (${typeof pick === 'string' ? pick : 'one window'})`, async () => {
      const cu = await read(pick)
      expect(text(await cu.call('s1', 'click', { ...foreground, x: 900 }))).toMatch(/outside the window/)
      expect(sent()).toEqual([])
    })

    test(`nothing is sent while a Zomfy window would take the pointer (${typeof pick === 'string' ? pick : 'one window'})`, async () => {
      const cu = await read(pick)
      covered = (_id, raised) => !raised
      expect(text(await cu.call('s1', 'scroll', foreground))).toMatch(/Zomfy's own windows is in front/)
      expect(text(await cu.call('s1', 'click', foreground))).toBe('click done')
      covered = () => true
      answers = ['allow']
      expect(text(await cu.call('s1', 'click', foreground))).toMatch(/Zomfy's own windows is in front/)
      expect(sent().length).toBe(1)
    })
  }

  test('what the person took back while the card waited is not sent', async () => {
    const cu: ComputerUse = await read('whole-screen', {
      ask: async () => {
        await cu.pick('s1', { pid: 20, windowId: 200 })
        return { outcome: { outcome: 'selected', optionId: 'allow' } }
      },
    })
    expect(text(await cu.call('s1', 'click', foreground))).toMatch(/cannot be used/)
    expect(sent()).toEqual([])
  })
})

describe('Stop', () => {
  test('ends the running call, the driver and the turn', async () => {
    const cu = await allowedService()
    await cu.pick('s1', { pid: 10, windowId: 100 })
    let release: () => void = () => undefined
    const running = cu.call('s1', 'click', { x: 1, y: 1 })
    await Bun.sleep(5)
    const driver = drivers.at(-1)!
    driver.hold = new Promise<void>((r) => (release = r))
    const second = cu.call('s1', 'click', { x: 2, y: 2 })
    await running
    await Bun.sleep(5)
    expect(cu.stop()).toEqual(['s1'])
    release()
    expect(text(await second)).toBe('Stopped by the person.')
    expect(aborted).toEqual(['s1'])
    expect(driver.closed).toBe(true)
  })

  test('turning the chat off stops it', async () => {
    const cu = await allowedService()
    project = { computerUse: 'ask' } as Project
    await cu.setChat('s1', true)
    await cu.setChat('s1', false)
    expect(cu.enabledFor('s1')).toBe(false)
  })
})
