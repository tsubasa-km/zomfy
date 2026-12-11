import { importHandoff } from '../agent-handoff.ts'
import { codexForkExchange, UNKNOWN_CODEX_FORK_POINT } from '../codex-fork-point.ts'
import { publicInfo, type SessionRecord } from '../session-registry.ts'
import type { HandlerContext } from './handler-context.ts'

export async function forkCodexSession(
  { sessions, pendingTurns, acpAgents }: HandlerContext,
  source: SessionRecord,
  fromMessageId?: string
) {
  const busy = () => pendingTurns.has(source.id) || source.turnStartedAt !== null ||
    source.status === 'working' || source.status === 'needs-you'
  if (busy()) throw new Error('Wait for the Codex turn to end before forking')
  const original = { ...source }
  const { transcript, through } = await sessions.snapshot(source.id, (transcript, through) => ({ transcript, through }))
  const copy = fromMessageId ? codexForkExchange(transcript, fromMessageId) : { transcript, point: null }
  const hasConversation = transcript.some((row) =>
    row.sessionUpdate === 'user_message_chunk' || row.sessionUpdate === 'agent_message_chunk')
  const sourceId = hasConversation ? original.agentSessionIds?.codex : undefined
  if (sourceId && fromMessageId && !copy.point) throw new Error(UNKNOWN_CODEX_FORK_POINT)
  const fork = sourceId ? await acpAgents.forkCodex(original, sourceId, copy.point) : null

  // A send, move, removal or agent change while the provider was answering invalidates the snapshot.
  const stillCurrent = await sessions.snapshot(source.id, (_transcript, latest) =>
    latest === through && !busy() && sessions.get(source.id) === source && source.agent === 'codex' &&
    source.cwd === original.cwd && source.workspaceId === original.workspaceId &&
    source.agentSessionIds?.codex === original.agentSessionIds?.codex)
  if (!stillCurrent) throw new Error('The source thread changed while forking. Try again.')

  const handoffContext = fork
    ? fromMessageId ? null : original.handoffContext
    : importHandoff(copy.transcript, { agent: 'codex', cwd: original.cwd, origin: null })
  return publicInfo(await sessions.createWithTranscript({
    workspaceId: original.workspaceId,
    cwd: original.cwd,
    title: `${original.title} (fork)`,
    agent: 'codex',
    options: { ...original.options },
    ...(original.initialModelOptions ? { initialModelOptions: { ...original.initialModelOptions } } : {}),
    ...(original.agentState ? {
      agentState: { phase: 'ready', error: null, options: original.agentState.options, commands: [] }
    } : {}),
    ...(fork ? { agentSessionIds: { codex: fork.id }, codexThreadConnection: fork.connection } : {}),
    ...(handoffContext ? { handoffContext } : {})
  }, copy.transcript))
}
