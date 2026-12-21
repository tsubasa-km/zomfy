import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// protocol-stream.scenario.ts (the daemon's protocol stream, pinned for the refactor; see
// docs/refactor/baseline.md) builds a whole harness agent, whose stores live in ZOMFY_HOME: it runs
// in a process of its own with a temporary home and fake agents. BASELINE_UPDATE=1 rewrites its
// snapshot, for an intended behaviour change only.
test('the daemon’s protocol stream matches the baseline', async () => {
  const home = await mkdtemp(join(tmpdir(), 'protocol-stream-'))
  try {
    const update = process.env.BASELINE_UPDATE === '1' ? ['--update-snapshots'] : []
    const child = Bun.spawn([process.execPath, 'test', ...update, './src/protocol-stream.scenario.ts'], {
      cwd: join(import.meta.dir, '..'),
      env: {
        ...process.env,
        ZOMFY_HOME: home,
        ZOMFY_SCENARIO: '1',
        // The person's home (the floating workspace, the Master's folder) is not part of the stream.
        HOME: join(home, 'user'),
        USERPROFILE: join(home, 'user'),
        CODEX_HOME: join(home, 'codex'),
        CLAUDE_CONFIG_DIR: join(home, 'claude')
      },
      stdout: 'pipe',
      stderr: 'pipe',
      windowsHide: true
    })
    const [exit, out, err] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    if (exit !== 0) console.error(out + err)
    expect(exit).toBe(0)
    expect(err).toMatch(/\b\d+ pass\b/)
    expect(err).toMatch(/\b0 fail\b/)
  } finally {
    await rm(home, { recursive: true, force: true }).catch(() => undefined)
  }
}, 120_000)
