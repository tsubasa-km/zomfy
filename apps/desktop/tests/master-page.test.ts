import { expect, test } from 'bun:test'
import { join } from 'node:path'

// In a process of its own: the scenario loads the navigation with browser globals, which bun would keep for every file.
test("the Master's chats show on its page, never as tabs", async () => {
  const child = Bun.spawn([process.execPath, 'test', './tests/master-page.scenario.ts'], {
    cwd: join(import.meta.dir, '..'),
    stdout: 'pipe',
    stderr: 'pipe',
    windowsHide: true
  })
  const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  if (exit !== 0) console.error(out + err)
  expect(exit).toBe(0)
  expect(err).toMatch(/\b6 pass\b/)
}, 60_000)
