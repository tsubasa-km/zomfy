import { expect, test } from 'bun:test'
import { join } from 'node:path'

// The desktop baseline (docs/refactor/baseline.md) runs in a process of its own: other test files
// replace session-store and daemon-connection with module mocks, and bun keeps those for every
// file in the same process. BASELINE_UPDATE=1 rewrites its snapshots, after a change that is
// meant to change behaviour.
test('desktop store replay and selectors match the baseline', async () => {
  const child = Bun.spawn(
    [process.execPath, 'test', './tests/baseline/desktop-replay.scenario.ts', ...(process.env.BASELINE_UPDATE === '1' ? ['--update-snapshots'] : [])],
    {
      cwd: join(import.meta.dir, '..'),
      env: { ...process.env, ZOMFY_BASELINE: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
      windowsHide: true
    }
  )
  const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  if (exit !== 0) console.error(out + err)
  expect(exit).toBe(0)
  expect(err).toMatch(/\b\d+ pass\b/)
  expect(err).toMatch(/\b0 fail\b/)
}, 60_000)
