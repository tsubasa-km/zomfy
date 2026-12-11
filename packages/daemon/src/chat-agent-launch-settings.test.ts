import { expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('Codex uses ACP for legacy settings and saves the host selection alongside launch overrides', async () => {
  const home = await mkdtemp(join(tmpdir(), 'codex-launch-settings-'))
  const file = join(home, 'chat-agents.json')
  try {
    await writeFile(file, JSON.stringify({ codex: { command: 'custom-codex-acp', env: {} } }))
    // Load the settings in a fresh process so the test never reads the developer's agent settings.
    const script = `
      import { chatAgentLaunch, updateChatAgentLaunch } from './src/chat-agent-launch-settings.ts'
      const before = await chatAgentLaunch('codex')
      await Promise.all([
        updateChatAgentLaunch('codex', { codexConnection: 'app-server' }),
        updateChatAgentLaunch('codex', { env: { name: 'CODEX_HOME', value: 'test-profile' } })
      ])
      console.log(JSON.stringify({ before, after: await chatAgentLaunch('codex') }))
    `
    const child = Bun.spawn([process.execPath, '--eval', script], {
      cwd: join(import.meta.dir, '..'),
      env: { ...process.env, ZOMFY_HOME: home },
      stdout: 'pipe',
      stderr: 'inherit',
      windowsHide: true
    })
    const [exit, output] = await Promise.all([child.exited, new Response(child.stdout).json()])
    expect(exit).toBe(0)
    const after = { command: 'custom-codex-acp', env: { CODEX_HOME: 'test-profile' }, codexConnection: 'app-server' }
    expect(output).toEqual({
      before: { command: 'custom-codex-acp', env: {}, codexConnection: 'acp' },
      after
    })
    expect((await Bun.file(file).json()).codex).toEqual(after)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}, 15_000)

test("Codex keeps a Direct command apart from its ACP command, and only Codex has one", async () => {
  const home = await mkdtemp(join(tmpdir(), 'codex-direct-command-'))
  const file = join(home, 'chat-agents.json')
  try {
    await writeFile(file, JSON.stringify({ codex: { command: 'custom-codex-acp', env: {} } }))
    const script = `
      import { chatAgentLaunch, updateChatAgentLaunch } from './src/chat-agent-launch-settings.ts'
      await updateChatAgentLaunch('codex', { appServerCommand: '  C:/tools/codex.exe ' })
      const set = await chatAgentLaunch('codex')
      const refused = await updateChatAgentLaunch('gemini', { appServerCommand: 'x' }).then(() => false, () => true)
      await updateChatAgentLaunch('codex', { appServerCommand: null })
      console.log(JSON.stringify({ set, refused, cleared: await chatAgentLaunch('codex') }))
    `
    const child = Bun.spawn([process.execPath, '--eval', script], {
      cwd: join(import.meta.dir, '..'),
      env: { ...process.env, ZOMFY_HOME: home },
      stdout: 'pipe',
      stderr: 'inherit',
      windowsHide: true
    })
    const [exit, output] = await Promise.all([child.exited, new Response(child.stdout).json()])
    expect(exit).toBe(0)
    expect(output).toEqual({
      set: { command: 'custom-codex-acp', env: {}, codexConnection: 'acp', appServerCommand: 'C:/tools/codex.exe' },
      refused: true,
      cleared: { command: 'custom-codex-acp', env: {}, codexConnection: 'acp' }
    })
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}, 15_000)

test("Command Code, Codex, OpenCode and Antigravity keep a default model; other agents do not have one", async () => {
  const home = await mkdtemp(join(tmpdir(), 'command-code-launch-settings-'))
  try {
    const script = `
      import { chatAgentLaunch, updateChatAgentLaunch } from './src/chat-agent-launch-settings.ts'
      await updateChatAgentLaunch('command-code', { defaultModel: '  claude-sonnet-5-5 ' })
      const set = await chatAgentLaunch('command-code')
      const refused = await updateChatAgentLaunch('gemini', { defaultModel: 'x' }).then(() => false, () => true)
      const refusedSpaces = await updateChatAgentLaunch('command-code', { defaultModel: 'a b' }).then(() => false, () => true)
      await updateChatAgentLaunch('codex', { defaultModel: 'gpt-5.4-mini' })
      await updateChatAgentLaunch('opencode', { defaultModel: 'anthropic/claude-sonnet-4-5' })
      await updateChatAgentLaunch('antigravity', { defaultModel: 'gemini-4-hydrogen' })
      const others = { codex: await chatAgentLaunch('codex'), opencode: await chatAgentLaunch('opencode'), antigravity: await chatAgentLaunch('antigravity') }
      await updateChatAgentLaunch('command-code', { defaultModel: null })
      console.log(JSON.stringify({ set, refused, refusedSpaces, others, cleared: await chatAgentLaunch('command-code') }))
    `
    const child = Bun.spawn([process.execPath, '--eval', script], {
      cwd: join(import.meta.dir, '..'),
      env: { ...process.env, ZOMFY_HOME: home },
      stdout: 'pipe',
      stderr: 'inherit',
      windowsHide: true
    })
    const [exit, output] = await Promise.all([child.exited, new Response(child.stdout).json()])
    expect(exit).toBe(0)
    expect(output).toEqual({
      set: { command: null, env: {}, defaultModel: 'claude-sonnet-5-5' },
      refused: true,
      refusedSpaces: true,
      others: {
        codex: { command: null, env: {}, codexConnection: 'acp', defaultModel: 'gpt-5.4-mini' },
        opencode: { command: null, env: {}, defaultModel: 'anthropic/claude-sonnet-4-5' },
        antigravity: { command: null, env: {}, defaultModel: 'gemini-4-hydrogen' }
      },
      cleared: { command: null, env: {} }
    })
  } finally {
    await rm(home, { recursive: true, force: true })
  }
}, 15_000)
