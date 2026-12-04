import { describe, expect, test } from 'bun:test'
import { userDataDirOf, usesProfile } from '../scripts/preview-browser.ts'

// `preview.ts stop` ends the browser processes that use the slot's profile folder, and only those:
// never another slot's, never the person's own Edge.

const slot7 = 'C:\\Users\\me\\AppData\\Local\\Temp\\zomfy-preview-7\\browser'
const edge = '"C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"'

describe('a preview slot browser', () => {
  test('is found by its quoted or bare --user-data-dir', () => {
    expect(userDataDirOf(`${edge} --headless=new --user-data-dir="${slot7}" --no-first-run`)).toBe(slot7)
    expect(userDataDirOf(`${edge} --type=renderer --user-data-dir=${slot7} --field-trial-handle=1`)).toBe(slot7)
    expect(userDataDirOf(`${edge} --no-startup-window`)).toBeNull()
  })

  test("matches the slot's own folder, in any letter case on Windows", () => {
    expect(usesProfile(`${edge} --user-data-dir="${slot7}"`, slot7, true)).toBe(true)
    expect(usesProfile(`${edge} --user-data-dir="${slot7.toUpperCase()}"`, slot7, true)).toBe(true)
    expect(usesProfile(`${edge} --user-data-dir="${slot7}\\"`, slot7, true)).toBe(true)
  })

  test("never matches another slot's folder, a longer name, or Edge without a profile flag", () => {
    expect(usesProfile(`${edge} --user-data-dir="${slot7.replace('preview-7', 'preview-8')}"`, slot7, true)).toBe(false)
    expect(usesProfile(`${edge} --user-data-dir="${slot7}-old"`, slot7, true)).toBe(false)
    expect(usesProfile(`${edge} --user-data-dir="C:\\Users\\me\\AppData\\Local\\Microsoft\\Edge\\User Data"`, slot7, true)).toBe(false)
    expect(usesProfile(`${edge} --profile-directory=Default`, slot7, true)).toBe(false)
  })

  test('compares case-sensitively elsewhere', () => {
    expect(usesProfile('chromium --user-data-dir=/tmp/zomfy-preview-7/browser', '/tmp/zomfy-preview-7/browser', false)).toBe(true)
    expect(usesProfile('chromium --user-data-dir=/tmp/Zomfy-preview-7/browser', '/tmp/zomfy-preview-7/browser', false)).toBe(false)
  })
})
