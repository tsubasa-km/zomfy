import { describe, expect, test } from 'bun:test'
import { copySelection, fitKeepingSelection, keepSelectionFromMousePrograms, trackLinkClicks } from '../src/components/terminal/terminal-selection'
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
  return { element: element as unknown as HTMLElement, send: (type: string, props: object) => fire(element, type, props), release: () => fire(view, 'mouseup', {}) }
}

describe('a link under the pointer', () => {
  const release = (x: number, y: number, detail = 1) => ({ clientX: x, clientY: y, detail }) as MouseEvent

  test('a press and release in one place is a click', () => {
    const { element, send } = fakeElement()
    const isClick = trackLinkClicks(element)
    expect(isClick(release(10, 10))).toBe(false)
    send('mousedown', { clientX: 10, clientY: 10 })
    expect(isClick(release(12, 11))).toBe(true)
  })

  test('a drag over the link and the second press of a double click are not', () => {
    const { element, send } = fakeElement()
    const isClick = trackLinkClicks(element)
    send('mousedown', { clientX: 10, clientY: 10 })
    expect(isClick(release(60, 10))).toBe(false)
    expect(isClick(release(10, 10, 2))).toBe(false)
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
