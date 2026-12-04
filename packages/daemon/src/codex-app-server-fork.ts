import { CODEX_MODE_POLICIES, CODEX_PERMISSION_MODES, type ChatPermissionMode } from '@zomfy/protocol'
import { CodexAppServerRpc, CodexRpcError, fields, list, string, type CodexFields } from './codex-app-server-rpc.ts'
import { UNKNOWN_CODEX_FORK_POINT, type CodexForkPoint } from './codex-fork-point.ts'

/** Fork without resuming the source or starting a turn in either conversation. */
export async function forkCodexAppServer(
  input: WritableStream<Uint8Array>,
  output: ReadableStream<Uint8Array>,
  sourceId: string,
  cwd: string,
  mode: ChatPermissionMode,
  point: CodexForkPoint | null
): Promise<string> {
  const rpc = new CodexAppServerRpc(input, output, async () => {}, async () => ({}), () => {})
  try {
    await rpc.request('initialize', {
      clientInfo: { name: 'zomfy', title: 'Zomfy', version: '0.1.0' },
      capabilities: { experimentalApi: true }
    })
    await rpc.initialized()
    const prefix = point ? turnsThrough(await readTurns(rpc, sourceId), point) : null
    const policy = CODEX_MODE_POLICIES[CODEX_PERMISSION_MODES[mode].mode]!
    const result = await rpc.request('thread/fork', {
      threadId: sourceId,
      cwd,
      ...policy,
      excludeTurns: true,
      deferGoalContinuation: true,
      ...(prefix ? { lastTurnId: string(prefix.at(-1)?.id) } : {})
    })
    const forkId = string(fields(result.thread).id)
    if (!forkId || forkId === sourceId) throw new Error('Codex returned an invalid forked thread ID')
    if (point && prefix) {
      try {
        const forkTurns = await readTurns(rpc, forkId)
        // Older servers may accept unknown fields. Verify the cutoff before publishing the fork.
        if (forkTurns.length !== prefix.length || !replyMatches(forkTurns.at(-1), point)) {
          throw new Error('This Codex release could not fork at the selected exchange')
        }
      } catch (error) {
        await rpc.request('thread/archive', { threadId: forkId }).catch(() => undefined)
        throw error
      }
    }
    return forkId
  } finally {
    rpc.close()
  }
}

async function readTurns(rpc: CodexAppServerRpc, threadId: string): Promise<CodexFields[]> {
  const turns: CodexFields[] = []
  const cursors = new Set<string>()
  let cursor = ''
  try {
    do {
      const page = await rpc.request('thread/turns/list', {
        threadId, limit: 50, sortDirection: 'asc', itemsView: 'full', ...(cursor ? { cursor } : {})
      })
      if (!Array.isArray(page.data)) throw new Error(UNKNOWN_CODEX_FORK_POINT)
      turns.push(...page.data.map(fields))
      cursor = string(page.nextCursor)
      if (cursor && cursors.has(cursor)) throw new Error(UNKNOWN_CODEX_FORK_POINT)
      cursors.add(cursor)
    } while (cursor)
    return turns
  } catch (error) {
    if (!(error instanceof CodexRpcError) || turns.length > 0) throw error
    // Old App Servers and legacy history can return turns through thread/read.
    const result = fields((await rpc.request('thread/read', { threadId, includeTurns: true })).thread)
    if (string(result.id) !== threadId || !Array.isArray(result.turns)) throw new Error(UNKNOWN_CODEX_FORK_POINT)
    return result.turns.map(fields)
  }
}

function lastReply(turn: CodexFields | undefined): CodexFields | undefined {
  return list(turn?.items).map(fields).findLast((item) => item.type === 'agentMessage')
}

function replyMatches(turn: CodexFields | undefined, point: CodexForkPoint): boolean {
  const reply = lastReply(turn)
  return !!reply && (string(reply.id) === point.messageId || string(reply.text).trim() === point.text.trim())
}

function turnsThrough(turns: CodexFields[], point: CodexForkPoint): CodexFields[] {
  const byId = point.messageId ? turns.filter((turn) => string(lastReply(turn)?.id) === point.messageId) : []
  const matches = byId.length > 0 ? byId : turns.filter((turn) => replyMatches(turn, point))
  const target = matches[0]
  if (!target || matches.length !== 1 || !string(target.id) || target.status === 'inProgress') {
    throw new Error(UNKNOWN_CODEX_FORK_POINT)
  }
  return turns.slice(0, turns.indexOf(target) + 1)
}
