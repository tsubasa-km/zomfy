import { expect, test } from 'bun:test'
import { hasInteractiveDesktop, integrityLevel, outOfReach } from './windows-desktop.ts'

// docs/specs/computer-use.md, "Where it runs": only a desktop a person sees; never elevated windows.

test('no desktop off Windows', () => {
  expect(hasInteractiveDesktop('linux')).toBe(false)
})

test.if(process.platform === 'win32')('reads this process integrity level, and the System process is out of reach', () => {
  const own = integrityLevel(process.pid)
  expect(own).toBeGreaterThanOrEqual(0x1000)
  expect(outOfReach(process.pid)).toBe(false)
  expect(outOfReach(4)).toBe(true)
})
