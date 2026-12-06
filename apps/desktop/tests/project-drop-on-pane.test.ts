import { expect, test } from 'bun:test'
import { join } from 'node:path'

// The project drop scenario (tests/project-drop-on-pane.scenario.ts) runs in a process of its own: other test
// files replace session-store with module mocks, and bun keeps those for every file in the same process.
test('a project dropped on a pane switches it, or splits from an edge', async () => {
  const child = Bun.spawn([process.execPath, 'test', './tests/project-drop-on-pane.scenario.ts'], {
    cwd: join(import.meta.dir, '..'),
    stdout: 'pipe',
    stderr: 'pipe',
    windowsHide: true
  })
  const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  if (exit !== 0) console.error(out + err)
  expect(exit).toBe(0)
  expect(err).toMatch(/\b5 pass\b/)
  expect(err).toMatch(/\b0 fail\b/)
}, 60_000)
