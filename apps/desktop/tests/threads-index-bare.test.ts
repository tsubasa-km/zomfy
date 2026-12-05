import { expect, test } from 'bun:test'
import { join } from 'node:path'

// The threads feature's public entry loads with no browser around it: no window, document or
// localStorage, and nothing left running (a timer, a listener) by importing it. Its pure parts (a
// thread's place and project) are then usable from pure modules and their tests. Run in a process of
// its own, so no other test file's globals stand in for the browser.
test('@/features/threads imports in a bare process and leaves nothing running', async () => {
  const script = [
    "if (typeof window !== 'undefined' || typeof document !== 'undefined' || typeof localStorage !== 'undefined') throw new Error('not bare')",
    "const threads = await import('@/features/threads')",
    "const place = threads.placeOfThread({ id: 't', hostId: 'local', workspaceId: 'w', cwd: '/w' })",
    "if (place.folderId !== 'w' || typeof threads.projectOfThread !== 'function') throw new Error('bad exports')",
    "console.log('loaded')"
  ].join('\n')
  const child = Bun.spawn([process.execPath, '-e', script], { cwd: join(import.meta.dir, '..'), stdout: 'pipe', stderr: 'pipe', windowsHide: true })
  const timeout = setTimeout(() => child.kill(), 20_000)
  const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  clearTimeout(timeout)
  if (exit !== 0) console.error(err)
  expect(exit).toBe(0)
  expect(out).toContain('loaded')
}, 30_000)
