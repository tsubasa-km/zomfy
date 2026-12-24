import { useEffect } from 'react'
import { requestComposerFocus } from '@/chat-actions'
import { ErrorBoundary, ViewError } from '@/components/ErrorBoundary'
import { PageCloseButton } from '@/components/PageCloseButton'
import { TranscriptLoading } from '@/components/ThreadStatus'
import { ThreadView } from '@/components/ThreadView'
import { useMaster } from '@/features/master'
import { ensureSessionLoaded, useThread } from '@/features/threads'
import { setMasterPage } from '@/stores/app-overlay-store'
import { MasterChatBar, MasterWaitingBox } from './MasterChatHeader'
import { t } from '@/i18n/i18n'

/**
 * The Master's page (docs/specs/master/desktop.md#the-master-page): one of its chats, the person's
 * conversation unless they opened another, under a bar like the other sidebar pages'.
 */
export function MasterPage({ chatId }: { chatId: string }) {
  const master = useMaster((s) => s.master)
  const chosen = useThread(chatId)
  const conversation = useThread(master?.conversationId ?? '')
  // A chat deleted while it was shown gives way to the conversation.
  const session = chosen ?? conversation
  const sessionId = session?.id

  useEffect(() => {
    if (!sessionId) return
    void ensureSessionLoaded(sessionId)
    requestComposerFocus(sessionId)
  }, [sessionId])

  return (
    <div
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
      data-master-page={sessionId ?? ''}
      onKeyDown={(event) => {
        // An input method's own Esc only drops what is being composed.
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
        const target = event.target
        if (!(target instanceof Node) || !event.currentTarget.contains(target)) return
        setMasterPage(null)
      }}
    >
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-3 text-[12px]">
        <PageCloseButton label={t('Close {name}', { name: master?.name ?? t('Master') })} onClick={() => setMasterPage(null)} />
        {session ? <MasterChatBar master={master} session={session} /> : null}
      </div>
      {master && sessionId === master.conversationId ? <MasterWaitingBox master={master} /> : null}
      {session ? (
        <ErrorBoundary key={session.id} fallback={(error, reset) => <ViewError error={error} onRetry={reset} />}>
          <ThreadView session={session} />
        </ErrorBoundary>
      ) : (
        <div className="mx-auto w-full max-w-3xl px-6">
          <TranscriptLoading />
        </div>
      )}
    </div>
  )
}
