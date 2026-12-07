// What the window does to a thread when that reaches across features (plan step L16, decision D8):
// sending a prompt reports the status change its settling brings (app/thread-reactions), closing a
// thread takes its inline terminals and its front tab along. The requests themselves are the threads
// feature's api; the link is the daemon layer's.

import * as acp from '@agentclientprotocol/sdk'
import { PROMPT_FROM_AGENT_META, promptNotSent } from '@zomfy/protocol'
import { describeError, closeTerminal, promptSession } from '@/daemon-connection'
import { batchUpdates, getState } from '@/session-store'
import { getThread, placeOfThread, requestCloseThread, latestTurnEnd, beginSend, updateTranscript, type ChatImage } from '@/features/threads'
import { finishSend, removeThread } from '@/app/thread-reactions'
import { t } from '@/i18n/i18n'

/**
 * False when the host could not be reached, so nothing was sent; the caller gives the text back.
 * `fromAgent`: another thread's agent asked for it, not the person.
 */
export async function sendPrompt(sessionId: string, text: string, images: ChatImage[] = [], fromAgent = false): Promise<boolean> {
  const session = getThread(sessionId)
  if (!session) return false
  // The daemon echoes the prompt back as a user_message_chunk and owns the status once it reports the turn.
  const send = beginSend(sessionId)
  // A Stop is recorded by the daemon (a "Stopped" row that offers Continue).
  const outcome = await promptSession(placeOfThread(session).hostId, {
    sessionId,
    ...(fromAgent ? { _meta: { [PROMPT_FROM_AGENT_META]: true } } : {}),
    prompt: [
      ...images.map((image): acp.ContentBlock => ({ type: 'image', data: image.data, mimeType: image.mimeType })),
      ...(text ? [{ type: 'text' as const, text }] : [])
    ]
  })
  if (!outcome.reached) {
    const notice = t('{error}: not sent. Your message is back in the box.', { error: describeError(outcome.error) })
    batchUpdates(() => {
      finishSend(sessionId, send, 'not-sent')
      updateTranscript(sessionId, (items) => [...items, { kind: 'notice', text: notice, severity: 'error' }])
    })
    return false
  }
  if ('reply' in outcome) {
    // No turn ran for it (its conversation is open in a Claude terminal, the chat is a split's helper
    // at work, or it was stopped while waiting on a merge): the message goes back into the box.
    if (promptNotSent(outcome.reply._meta)) {
      finishSend(sessionId, send, 'not-sent')
      return false
    }
    finishSend(sessionId, send, 'replied')
    return true
  }
  // The link dropped, not the turn: it goes on there, and the reconnect replays what it did.
  finishSend(sessionId, send, outcome.linkDropped ? 'replied' : 'failed')
  if (outcome.linkDropped) return true
  // The daemon records a failed turn's error before replying; only a failure to reach it is new.
  updateTranscript(sessionId, (items) =>
    latestTurnEnd(items) ? items : [...items, { kind: 'notice', text: describeError(outcome.error), severity: 'error' }]
  )
  return true
}

/** Lets a thread go: its inline terminals close, its workspace's front tab moves on, its host closes it. */
export function closeSession(sessionId: string): void {
  const session = getThread(sessionId)
  if (!session) return
  for (const terminal of getState().terminals) if (terminal.inline?.sessionId === sessionId) closeTerminal(terminal.id)
  removeThread(sessionId)
  requestCloseThread(sessionId, placeOfThread(session).hostId)
}
