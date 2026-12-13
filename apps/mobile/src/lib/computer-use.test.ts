import { describe, expect, test } from 'bun:test'
import type { ComputerUseWindow } from '@zomfy/protocol'
import { operating, targetName } from './computer-use'

const notepad: ComputerUseWindow = {
  pid: 10,
  windowId: 20,
  title: 'notes.txt - Notepad',
  app: 'notepad.exe',
  minimized: false,
  bounds: { x: 0, y: 0, width: 800, height: 600 }
}

describe("a chat's computer use on the phone", () => {
  test('the mark shows while a call runs or a card waits, not while idle or off', () => {
    expect(operating({ computerUse: { on: true, target: notepad, activity: 'acting' } })).toBe('acting')
    expect(operating({ computerUse: { on: true, target: notepad, activity: 'asking' } })).toBe('asking')
    expect(operating({ computerUse: { on: true, target: notepad, activity: 'idle' } })).toBeNull()
    expect(operating({ computerUse: { on: true, target: notepad } })).toBeNull()
    expect(operating({})).toBeNull()
    expect(operating(null)).toBeNull()
  })

  test("the target's name: its title, else its program", () => {
    expect(targetName({ computerUse: { target: notepad } })).toBe('notes.txt - Notepad')
    expect(targetName({ computerUse: { target: { ...notepad, title: '  ' } } })).toBe('notepad.exe')
    expect(targetName({ computerUse: { target: null } })).toBeNull()
    expect(targetName({})).toBeNull()
  })
})
