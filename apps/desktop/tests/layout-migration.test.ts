import { expect, test } from 'bun:test'
import { migrateLayouts, type MigrationInput, type SavedLayout, type SavedTabGroup } from '../src/features/layout/model/layout-migration.ts'

// The saved-layout migration (docs/specs/project-panes.md, "Migration of saved layouts"; plan leaf P6a),
// on layouts like those the panes baseline (suite 4) leaves: projects app (main checkout w1, worktree w2)
// and docs (w3) on this computer, app's WSL checkout (w9) placed in the same catalog project, a quick
// thread's folder (wq), and a folder whose host is not back (wx).

const app = { hostId: 'local', projectId: 'p1' }
const docs = { hostId: 'local', projectId: 'p2' }
const appOnWsl = { hostId: 'wsl:Ubuntu', projectId: 'p9' }
const folders: Record<string, typeof app | null> = { w1: app, w2: app, w3: docs, w9: appOnWsl, wq: null }
const catalogId = (ref: typeof app | null) => (ref === null ? null : ref.projectId === 'p9' ? 'p1' : ref.projectId)

/** Tab ids name their folder: `s1@w1` is a thread in w1; `browser` and `start` belong to none. */
const input = (layouts: Record<string, SavedLayout>): MigrationInput => ({
  layouts,
  windowScope: 'window',
  folderOfTab: (id) => (id.includes('@') ? id.split('@')[1]! : null),
  projectOfFolder: (id) => (id in folders ? folders[id]! : undefined),
  sameProject: (a, b) => catalogId(a) === catalogId(b)
})
const group = (id: string, tabOrder: string[], activeTabId: string | null, recentTabIds = activeTabId ? [activeTabId] : []): SavedTabGroup => ({
  id,
  tabOrder,
  activeTabId,
  recentTabIds
})
const one = (g: SavedTabGroup): SavedLayout => ({ root: { type: 'leaf', groupId: g.id }, groups: { [g.id]: g }, focusedGroupId: g.id })

test('a pane takes its front tab project and keeps that project tabs, worktrees and other hosts included', () => {
  const { layouts, memory } = migrateLayouts(input({ window: one(group('g1', ['s1@w1', 's2@w2', 't2@w9', 's3@w3'], 's1@w1', ['s3@w3', 's1@w1'])) }))
  const pane = layouts.window!.groups.g1!
  expect(pane.project).toEqual(app)
  expect(pane.tabOrder).toEqual(['s1@w1', 's2@w2', 't2@w9'])
  expect(pane.recentTabIds).toEqual(['s1@w1'])
  expect(memory).toEqual([{ project: docs, tabOrder: ['s3@w3'], activeTabId: 's3@w3' }])
})

test('a browser tab in front: the pane takes its most recently shown tab project; browser tabs stay', () => {
  const { layouts, memory } = migrateLayouts(input({ window: one(group('g1', ['s1@w1', 's3@w3', 'browser'], 'browser', ['s1@w1', 's3@w3', 'browser'])) }))
  expect(layouts.window!.groups.g1).toMatchObject({ project: docs, tabOrder: ['s3@w3', 'browser'], activeTabId: 'browser' })
  expect(memory).toEqual([{ project: app, tabOrder: ['s1@w1'], activeTabId: 's1@w1' }])
})

test('a quick thread in front: No project; the project tabs go to their memory', () => {
  const { layouts, memory } = migrateLayouts(input({ window: one(group('g1', ['s1@w1', 's6@wq', 'browser'], 's6@wq')) }))
  expect(layouts.window!.groups.g1).toMatchObject({ project: null, tabOrder: ['s6@wq', 'browser'] })
  expect(memory).toEqual([{ project: app, tabOrder: ['s1@w1'], activeTabId: 's1@w1' }])
})

test('nothing to take: No project, and every tab stays', () => {
  const { layouts, memory } = migrateLayouts(input({ window: one(group('g1', ['browser', 'start'], 'start')) }))
  expect(layouts.window!.groups.g1).toMatchObject({ project: null, tabOrder: ['browser', 'start'] })
  expect(memory).toEqual([])
})

test('a tab of a folder the window does not know now stays where it is', () => {
  const { layouts } = migrateLayouts(input({ window: one(group('g1', ['s1@w1', 's7@wx'], 's1@w1')) }))
  expect(layouts.window!.groups.g1!.tabOrder).toEqual(['s1@w1', 's7@wx'])
})

test('two panes: each takes its own project; a project hidden in both is remembered from the focused pane first', () => {
  const left = group('g1', ['s1@w1', 's3@w3'], 's1@w1', ['s3@w3', 's1@w1'])
  const right = group('g2', ['s4@w3', 's5@w1'], 's4@w3', ['s5@w1', 's4@w3'])
  const layout: SavedLayout = {
    root: { type: 'split', direction: 'horizontal', first: { type: 'leaf', groupId: 'g1' }, second: { type: 'leaf', groupId: 'g2' } },
    groups: { g1: left, g2: right },
    focusedGroupId: 'g2'
  }
  const { layouts, memory } = migrateLayouts(input({ window: layout }))
  expect(layouts.window!.groups.g1).toMatchObject({ project: app, tabOrder: ['s1@w1'] })
  expect(layouts.window!.groups.g2).toMatchObject({ project: docs, tabOrder: ['s4@w3'] })
  expect(Object.keys(layouts.window!.groups)).toEqual(['g1', 'g2'])
  // The focused pane (g2) is migrated first: app's memory is its hidden app tab.
  expect(memory).toEqual([
    { project: app, tabOrder: ['s5@w1'], activeTabId: 's5@w1' },
    { project: docs, tabOrder: ['s3@w3'], activeTabId: 's3@w3' }
  ])
})

test("a pop-out window's or the floating panel's panes take that folder's project; nothing moves", () => {
  const { layouts, memory } = migrateLayouts(input({ w3: one(group('g9', ['s3@w3', 'browser'], 's3@w3')), wq: one(group('g8', ['s6@wq'], 's6@wq')) }))
  expect(layouts.w3!.groups.g9).toMatchObject({ project: docs, tabOrder: ['s3@w3', 'browser'] })
  expect(layouts.wq!.groups.g8).toMatchObject({ project: null, tabOrder: ['s6@wq'] })
  expect(memory).toEqual([])
})

test('the tree, the focused pane and the group order are kept as saved', () => {
  const saved = one(group('g1', ['s1@w1'], 's1@w1'))
  const { layouts } = migrateLayouts(input({ window: saved }))
  expect(layouts.window!.root).toBe(saved.root)
  expect(layouts.window!.focusedGroupId).toBe('g1')
})
