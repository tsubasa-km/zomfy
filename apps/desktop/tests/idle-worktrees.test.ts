import { describe, expect, test } from 'bun:test'
import { idleWorktrees } from '../src/lib/idle-worktrees.ts'

const ws = [
  { id: 'main', hostId: 'local', projectId: 'p1', isPrimary: true },
  { id: 'feat-a', hostId: 'local', projectId: 'p1' },
  { id: 'feat-b', hostId: 'local', projectId: 'p1' },
  { id: 'remote-c', hostId: 'wsl', projectId: 'p1-wsl' },
  { id: 'other', hostId: 'local', projectId: 'p2' }
]
const members = [
  { hostId: 'local', id: 'p1' },
  { hostId: 'wsl', id: 'p1-wsl' }
]

describe("a project's worktrees no thread works in", () => {
  test('lists worktrees without a live thread, on every host of the project', () => {
    const sessions = [{ workspaceId: 'feat-a' }]
    expect(idleWorktrees(ws, members, sessions).map((w) => w.id)).toEqual(['feat-b', 'remote-c'])
  })

  test('never lists the main checkout, or another project', () => {
    expect(idleWorktrees(ws, members, []).map((w) => w.id)).not.toContain('main')
    expect(idleWorktrees(ws, members, []).map((w) => w.id)).not.toContain('other')
  })

  test('a worktree whose only threads are archived counts as having none', () => {
    const sessions = [{ workspaceId: 'feat-a', archived: true }, { workspaceId: 'feat-b' }, { workspaceId: 'remote-c' }]
    expect(idleWorktrees(ws, members, sessions).map((w) => w.id)).toEqual(['feat-a'])
  })

  test('none when every worktree has a thread', () => {
    const sessions = [{ workspaceId: 'feat-a' }, { workspaceId: 'feat-b' }, { workspaceId: 'remote-c' }]
    expect(idleWorktrees(ws, members, sessions)).toEqual([])
  })
})
