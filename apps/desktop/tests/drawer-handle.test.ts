import { describe, expect, test } from 'bun:test'
import { handleKeepsPointer, leftHandleSpot } from '../src/components/tab-layout/drawer-handle'

// A click aimed at the drawer's handle lands after a hover opened the drawer: it must not reach the drawer control
// that now sits where the handle was (docs/specs/drawer-edge-docking.md).
describe("the handle's spot over the open drawer", () => {
  test('keeps the pointer when the pointer opened the drawer there, by hovering or clicking', () => {
    expect(handleKeepsPointer('handle-hover')).toBe(true)
    expect(handleKeepsPointer('handle-click')).toBe(true)
  })

  test('does not when the keyboard or a shortcut opened it, where the pointer may be anywhere', () => {
    expect(handleKeepsPointer('keyboard')).toBe(false)
    expect(handleKeepsPointer('elsewhere')).toBe(false)
  })

  test('lets go once the pointer leaves it; a hover-shown drawer then closes later unless the pointer goes in', () => {
    expect(leftHandleSpot({ openOnClick: false, pinned: false })).toEqual({ keepsPointer: false, closeLater: true })
    expect(leftHandleSpot({ openOnClick: false, pinned: true })).toEqual({ keepsPointer: false, closeLater: false })
    expect(leftHandleSpot({ openOnClick: true, pinned: false })).toEqual({ keepsPointer: false, closeLater: false })
  })
})
