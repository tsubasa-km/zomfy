import { createHash } from 'node:crypto'
import * as acp from '@agentclientprotocol/sdk/unstable'
import type { ChatPermissionMode, CodexConnection } from '@zomfy/protocol'
import { stdinWriter } from './acp-agent-session.ts'
import { resolveChatAgent } from './chat-agent-launch-specs.ts'
import { forkCodexAppServer } from './codex-app-server-fork.ts'
import { UNKNOWN_CODEX_FORK_POINT, type CodexForkPoint } from './codex-fork-point.ts'
import { killTree, trackChild } from './process-tree.ts'
import { spawnEnvironment } from './user-environment.ts'

/** Use a separate connection so the fork cannot change the source's open agent session. */
export async function forkCodexConversation(
  sourceId: string,
  cwd: string,
  mode: ChatPermissionMode,
  env: Record<string, string>,
  point: CodexForkPoint | null
): Promise<{ id: string; connection: CodexConnection }> {
  const resolved = await resolveChatAgent('codex')
  if (resolved.status !== 'ready') throw new Error(resolved.detail)
  const connection = resolved.codexConnection ?? 'acp'
  const proc = Bun.spawn(resolved.argv, {
    cwd,
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'ignore',
    env: { ...(await spawnEnvironment()), ...resolved.env, ...env },
    windowsHide: true,
    detached: process.platform !== 'win32'
  })
  trackChild(proc)
  try {
    const input = stdinWriter(proc.stdin)
    const id = connection === 'app-server'
      ? await forkCodexAppServer(input, proc.stdout, sourceId, cwd, mode, point)
      : await forkCodexAcp(input, proc.stdout, sourceId, cwd, point)
    return { id, connection }
  } finally {
    const timer = setTimeout(() => {
      killTree(proc)
      if (proc.exitCode === null) proc.kill()
    }, 2_000)
    await Promise.resolve(proc.stdin.end()).catch(() => undefined)
    await proc.exited.finally(() => clearTimeout(timer))
  }
}

async function forkCodexAcp(
  input: WritableStream<Uint8Array>,
  output: ReadableStream<Uint8Array>,
  sourceId: string,
  cwd: string,
  point: CodexForkPoint | null
): Promise<string> {
  const client = acp.client({ name: 'zomfy' })
    .onRequest('session/request_permission', (): acp.RequestPermissionResponse => ({ outcome: { outcome: 'cancelled' } }))
    .onNotification('session/update', () => {})
    .connect(acp.ndJsonStream(input, output))
  const deadline = setTimeout(() => client.close(), 60_000)
  try {
    const init = await client.agent.request(acp.methods.agent.initialize, {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientInfo: { name: 'zomfy', title: 'Zomfy', version: '0.1.0' }
    })
    if (!init.agentCapabilities?.sessionCapabilities?.fork) {
      throw new Error('This Codex ACP adapter does not support thread forks')
    }
    // AIR fork points have been supported by codex-acp since 1.8.0. A different adapter could
    // silently ignore the extension and copy the whole conversation.
    const checkpoint = point ? acpCheckpoint(init.agentInfo, point) : null
    const result = await client.agent.request(acp.methods.agent.session.fork, {
      sessionId: sourceId,
      cwd,
      mcpServers: [],
      ...(checkpoint ? { _meta: { jetbrains: { air: { fork: checkpoint } } } } : {})
    })
    if (!result.sessionId || result.sessionId === sourceId) throw new Error('Codex returned an invalid forked session ID')
    return result.sessionId
  } finally {
    clearTimeout(deadline)
    client.close()
  }
}

function acpCheckpoint(info: { name: string; version: string } | null | undefined, point: CodexForkPoint) {
  const match = /^(\d+)\.(\d+)\.\d+(?:[-+].*)?$/.exec(info?.version ?? '')
  const major = Number(match?.[1])
  const minor = Number(match?.[2])
  const supportsPoint = major > 1 || (major === 1 && minor >= 8)
  if (info?.name !== '@agentclientprotocol/codex-acp' || !supportsPoint) {
    throw new Error('This Codex ACP adapter does not support forks from a message')
  }
  if (!point.messageId && !point.uniqueText) throw new Error(UNKNOWN_CODEX_FORK_POINT)
  return {
    version: 1,
    messageId: point.messageId ?? 'unrecorded',
    ...(point.uniqueText ? { messageFingerprint: `sha256:${createHash('sha256').update(point.text.trim()).digest('hex')}` } : {})
  }
}
