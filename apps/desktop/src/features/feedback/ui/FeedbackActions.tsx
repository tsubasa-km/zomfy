import { Check, CircleDot, Send, X } from 'lucide-react'
import { useIssuesAction } from '@/features/issue-composer'
import { t } from '@/i18n/i18n'
import { DEV_BUILD } from '../model/pins'
import { FeedbackToolButton } from './FeedbackToolButton'

export type SendState = { phase: 'idle' | 'sending' | 'sent' } | { phase: 'failed'; error: string }

/**
 * The toolbar's actions on the marks, after Clear (docs/specs/feedback-to-issues.md). Send, to the
 * chat that started the dev server, is there only in a dev build: in the installed app no chat
 * asked for the feedback. Issues, after it, opens the issue composer with the marks.
 */
export function FeedbackActions({ send, hasMarks, onSend }: { send: SendState; hasMarks: boolean; onSend: () => void }) {
  const issues = useIssuesAction()
  return (
    <>
      {DEV_BUILD && (
        <FeedbackToolButton label={t('Send')} phase={send.phase} disabled={!hasMarks && send.phase !== 'sent'} onClick={onSend}>
          {send.phase === 'sent' ? <Check size={16} /> : send.phase === 'failed' ? <X size={16} /> : <Send size={16} />}
        </FeedbackToolButton>
      )}
      <FeedbackToolButton label={issues.error ?? t('Issues')} phase={issues.phase} disabled={!hasMarks || issues.phase === 'sending'} onClick={issues.open}>
        {issues.phase === 'failed' ? <X size={16} /> : <CircleDot size={16} />}
      </FeedbackToolButton>
    </>
  )
}
