// What the window writes to its threads when a host tells it something (plan step L15): the daemon
// link publishes on the typed bus (daemon/events.ts) and this coordinator writes session-store and the
// transcripts. It moves into features/threads/model once it writes only the threads' own stores (L18).

import { CHAT_META, HARNESS_NOTIFICATIONS, TURN_RECOVERY_NOTIFICATIONS } from '@zomfy/protocol'
import { on } from '@/daemon/events'
import { batchUntilFrame, batchUpdates, beginAsk, markLoaded, updateTranscript } from '@/session-store'
import { applySessionList, onSessionTransition } from '@/app/thread-reactions'
import { getThread, resyncTranscripts, subscribeThreads } from '@/features/threads'
import { answerThreadWanted, expirePermissions, isThreadWanted } from '@/daemon/window-requests'
import { applyChatUpdate } from '@/app/transcript-updates'
import { EXPIRED_APPROVAL } from '@/lib/expired-approval'
import { WINDOW_ROLE } from '@/lib/window-role'
import { notifyAutoResumed } from '@/agent-notifications'
import { t } from '@/i18n/i18n'

/** Subscribes the window's threads to the daemon link's events; returns the function that stops it. */
export function startThreadEvents(): () => void {
  const stops = [
    on(HARNESS_NOTIFICATIONS.sessionsChanged, ({ hostId, sessions }) => applySessionList(hostId, sessions)),
    // Streamed chunks are drawn once a frame, however many arrive in it.
    on('session/update', (notification) => batchUntilFrame(() => applyChatUpdate(notification))),
    on('session/replayed', ({ sessionId, notifications }) => {
      batchUpdates(() => {
        markLoaded(sessionId)
        for (const notification of notifications) applyChatUpdate(notification)
        // Approvals still waiting go back under the replayed history, where the live turn is.
        updateTranscript(sessionId, (items) => {
          const open = (i: (typeof items)[number]) => i.kind === 'permission' && i.chosen === null
          return [...items.filter((i) => !open(i)), ...items.filter(open)]
        })
      })
    }),
    on('session/request_permission', ({ requestId, request }) => {
      batchUpdates(() => {
        beginAsk(request.sessionId)
        updateTranscript(request.sessionId, (items) => [
          ...items,
          {
            kind: 'permission',
            requestId,
            title: request.toolCall.title ?? t('Tool call'),
            input: request.toolCall.rawInput ?? null,
            ...(typeof request.toolCall._meta?.[CHAT_META.toolName] === 'string' ? { toolName: request.toolCall._meta[CHAT_META.toolName] as string } : {}),
            options: request.options,
            chosen: null
          }
        ])
      })
    }),
    on('permission/settled', ({ sessionId, requestId, optionId, answers }) => {
      updateTranscript(sessionId, (items) =>
        items.map((item) =>
          item.kind === 'permission' && item.requestId === requestId
            ? { ...item, chosen: optionId ?? EXPIRED_APPROVAL, ...(optionId && answers ? { answers } : {}) }
            : item
        )
      )
    }),
    // The daemon link waits on the window to know a thread: answered at once, or once its host lists it.
    on('thread/wanted', ({ requestId, sessionId }) => {
      if (getThread(sessionId)) return void answerThreadWanted(requestId)
      const stop = subscribeThreads(() => {
        if (!isThreadWanted(requestId)) return stop()
        if (getThread(sessionId)) {
          stop()
          answerThreadWanted(requestId)
        }
      })
    }),
    on('host/connected', ({ hostId }) => resyncTranscripts(hostId)),
    // Said once, by the main window.
    on(TURN_RECOVERY_NOTIFICATIONS.autoResumed, ({ sessionId }) => {
      if (WINDOW_ROLE === 'main') notifyAutoResumed(sessionId)
    }),
    // A turn that ended leaves nothing for its asks to wait on.
    onSessionTransition(({ session, to }) => {
      if (to === 'idle' || to === 'error') expirePermissions((e) => e.sessionId === session.id)
    })
  ]
  return () => {
    for (const stop of stops) stop()
  }
}
