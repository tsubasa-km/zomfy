import { Check, Send, X } from 'lucide-react'
import { t } from '@/i18n/i18n'
import { DEV_BUILD } from '../model/pins'
import { FeedbackToolButton } from './FeedbackToolButton'

export type SendState = { phase: 'idle' | 'sending' | 'sent' } | { phase: 'failed'; error: string }

/**
 * The toolbar's actions on the marks, after Clear (docs/specs/feedback-to-issues.md). Send, to the
 * chat that started the dev server, is there only in a dev build: in the installed app no chat
 * asked for the feedback. The issue composer's Issues action goes here, after Send.
 */
export function FeedbackActions({ send, hasMarks, onSend }: { send: SendState; hasMarks: boolean; onSend: () => void }) {
  return (
    <>
      {DEV_BUILD && (
        <FeedbackToolButton label={t('Send')} phase={send.phase} disabled={!hasMarks && send.phase !== 'sent'} onClick={onSend}>
          {send.phase === 'sent' ? <Check size={16} /> : send.phase === 'failed' ? <X size={16} /> : <Send size={16} />}
        </FeedbackToolButton>
      )}
    </>
  )
}
