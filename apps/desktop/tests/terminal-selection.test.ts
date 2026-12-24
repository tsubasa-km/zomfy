import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test'
import { DOUBLE_CLICK_MS, linkKeyOf, trackLinkClicks, trackLinkKey } from '../src/components/terminal/terminal-links'
import { copySelection, fitKeepingSelection, keepSelectionFromMousePrograms } from '../src/components/terminal/terminal-selection'
import { textColumns } from '../src/lib/terminal-file-links'

// The rules behind selecting text in a terminal. How it looks on screen (glyphs on their cells, the highlight
// under the pointer) needs a browser: scripts/check-terminal-selection.ts.

/** An element whose window is another target, with the mouse events a test sends it. */
function fakeElement() {
  const view = new EventTarget()
  const element = Object.assign(new EventTarget(), { ownerDocument: { defaultView: view } })
  const fire = (target: EventTarget, type: string, props: object) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { stopped: false, ...props })
    const stop = event.stopPropagation.bind(event)
    event.stopPropagation = () => {
      event.stopped = true
      stop()
    }
    target.dispatchEvent(event)
    return event
  }
  return { element: element as unknown as HTMLElement, send: (type: string, props: object) => fire(element, type, props), release: () => fire(view, 'mouseup', {}), inWindow: (type: string, props: object) => fire(view, type, props) }
}

// docs/specs/terminal-links.md
describe('a link under the pointer', () => {
  const NONE = { ctrlKey: false, metaKey: false, shiftKey: false }
  const CTRL = { ...NONE, ctrlKey: true }
  const SHIFT = { ...NONE, shiftKey: true }
  const BOTH = { ...CTRL, shiftKey: true }
  beforeEach(() => void jest.useFakeTimers())
  afterEach(() => void jest.useRealTimers())

  /** A terminal with a web link and a path; `opened` is what its clicks opened so far. */
  const links = ({ selected = false, mouseTaken = false } = {}) => {
    const { element, send } = fakeElement()
    const clickLink = trackLinkClicks(element, { hasSelection: () => selected, mouseTaken: () => mouseTaken })
    const opened: string[] = []
    /** Presses at 10,10 and releases at `x`. */
    const click = (kind: 'web' | 'file', keys: typeof NONE, { x = 10, detail = 1, button = 0 } = {}) => {
      send('mousedown', { clientX: 10, clientY: 10, button, ...keys })
      clickLink({ clientX: x, clientY: 10, detail, button, ...keys } as MouseEvent, kind, () => opened.push(kind))
    }
    return { click, opened, send }
  }
  type Click = Parameters<ReturnType<typeof links>['click']>[2]
  /** Whether one click opens a web link and a path, once no second press can make it a double click. */
  const click = (keys: typeof NONE, how: Click = {}, terminal: Parameters<typeof links>[0] = {}) => {
    const { click: press, opened } = links(terminal)
    for (const kind of ['web', 'file'] as const) {
      press(kind, keys, how)
      jest.advanceTimersByTime(DOUBLE_CLICK_MS)
    }
    return { web: opened.includes('web'), file: opened.includes('file') }
  }

  test('opens on a click, and with a key held', () => {
    expect(click(NONE)).toEqual({ web: true, file: true })
    expect(click(CTRL, { x: 12 })).toEqual({ web: true, file: true })
    expect(click(SHIFT)).toEqual({ web: true, file: false })
    expect(click(BOTH)).toEqual({ web: true, file: true })
  })

  test('a plain click waits for a second press, a click with a key held does not', () => {
    const { click: press, opened } = links()
    press('web', NONE)
    jest.advanceTimersByTime(DOUBLE_CLICK_MS - 1)
    expect(opened).toEqual([])
    jest.advanceTimersByTime(1)
    expect(opened).toEqual(['web'])
    press('file', CTRL)
    expect(opened).toEqual(['web', 'file'])
  })

  test('a double click opens nothing, and neither does a click with a drag right after it', () => {
    const { click: press, opened } = links()
    press('web', NONE)
    jest.advanceTimersByTime(DOUBLE_CLICK_MS - 50)
    press('web', NONE, { detail: 2 })
    jest.advanceTimersByTime(1000)
    press('web', NONE)
    press('web', NONE, { x: 60 })
    jest.advanceTimersByTime(1000)
    expect(opened).toEqual([])
  })

  test('a drag over it, a double click and the other buttons open nothing, whatever the key', () => {
    for (const keys of [NONE, CTRL, SHIFT])
      for (const how of [{ x: 60 }, { detail: 2 }, { button: 1 }, { button: 2 }]) expect(click(keys, how)).toEqual({ web: false, file: false })
  })

  test('a plain click is the program\'s where one takes the mouse', () => {
    expect(click(NONE, {}, { mouseTaken: true })).toEqual({ web: false, file: false })
    expect(click(CTRL, {}, { mouseTaken: true })).toEqual({ web: true, file: true })
  })

  test('Shift+click with text selected moves the selection and opens nothing', () => {
    expect(click(SHIFT, {}, { selected: true })).toEqual({ web: false, file: false })
    expect(click(CTRL, {}, { selected: true })).toEqual({ web: true, file: true })
  })

  test('the held key is on the element, for the cursor', () => {
    const { element, send, inWindow } = fakeElement()
    const dataset = ((element as unknown as { dataset: Record<string, string> }).dataset = {} as Record<string, string>)
    const tracked = trackLinkKey(element)
    expect(dataset.linkKey).toBe('none')
    inWindow('keydown', CTRL)
    expect(dataset.linkKey).toBe('mod')
    inWindow('keyup', NONE)
    expect(dataset.linkKey).toBe('none')
    send('mousemove', SHIFT)
    expect(dataset.linkKey).toBe('shift')
    inWindow('blur', {})
    expect(dataset.linkKey).toBe('none')
    tracked.dispose()
    inWindow('keydown', CTRL)
    expect(dataset.linkKey).toBe('none')
    expect(linkKeyOf(BOTH)).toBe('mod')
  })
})

