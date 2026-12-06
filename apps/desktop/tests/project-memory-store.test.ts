import { beforeEach, expect, test } from 'bun:test'
import {
  forgetRememberedTabs,
  getProjectMemory,
  recallProjectTabs,
  rememberProjectTabs,
  restoreProjectMemory
} from '../src/features/layout/model/project-memory-store.ts'

// Each project's last pane's tabs (docs/specs/project-panes.md, "A project remembers its tabs"; plan P6b).
// app's checkouts on this computer (p1) and on WSL (p9) are one catalog project here.

const app = { hostId: 'local', projectId: 'p1' }
const appOnWsl = { hostId: 'wsl:Ubuntu', projectId: 'p9' }
const docs = { hostId: 'local', projectId: 'p2' }
const catalogId = (ref: typeof app | null) => (ref === null ? null : ref.projectId === 'p9' ? 'p1' : ref.projectId)
const same = (a: typeof app | null, b: typeof app | null) => catalogId(a) === catalogId(b)

beforeEach(() => restoreProjectMemory([]))

test('a project recalls the tabs it last remembered, through any of its locations', () => {
  rememberProjectTabs({ project: app, tabOrder: ['s1', 't1'], activeTabId: 't1' }, same)
  expect(recallProjectTabs(appOnWsl, same)).toEqual({ project: app, tabOrder: ['s1', 't1'], activeTabId: 't1' })
  expect(recallProjectTabs(docs, same)).toBeNull()
})

test('one entry per project, the pane that left last first, no tab lost; No project is a project too', () => {
  rememberProjectTabs({ project: app, tabOrder: ['s1'], activeTabId: 's1' }, same)
  rememberProjectTabs({ project: null, tabOrder: ['s6'], activeTabId: 's6' }, same)
  rememberProjectTabs({ project: appOnWsl, tabOrder: ['t2'], activeTabId: 't2' }, same)
  expect(getProjectMemory()).toEqual([
    { project: null, tabOrder: ['s6'], activeTabId: 's6' },
    { project: appOnWsl, tabOrder: ['t2', 's1'], activeTabId: 't2' }
  ])
})

test('a pane left empty leaves what the project remembers', () => {
  rememberProjectTabs({ project: docs, tabOrder: ['s3'], activeTabId: 's3' }, same)
  rememberProjectTabs({ project: docs, tabOrder: [], activeTabId: null }, same)
  expect(recallProjectTabs(docs, same)).toEqual({ project: docs, tabOrder: ['s3'], activeTabId: 's3' })
})

test('gone tabs leave every memory; the front falls to the first left; an emptied memory goes', () => {
  restoreProjectMemory([
    { project: app, tabOrder: ['s1', 's2', 't1'], activeTabId: 's2' },
    { project: docs, tabOrder: ['s3'], activeTabId: 's3' }
  ])
  forgetRememberedTabs(new Set(['s2', 's3']))
  expect(getProjectMemory()).toEqual([{ project: app, tabOrder: ['s1', 't1'], activeTabId: 's1' }])
})

test('forgetting tabs no memory holds changes nothing', () => {
  restoreProjectMemory([{ project: app, tabOrder: ['s1'], activeTabId: 's1' }])
  const before = getProjectMemory()
  forgetRememberedTabs(new Set(['zz']))
  expect(getProjectMemory()).toBe(before)
})
