import { expect, test } from 'bun:test'
import { zomfyPids } from './zomfy-windows.ts'

// docs/specs/computer-use.md, "The whole screen": Zomfy's own windows are told by their process.

test("the app and its web view are Zomfy's; another app's web view is not", () => {
  const processes = new Map([
    [1, { ppid: null, name: 'explorer.exe' }],
    [10, { ppid: 1, name: 'Zomfy.exe' }],
    [11, { ppid: 10, name: 'msedgewebview2.exe' }],
    [20, { ppid: 1, name: 'zomfy-dev.exe' }],
    [30, { ppid: 1, name: 'teams.exe' }],
    [31, { ppid: 30, name: 'msedgewebview2.exe' }],
    [40, { ppid: 10, name: 'notepad.exe' }],
  ])
  expect([...zomfyPids(processes)]).toEqual([10, 11, 20])
})
