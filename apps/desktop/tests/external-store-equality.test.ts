import { describe, expect, test } from 'bun:test'
import React from 'react'
import { createExternalStore, keepIfEqual, shallowEqual } from '../src/stores/external-store.ts'

// A selector that builds a new array each time would re-render its component on every store change;
// with an equality it keeps the previous array while the contents are the same.

/** Renders `hook` several times with refs that persist between renders, as React does. */
function renderTimes<T>(hook: () => T, times: number): T[] {
  const internals = (React as unknown as Record<string, { H: unknown }>).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE!
  const before = internals.H
  const refs: { current: unknown }[] = []
  let index = 0
  internals.H = {
    useRef: (initial: unknown) => (refs[index++] ??= { current: initial }),
    useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot()
  }
  try {
    return Array.from({ length: times }, () => {
      index = 0
      return hook()
    })
  } finally {
    internals.H = before
  }
}

describe('shallowEqual', () => {
  test('compares arrays item by item and objects key by key', () => {
    const a = { id: 'a' }
    expect(shallowEqual([a, 1], [a, 1])).toBe(true)
    expect(shallowEqual([a], [{ id: 'a' }])).toBe(false)
    expect(shallowEqual([a], [a, a])).toBe(false)
    expect(shallowEqual({ x: a, y: 2 }, { y: 2, x: a })).toBe(true)
    expect(shallowEqual({ x: a }, { x: a, y: undefined })).toBe(false)
    expect(shallowEqual([], {})).toBe(false)
    expect(shallowEqual(null, null)).toBe(true)
    expect(shallowEqual<unknown>(null, {})).toBe(false)
  })
})

describe('keepIfEqual', () => {
  test('hands back the previous value only when an equality says it is the same', () => {
    const last = { current: null as { value: number[] } | null }
    const first = keepIfEqual(last, [1, 2], shallowEqual)
    expect(keepIfEqual(last, [1, 2], shallowEqual)).toBe(first)
    const changed = keepIfEqual(last, [1, 3], shallowEqual)
    expect(changed).toEqual([1, 3])
    expect(changed).not.toBe(first)
    const plain = keepIfEqual(last, [1, 3], undefined)
    expect(plain).not.toBe(changed)
  })
})

describe('store.use with an equality', () => {
  test('a new but equal selection keeps the object from the last render', () => {
    const item = { id: 'a' }
    const store = createExternalStore({ items: [item], other: 0 })
    const [first, second] = renderTimes(() => store.use((s) => s.items.filter(() => true), shallowEqual), 2)
    expect(second).toBe(first!)
  })

  test('without one, each render gets what the selector returned', () => {
    const store = createExternalStore({ items: [{ id: 'a' }] })
    const [first, second] = renderTimes(() => store.use((s) => s.items.filter(() => true)), 2)
    expect(second).not.toBe(first!)
    expect(second).toEqual(first!)
  })

  test('a changed selection comes through', () => {
    const store = createExternalStore({ items: [{ id: 'a' }] })
    const select = () => store.use((s) => s.items.map((i) => i.id), shallowEqual)
    const [before] = renderTimes(select, 1)
    store.set({ items: [{ id: 'a' }, { id: 'b' }] })
    const [after] = renderTimes(select, 1)
    expect(before).toEqual(['a'])
    expect(after).toEqual(['a', 'b'])
  })
})