describe('a file link after wide text', () => {
  /** Cells as xterm keeps them: a wide character, then an empty cell of no width. */
  const line = (text: string) => {
    const cells = [...text].flatMap((ch) => (/[　-鿿\u{1f300}-\u{1faff}]/u.test(ch) ? [[ch, 2], ['', 0]] : [[ch, 1]])) as [string, number][]
    return { length: cells.length, getCell: (x: number) => ({ getChars: () => cells[x]![0], getWidth: () => cells[x]![1] }) } as unknown as Parameters<typeof textColumns>[0]
  }
  const at = (text: string, word: string) => textColumns(line(text), text.indexOf(word), text.indexOf(word) + word.length)

  test('its columns are the ones on screen', () => {
    expect(at('see README.md here', 'README.md')).toEqual({ start: 4, end: 13 })
    expect(at('日本語 README.md x', 'README.md')).toEqual({ start: 7, end: 16 })
    expect(at('😀 README.md', 'README.md')).toEqual({ start: 3, end: 12 })
    expect(at('x 資料.md', '資料.md')).toEqual({ start: 2, end: 9 })
  })
})

test('copying with nothing selected leaves the clipboard alone', () => {
  const written: string[] = []
  const write = (text: string) => void written.push(text)
  copySelection({ hasSelection: () => false, getSelection: () => '' }, write)
  expect(written).toEqual([])
  copySelection({ hasSelection: () => true, getSelection: () => 'abc' }, write)
  expect(written).toEqual(['abc'])
})

