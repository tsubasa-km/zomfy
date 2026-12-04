import { describe, expect, test } from 'bun:test'
import { createExternalStore } from '../src/stores/external-store.ts'

// Streamed chunks change a store many times a frame; listeners hear of them once, a frame later, while
// the state itself changes at once (as session-store's batchUntilFrame did).

describe('store.batchUntilFrame', () => {
  test('applies at once and tells the listeners once, about a frame later', async () => {
    const store = createExternalStore(0)
    let calls = 0
    store.subscribe(() => calls++)
    store.batchUntilFrame(() => store.set(1))
    store.batchUntilFrame(() => store.set(2))
    expect(store.get()).toBe(2)
    expect(calls).toBe(0)
    await Bun.sleep(40)
    expect(calls).toBe(1)
    store.set(3)
    expect(calls).toBe(2)
  })

  test('a frame that changed nothing tells nobody', async () => {
    const store = createExternalStore('same')
    let calls = 0
    store.subscribe(() => calls++)
    store.batchUntilFrame(() => store.set('same'))
    await Bun.sleep(40)
    expect(calls).toBe(0)
  })

  test('a change outside any frame is told at once', () => {
    const store = createExternalStore(0)
    let calls = 0
    store.subscribe(() => calls++)
    store.set(1)
    expect(calls).toBe(1)
  })
})
