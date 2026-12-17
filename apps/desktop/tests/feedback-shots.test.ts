import { afterEach, describe, expect, test } from 'bun:test'
import { createBatches } from '../src/features/feedback/model/batches.ts'
import { createPacer, withinTime } from '../src/features/feedback/model/capture-limits.ts'
import { cropArea } from '../src/features/feedback/model/crop.ts'
import { keepPointerEvents, viewPrint } from '../src/features/feedback/model/views.ts'

// docs/specs/dev-feedback-overlay.md, "How a shot is taken": the feedback tool never holds the window.

const never = new Promise<string>(() => {})

describe('a shot has a time limit', () => {
  test('a capture that never answers gives no shot', async () => {
    expect(await withinTime(never, 10)).toBeNull()
  })

  test('a capture that fails gives no shot, and throws nothing', async () => {
    expect(await withinTime(Promise.reject(new Error('no web view')), 1000)).toBeNull()
  })

  test('a capture in time gives its shot', async () => {
    expect(await withinTime(Promise.resolve('png'), 1000)).toBe('png')
  })

  test('work on the page lets its timers run, and ends once it is given up', async () => {
    const stop = new AbortController()
    const pace = createPacer(stop.signal, 5)
    let steps = 0
    const work = (async () => {
      for (;;) {
        await pace()
        steps++
      }
    })()
    // Without a turn for other tasks this timer would never fire, and the window would be frozen.
    expect(await withinTime(work, 60)).toBeNull()
    expect(steps).toBeGreaterThan(0)
    stop.abort(new Error('late'))
    const ended = await work.catch((error: Error) => error.message)
    expect(ended).toBe('late')
  })
})

describe('shots run one at a time', () => {
  test('marks made while a shot runs share the next one', async () => {
    const taken: number[][] = []
    const shots = createBatches<number>(async (batch) => {
      taken.push(batch)
      await Bun.sleep(5)
    })
    for (const mark of [1, 2, 3]) shots.add(mark)
    await shots.settled()
    expect(taken).toEqual([[1], [2, 3]])
  })

  test('a shot that fails does not hold up the next, nor the sending', async () => {
    const taken: number[] = []
    const shots = createBatches<number>(async ([mark]) => {
      if (mark === 1) throw new Error('no shot')
      taken.push(mark!)
    })
    shots.add(1)
    shots.add(2)
    await shots.settled()
    expect(taken).toEqual([2])
  })
})

describe('a crop is cut at the scale of its shot', () => {
  const box = { x: 100, y: 50, width: 200, height: 40 }

  test.each([1, 1.25, 1.5, 2, 2.5])('at a display scale of %p', (scale) => {
    const area = cropArea({ width: 1920 * scale, height: 1080 * scale }, 1920, box, 24)
    expect(area).toEqual({ x: Math.floor(76 * scale), y: Math.floor(26 * scale), width: Math.ceil(324 * scale) - Math.floor(76 * scale), height: Math.ceil(114 * scale) - Math.floor(26 * scale) })
  })

  test('kept inside the shot, and none for a box outside it', () => {
    expect(cropArea({ width: 1000, height: 500 }, 1000, { x: -10, y: 480, width: 50, height: 100 }, 24)).toEqual({ x: 0, y: 456, width: 64, height: 44 })
    expect(cropArea({ width: 1000, height: 500 }, 1000, { x: 1200, y: 0, width: 50, height: 50 }, 24)).toBeNull()
  })
})

describe('looking at what is on screen', () => {
  const real = { document: globalThis.document, getComputedStyle: globalThis.getComputedStyle, location: globalThis.location, innerWidth: globalThis.innerWidth, innerHeight: globalThis.innerHeight }
  afterEach(() => void Object.assign(globalThis, real))

  /** A page behind an open modal dialog, counting the changes that would restyle all of it. */
  function pageBehindDialog() {
    const attributes = new Set<string>()
    const page = { restyles: 0 }
    const style = { get pointerEvents() { return 'none' }, set pointerEvents(_value: string) { page.restyles++ } }
    const body = { style, setAttribute: (name: string) => attributes.add(name), removeAttribute: (name: string) => attributes.delete(name) }
    const element = {}
    Object.assign(globalThis, {
      document: { body, elementFromPoint: () => element, elementsFromPoint: () => [element], querySelectorAll: () => [] },
      getComputedStyle: () => ({ pointerEvents: attributes.has('data-feedback-mode') ? 'auto' : 'none' }),
      location: { href: 'http://localhost/' },
      innerWidth: 1920,
      innerHeight: 1080,
    })
    return page
  }

  test('does not restyle the page behind a dialog, however often it looks', () => {
    const page = pageBehindDialog()
    const host = { setAttribute: () => {}, removeAttribute: () => {}, contains: () => false } as unknown as Element
    const restore = keepPointerEvents()
    for (let i = 0; i < 10; i++) viewPrint(host)
    expect(page.restyles).toBe(0)
    restore()
    viewPrint(host)
    expect(page.restyles).toBe(2)
  })
})
