import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import type { ThreadRecord } from '../src/features/threads'
import type { ProjectRef } from '../src/features/projects'
import { projectThreadsToOpen } from '../src/lib/project-threads-to-open'

// The "+" quick pick's Threads branch (docs/specs/new-tab-menu-and-pins.md, "Opening a thread of the project").

const thread = (id: string, over: Partial<ThreadRecord> = {}): ThreadRecord =>
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the fields the list reads.
  ({ id, title: id, hostId: 'local', folderId: 'w1', projectId: 'p1', createdAt: 1, turnStartedAt: null, ...over }) as ThreadRecord

const p1: ProjectRef = { hostId: 'local', projectId: 'p1' }
const byIds = (a: ProjectRef, b: ProjectRef) => a.hostId === b.hostId && a.projectId === b.projectId

describe("the project's threads the + offers", () => {
  test('latest first: a running turn, else the last activity, else when it was made', () => {
    const list = projectThreadsToOpen(
      [thread('old', { createdAt: 5 }), thread('active', { lastActivityAt: 50 }), thread('running', { turnStartedAt: 90, lastActivityAt: 10 })],
      p1,
      byIds
    )
    expect(list.map((t) => t.id)).toEqual(['running', 'active', 'old'])
  })

  test("only the project's own, and none archived, beside, from a workflow or the Master, nor the Manager", () => {
    const list = projectThreadsToOpen(
      [
        thread('mine'),
        thread('other', { projectId: 'p2' }),
        thread('quick', { projectId: null }),
        thread('archived', { archived: true }),
        thread('side', { sideOf: 'mine' }),
        thread('step', { origin: 'workflow' }),
        thread('master', { origin: 'master' }),
        thread('manager', { role: 'manager' }),
        thread('helper', { parentId: 'mine' })
      ],
      p1,
      byIds
    )
    expect(list.map((t) => t.id).sort()).toEqual(['helper', 'mine'])
  })

  test("the project's threads on its other hosts too", () => {
    const sameEverywhere = (a: ProjectRef, b: ProjectRef) => (a.projectId === 'p1' || a.projectId === 'wp1') && (b.projectId === 'p1' || b.projectId === 'wp1')
    const list = projectThreadsToOpen([thread('here'), thread('wsl', { hostId: 'wsl:Ubuntu', projectId: 'wp1' })], p1, sameEverywhere)
    expect(list.map((t) => t.id).sort()).toEqual(['here', 'wsl'])
  })
})

describe('picking one', () => {
  // In a process of its own: the scenario loads the navigation with browser globals, which bun would keep for every file.
  test('opens it as a tab of this pane, or brings its tab to the front where it is', async () => {
    const child = Bun.spawn([process.execPath, 'test', './tests/open-thread-in-pane.scenario.ts'], {
      cwd: join(import.meta.dir, '..'),
      stdout: 'pipe',
      stderr: 'pipe',
      windowsHide: true
    })
    const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    if (exit !== 0) console.error(out + err)
    expect(exit).toBe(0)
    expect(err).toMatch(/\b2 pass\b/)
  }, 60_000)
})
