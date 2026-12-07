import { describe, expect, test } from 'bun:test'
import { containsPoint, resolveSplitZone, zoneDepths, type Rect } from '../src/components/tab-layout/tab-drop-geometry'

// The drop zones of a pane (docs/specs/splitting-panes.md).

// A pane 1000 wide at x 100: tab strip 30 high, body below it, and a 300-wide right sidebar.
// Across: edge 56, ring to 250. Down the 600 px body: edge 56, ring to 150.
const pane: Rect = { left: 100, top: 50, width: 1000, height: 630 }
const body: Rect = { left: 100, top: 80, width: 700, height: 600 }
const sidebar: Rect = { left: 800, top: 50, width: 300, height: 630 }
const zone = (x: number, y: number, side: Rect | null = null) => {
  const found = resolveSplitZone(pane, body, { x, y }, side)
  return found && `${found.side} ${found.mode}`
}

describe('resolveSplitZone', () => {
  test('from the middle outwards: replace, half, equal', () => {
    expect([600, 349, 157, 155, 101].map((x) => zone(x, 380))).toEqual([null, 'left half', 'left half', 'left equal', 'left equal'])
    expect([600, 851, 1043, 1045].map((x) => zone(x, 380))).toEqual([null, 'right half', 'right half', 'right equal'])
    expect([380, 229, 137, 135].map((y) => zone(600, y))).toEqual([null, 'up half', 'up half', 'up equal'])
    expect([531, 623, 625].map((y) => zone(600, y))).toEqual(['down half', 'down half', 'down equal'])
  })

  test('a corner goes to the side it is nearer in proportion to the zones', () => {
    expect(zone(110, 100)).toBe('left equal')
    expect(zone(130, 85)).toBe('up equal')
    // In the ring of both: 100 of 250 across, 100 of 150 down.
    expect(zone(200, 180)).toBe('left half')
    expect(zone(320, 160)).toBe('up half')
    // At the left edge, though nearer the top in the ring's measure.
    expect(zone(150, 160)).toBe('left equal')
  })

  test('the sidebar is the right side, whatever the height: its edge at the pane edge', () => {
    expect([zone(820, 60, sidebar), zone(820, 380, sidebar), zone(820, 670, sidebar)]).toEqual(['right half', 'right half', 'right half'])
    expect(zone(1060, 380, sidebar)).toBe('right equal')
  })

  test('a body of no height has only sides', () => {
    expect(resolveSplitZone(pane, { ...body, height: 0 }, { x: 600, y: 80 })).toBeNull()
  })
})

test('each zone keeps a size a hand can hit; under 152 px the ring goes', () => {
  expect(zoneDepths(2000)).toEqual({ edge: 56, ring: 500 })
  expect(zoneDepths(200)).toEqual({ edge: 24, ring: 52 })
  const tight = zoneDepths(152)
  expect([tight.edge, tight.ring - tight.edge, 152 - 2 * tight.ring]).toEqual([24, 28, 48])
  expect(zoneDepths(100)).toEqual({ edge: 30, ring: 30 })
})

test('containsPoint includes the top-left edge and excludes the bottom-right one', () => {
  expect([containsPoint(sidebar, { x: 800, y: 50 }), containsPoint(sidebar, { x: 1100, y: 100 }), containsPoint(sidebar, { x: 799, y: 100 })]).toEqual([true, false, false])
})
