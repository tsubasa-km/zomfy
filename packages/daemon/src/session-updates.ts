import type * as acp from '@agentclientprotocol/sdk'
import { SESSION_REPLAY_META } from '@zomfy/protocol'
import { secretRedactor } from './secret-redaction.ts'
import type { SessionRegistry } from './session-registry.ts'
import { stopsOpenToolCalls, stoppedToolCallUpdates } from './stopped-tool-calls.ts'

type Listener = (sessionId: string, update: acp.SessionUpdate) => void

/**
 * A chat's updates: recorded in its transcript for replay, then sent to every client, numbered with
 * `harness/seq`, so a reconnected window sees live turns. It also knows which updates are still on
 * their way, so a turn's reply can wait for them (docs/specs/turn-reply-after-its-updates.md).
 */
export class SessionUpdates {
  private readonly listeners = new Set<Listener>()
  /** Each chat's updates still being recorded and sent. */
  private readonly sending = new Map<string, Set<Promise<void>>>()

  constructor(
    private readonly sessions: Pick<SessionRegistry, 'record' | 'transcript'>,
    private readonly send: (params: acp.SessionNotification) => void
  ) {}

  /** Hears every update before it is recorded; returns the way to stop. */
  listen(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  emit(sessionId: string, raw: acp.SessionUpdate): Promise<void> {
    const sent = this.recordAndSend(sessionId, raw)
    const pending = this.sending.get(sessionId) ?? new Set<Promise<void>>()
    this.sending.set(sessionId, pending)
    pending.add(sent)
    const settled = () => {
      pending.delete(sent)
      if (pending.size === 0 && this.sending.get(sessionId) === pending) this.sending.delete(sessionId)
    }
    sent.then(settled, settled)
    return sent
  }

  /** Resolves once every update emitted for the chat so far has been sent, or has failed to be. */
  async sent(sessionId: string): Promise<void> {
    await Promise.allSettled([...(this.sending.get(sessionId) ?? [])])
  }

  private async recordAndSend(sessionId: string, raw: acp.SessionUpdate): Promise<void> {
    // Saved secrets' values never reach a transcript or a client (docs/specs/agent-secrets.md).
    const update = secretRedactor.deep(raw)
    // A turn or process that stopped leaves its open calls stopped, not running (stopped-tool-calls.md).
    if (stopsOpenToolCalls(update)) {
      for (const stopped of stoppedToolCallUpdates(await this.sessions.transcript(sessionId))) await this.emit(sessionId, stopped)
    }
    for (const listener of this.listeners) listener(sessionId, update)
    const seq = await this.sessions.record(sessionId, update)
    this.send({ sessionId, update, _meta: { [SESSION_REPLAY_META.seq]: seq } })
  }
}
