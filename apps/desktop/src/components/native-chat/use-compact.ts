import { useEffect, useRef, useState } from 'react'
import { type Session } from '@/session-store'
import { useThreads } from '@/features/threads'
import { isWorking, submitPrompt } from '@/chat-actions'
import { t } from '@/i18n/i18n'

// Compacting a chat's conversation: Claude's /compact, sent as a turn. Shared by the Session
// panel's Context section and the composer's context card.

export type CompactState = 'idle' | 'sent' | 'running' | 'done'

/** Agents whose conversation Zomfy can compact. */
export function canCompact(session: Session): boolean {
  return (session.agent ?? 'claude') === 'claude'
}

/** Whether Compact can run now, why not, and what it is doing since it was pressed. */
export function useCompact(session: Session) {
  const [state, setState] = useState<CompactState>('idle')
  const working = isWorking(session)
  const previous = useRef(working)
  useEffect(() => {
    if (state === 'sent' && working) setState('running')
    else if ((state === 'running' || state === 'sent') && !working && previous.current) setState('done')
    previous.current = working
  }, [working, state])
  useEffect(() => {
    if (state !== 'done') return
    const timer = setTimeout(() => setState('idle'), 6000)
    return () => clearTimeout(timer)
  }, [state])
  const busy = state === 'sent' || state === 'running'
  const supported = canCompact(session)
  // From the store, not `session`: the composer passes one that is not rendered again for new messages.
  const empty = !useThreads((threads) => threads.find((x) => x.id === session.id)?.items.some((item) => item.kind === 'user') ?? false)
  const title = !supported
    ? t('Claude only')
    : empty
      ? t('There is no conversation to compact yet.')
      : working && !busy
        ? t('Wait for the turn to end.')
        : t('Summarise the conversation so far to free context (/compact).')
  return {
    state,
    busy,
    disabled: !supported || working || busy || empty,
    title,
    label: busy ? t('Compacting…') : state === 'done' ? t('Compacted') : t('Compact'),
    compact: () => {
      setState('sent')
      submitPrompt(session.id, '/compact', [])
    }
  }
}
