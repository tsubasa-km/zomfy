import { Monitor } from 'lucide-react'
import { useThread } from '@/features/threads'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'

// The screen mark a thread row and a tab carry while the chat operates a window: blue and pulsing
// while a call runs, the question colour while a card waits (docs/specs/computer-use.md).

export function ComputerUseMark({ sessionId }: { sessionId: string }) {
  const computerUse = useThread(sessionId)?.computerUse
  const activity = computerUse?.activity
  if (!activity || activity === 'idle') return null
  return (
    <Monitor
      className={cn('size-3 shrink-0', activity === 'asking' ? 'text-agent-question' : 'text-sky-500 motion-safe:animate-pulse')}
      aria-label={activity === 'asking' ? t('Computer use waits for you') : computerUse?.wholeScreen ? t('Operating the whole screen') : t('Operating a window')}
      data-computer-use-mark={activity}
    />
  )
}
