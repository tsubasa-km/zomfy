import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// turn-reply-order.scenario.ts builds a whole harness agent, whose stores live in ZOMFY_HOME, and
// replaces the chat agents' launch specs with mock.module: it runs in a process of its own with a
// temporary home and the scripted ACP agent (docs/specs/turn-reply-after-its-updates.md).
test('a turn’s reply comes after the turn’s last update', async () => {
  const home = await mkdtemp(join(tmpdir(), 'turn-reply-order-'))
  try {
    const child = Bun.spawn([process.execPath, 'test', './src/turn-reply-order.scenario.ts'], {
      cwd: join(import.meta.dir, '..'),
      env: {
        ...process.env,
        ZOMFY_HOME: home,
        ZOMFY_SCENARIO: '1',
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
    expect(err).toMatch(/\b1 pass\b/)
    expect(err).toMatch(/\b0 fail\b/)
  } finally {
    await rm(home, { recursive: true, force: true }).catch(() => undefined)
  }
}, 120_000)
