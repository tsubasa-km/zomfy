import { expect, test } from 'bun:test'
import { defaultShellFirst, matchEntry, matchLabel, pushRecent, searchRows, cascadeKey, cascadeNodes, type CascadeLevel, type PickEntry, type PickNode } from '../src/lib/new-tab-pick.ts'

test('matching ranks a start before a word start, a substring and a scattered match', () => {
  expect(matchLabel('New Terminal…', 'new')).toEqual({ rank: 0, indices: [0, 1, 2] })
  expect(matchLabel('New Terminal…', 'term')?.rank).toBe(1)
  expect(matchLabel('Explorer', 'plo')?.rank).toBe(2)
  expect(matchLabel('New Claude Thread', 'nct')).toEqual({ rank: 3, indices: [0, 4, 11] })
  expect(matchLabel('Browser', 'xyz')).toBeNull()
})

test('recent keeps the last five, most recent first, without repeats', () => {
  let recent: string[] = []
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'b']) recent = pushRecent(recent, id)
  expect(recent).toEqual(['b', 'f', 'e', 'd', 'c'])
})

test('a translated item is also found by its English keywords, with nothing marked', () => {
  const translated: PickEntry = { id: 'terminal', label: '新しいターミナル…', keywords: 'new terminal shell' }
  expect(matchEntry(translated, 'term')).toEqual({ rank: 1, indices: [] })
})

// The quick pick's tree (docs/specs/panes-as-workspaces.md).
const e = (id: string, label: string, keywords?: string): PickEntry => ({ id, label, ...(keywords ? { keywords } : {}) })
const tree: PickNode<PickEntry>[] = [
  { id: 'new-thread', label: 'New thread', entry: e('new-thread', 'New thread') },
  { id: 'pin:terminal', label: 'New Terminal…', entry: e('terminal', 'New Terminal…') },
  { id: 'scope:terminal', label: 'Terminal', children: [{ id: 'terminal', label: 'New Terminal…', entry: e('terminal', 'New Terminal…') }] },
  {
    id: 'scope:agent',
    label: 'Agent',
    children: [
      {
        id: 'provider:codex',
        label: 'Codex',
        children: [
          { id: 'chat:codex', label: 'New thread', entry: e('chat:codex', 'New Codex Thread') },
          { id: 'agent:codex', label: 'In a terminal', entry: e('agent:codex', 'Codex', 'codex agent cli terminal') }
        ]
      },
      { id: 'refresh-agents', label: 'Refresh Agents', entry: e('refresh-agents', 'Refresh Agents') }
    ]
  },
  { id: 'scope:panel', label: 'Panel', children: [{ id: 'browser', label: 'New Browser Tab', entry: e('browser', 'New Browser Tab') }] }
]
const ids = (rows: { node: { id: string } }[]) => rows.map((r) => r.node.id)

test('the top menu lists New thread, the pins and the branches; a branch lists its children', () => {
  expect(ids(cascadeNodes(tree, null).map((node) => ({ node })))).toEqual(['new-thread', 'pin:terminal', 'scope:terminal', 'scope:agent', 'scope:panel'])
  expect(cascadeNodes(tree, 'provider:codex').map((n) => n.id)).toEqual(['chat:codex', 'agent:codex'])
  expect(cascadeNodes(tree, 'gone')).toEqual([])
})

test('→ opens the highlighted branch beside it and moves in; ← and Escape close the deepest; Escape at the top closes', () => {
  const top: CascadeLevel[] = [{ branchId: null, highlight: 3 }]
  const agent = cascadeKey(tree, top, 'ArrowRight')
  expect(agent).toEqual([{ branchId: null, highlight: 3 }, { branchId: 'scope:agent', highlight: 0 }])
  const codex = cascadeKey(tree, agent as CascadeLevel[], 'Enter')
  expect((codex as CascadeLevel[]).at(-1)).toEqual({ branchId: 'provider:codex', highlight: 0 })
  // ↑/↓ act in the deepest menu, wrapping.
  expect((cascadeKey(tree, codex as CascadeLevel[], 'ArrowUp') as CascadeLevel[]).at(-1)!.highlight).toBe(1)
  expect(cascadeKey(tree, codex as CascadeLevel[], 'ArrowLeft')).toEqual(agent)
  expect(cascadeKey(tree, agent as CascadeLevel[], 'Escape')).toEqual(top)
  expect(cascadeKey(tree, top, 'Escape')).toBe('close')
  // → on a leaf, ← at the top: nothing.
  expect(cascadeKey(tree, [{ branchId: null, highlight: 0 }], 'ArrowRight')).toEqual([{ branchId: null, highlight: 0 }])
  expect(cascadeKey(tree, top, 'ArrowLeft')).toEqual(top)
  // A submenu opened by hovering has no highlight; ↓ starts at its first row.
  expect(cascadeKey(tree, [...top, { branchId: 'scope:agent', highlight: -1 }], 'ArrowDown')).toEqual([...top, { branchId: 'scope:agent', highlight: 0 }])
})

test('a query lists the matching leaves flat with their path, once each, pinned first among equals', () => {
  const rows = searchRows(tree, 'codex', { pins: [], recent: [] })
  expect(ids(rows)).toEqual(['agent:codex', 'chat:codex'])
  expect(rows[0]!.path).toEqual(['Agent', 'Codex'])
  // The pinned terminal is listed once, under its branch.
  const term = searchRows(tree, 'new t', { pins: ['terminal'], recent: [] })
  expect(ids(term).filter((id) => id === 'terminal' || id === 'pin:terminal')).toEqual(['terminal'])
  expect(term.find((r) => r.node.id === 'terminal')!.path).toEqual(['Terminal'])
  expect(ids(term)[0]).toBe('terminal')
  // Branches do not match on their own.
  expect(ids(searchRows(tree, 'panel', { pins: [], recent: [] }))).toEqual([])
})

test("a host's shells list its default first: the one its settings name, else the first found", () => {
  const shells = [{ id: 'pwsh' }, { id: 'cmd' }, { id: 'wsl:Ubuntu' }]
  expect(defaultShellFirst(shells, 'wsl:Ubuntu').map((s) => s.id)).toEqual(['wsl:Ubuntu', 'pwsh', 'cmd'])
  expect(defaultShellFirst(shells, null).map((s) => s.id)).toEqual(['pwsh', 'cmd', 'wsl:Ubuntu'])
  expect(defaultShellFirst(shells, 'gone').map((s) => s.id)).toEqual(['pwsh', 'cmd', 'wsl:Ubuntu'])
  expect(defaultShellFirst([], 'pwsh')).toEqual([])
})