describe('a resize', () => {
  type Lines = string[]
  /** A terminal of plain lines; `resized` is what its resize does to the lines, the marker and the selection. */
  function terminal(lines: Lines, selection: { row: number; length: number }, resized: (t: { lines: Lines; markerRow: number; row: number | null }) => void) {
    const state = { lines, markerRow: -1, row: selection.row as number | null, length: selection.length }
    const text = () => (state.row === null ? '' : state.lines[state.row]!.slice(0, state.length))
    const xterm = {
      cols: 80,
      buffer: { active: { baseY: 0, cursorY: 5 } },
      getSelection: text,
      getSelectionPosition: () => (state.row === null ? undefined : { start: { x: 0, y: state.row }, end: { x: state.length, y: state.row } }),
      select: (_x: number, row: number, length: number) => Object.assign(state, { row, length }),
      clearSelection: () => (state.row = null),
      registerMarker: (offset: number) => {
        state.markerRow = 5 + offset
        return { get line() { return state.markerRow }, dispose() {} }
      }
    }
    fitKeepingSelection(xterm as unknown as Parameters<typeof fitKeepingSelection>[0], { fit: () => resized(state) })
    return { text: text(), row: state.row }
  }

  test('xterm drops the selection with a change of rows; it comes back', () => {
    expect(terminal(['one', 'two', 'three'], { row: 1, length: 3 }, (t) => (t.row = null))).toEqual({ text: 'two', row: 1 })
  })

  test('a line that moved as the ones above it rewrapped keeps its selection', () => {
    const rewrap = (t: { lines: Lines; markerRow: number }) => {
      t.lines = ['on', 'e', 'two', 'three']
      t.markerRow++
    }
    expect(terminal(['one', 'two', 'three'], { row: 1, length: 3 }, rewrap)).toEqual({ text: 'two', row: 2 })
  })

  test('text that is gone leaves no selection rather than one on other text', () => {
    expect(terminal(['one', 'two'], { row: 1, length: 3 }, (t) => (t.lines = ['one', 'xyz'])).row).toBeNull()
    expect(terminal(['one', 'two'], { row: 1, length: 3 }, (t) => (t.markerRow = -1)).row).toBeNull()
  })
})

describe('a program that takes the mouse', () => {
  type Handler = (params: (number | number[])[]) => boolean
  function setup(tracking: 'none' | 'vt200' | 'drag' | 'any') {
    const handlers: Record<string, Handler> = {}
    const state = { selected: false, written: [] as string[], onChange: () => {} }
    const modes = { mouseTrackingMode: tracking as string }
    const xterm = {
      modes,
      hasSelection: () => state.selected,
      onSelectionChange: (listener: () => void) => {
        state.onChange = listener
        return { dispose() {} }
      },
      write: (data: string) => void state.written.push(data),
      parser: {
        registerCsiHandler: (id: { final: string }, handler: Handler) => {
          handlers[id.final] = handler
          return { dispose() {} }
        }
      }
    }
    const dom = fakeElement()
    keepSelectionFromMousePrograms(xterm as unknown as Parameters<typeof keepSelectionFromMousePrograms>[0], dom.element)
    const select = (selected: boolean) => {
      state.selected = selected
      state.onChange()
    }
    return { ...dom, state, modes, select, set: (...params: number[]) => handlers.h!(params), reset: (...params: number[]) => handlers.l!(params) }
  }

  test('moving the pointer is reported only while nothing is selected', () => {
    const t = setup('any')
    expect(t.send('mousemove', { buttons: 0 }).stopped).toBe(false)
    t.select(true)
    expect(t.send('mousemove', { buttons: 0 }).stopped).toBe(true)
    expect(t.send('mousemove', { buttons: 1 }).stopped).toBe(false)
  })

  test('a right press on a selection is for the menu, and the program gets the others', () => {
    const t = setup('vt200')
    expect(t.send('mousedown', { button: 2 }).stopped).toBe(false)
    t.select(true)
    expect(t.send('mousedown', { button: 2 }).stopped).toBe(true)
    expect(t.send('mousedown', { button: 0, shiftKey: false }).stopped).toBe(false)
  })

  test('its modes sent again leave the selection, and a Shift+drag under way, alone', () => {
    const t = setup('any')
    expect(t.set(1003)).toBe(false)
    t.send('mousedown', { button: 0, shiftKey: true })
    expect([t.set(1000), t.set(1002), t.set(1003)]).toEqual([true, true, true])
    t.select(true)
    t.release()
    expect(t.set(1003)).toBe(true)
    t.select(false)
    expect(t.state.written).toEqual([])
    expect(t.set(1003)).toBe(false)
  })

  test('another mode waits for the selection to go, unless the mouse was let go of meanwhile', () => {
    const t = setup('any')
    t.select(true)
    expect(t.set(1000)).toBe(true)
    t.select(false)
    expect(t.state.written).toEqual(['\x1b[?1000h'])
    t.select(true)
    t.set(1000)
    expect(t.reset(1000)).toBe(false)
    t.select(false)
    expect(t.state.written).toHaveLength(1)
  })

  test('other modes, and the first mouse mode, go through as they come', () => {
    const t = setup('any')
    t.select(true)
    expect([t.set(1006), t.set(25), t.set(1000, 1006)]).toEqual([false, false, false])
    const plain = setup('none')
    plain.select(true)
    expect(plain.set(1003)).toBe(false)
  })
})
