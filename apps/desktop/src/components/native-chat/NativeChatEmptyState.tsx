import { useEffect, useState } from 'react'
import { GitBranch, History, MessageSquare } from 'lucide-react'
import { HARNESS_METHODS, chatAgentLabel, type PastConversation } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { placeOfThread, type ThreadRecord } from '@/features/threads'
import { importThread, showThread } from '@/chat-actions'
import { recentConversations } from '@/lib/thread-import'
import { isExternalAgentSession, sessionAgent } from '@/lib/chat-agents'
import { t } from '@/i18n/i18n'

function relativeTime(ms: number): string {
  const minutes = Math.round((Date.now() - ms) / 60_000)
  if (minutes < 1) return t('just now')
  if (minutes < 60) return t('{n}m ago', { n: minutes })
  const hours = Math.round(minutes / 60)
  if (hours < 24) return t('{n}h ago', { n: hours })
  return t('{n}d ago', { n: Math.round(hours / 24) })
}

/** Orca's empty chat, with this folder's earlier Claude conversations to pick up again. */
export function NativeChatEmptyState({ session }: { session: ThreadRecord }) {
  const [history, setHistory] = useState<PastConversation[] | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const external = isExternalAgentSession(session)
  const label = chatAgentLabel(sessionAgent(session))
  const agentState = session.agentState
  const { folderId, hostId } = placeOfThread(session)
  useEffect(() => {
    // Past conversations are Claude's own transcripts on disk.
    if (external) return
    let live = true
    harnessRequest(HARNESS_METHODS.sessionHistory, { workspaceId: folderId }, hostId)
      .then((list) => live && setHistory(list))
      .catch((error) => live && setFailed(String(error)))
    return () => {
      live = false
    }
  }, [folderId, hostId, external])
  // This folder's own (a subfolder's too) that no thread shows yet; the sidebar has the open ones.
  const others = history ? recentConversations(history, folderId) : []

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground">
        <MessageSquare className="size-6" />
      </div>
      <p className="text-sm font-medium text-chat-foreground-strong">{t('Start a conversation with {label}', { label })}</p>
      <p className="max-w-sm text-xs text-balance text-chat-foreground-faint">
        {t('Type / for commands, @ to mention a file, or paste an image.')}
      </p>
      {agentState?.phase === 'starting' ? (
        <p className="text-xs text-chat-foreground-faint" data-agent-phase="starting">
          {t('Starting {label}…', { label })}
        </p>
      ) : agentState?.phase === 'failed' ? (
        <p className="max-w-md text-xs text-balance text-destructive" data-agent-phase="failed">
          {agentState.error ?? t('{label} could not start', { label })}
        </p>
      ) : null}
      {others.length > 0 ? (
        <div className="mt-4 w-full max-w-md text-left" data-native-chat-history>
          <div className="flex items-center gap-1.5 px-2 pb-1 text-2xs font-semibold tracking-[0.05em] text-muted-foreground uppercase">
            <History className="size-3" aria-hidden />
            {t('Recent conversations')}
          </div>
          <ul className="scrollbar-sleek max-h-72 overflow-y-auto">
            {others.slice(0, 30).map((c) => (
              <li key={c.claudeSessionId}>
                <button
                  type="button"
                  data-claude-session={c.claudeSessionId}
                  onClick={() =>
                    // Into the workspace of its own folder, running there: the daemon places it.
                    void importThread(hostId, { agent: 'claude', conversationId: c.conversationId ?? c.claudeSessionId }).then(showThread)
                  }
                  className="flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-chat-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span className="min-w-0 flex-1 truncate">{c.title}</span>
                  {c.gitBranch ? (
                    <span className="flex max-w-32 shrink-0 items-center gap-1 text-xs text-muted-foreground">
                      <GitBranch className="size-3 shrink-0" aria-hidden />
                      <span className="truncate">{c.gitBranch}</span>
                    </span>
                  ) : null}
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {relativeTime(c.lastModified)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : failed ? (
        <p className="text-xs text-chat-foreground-faint">{t("Couldn't list earlier conversations")}</p>
      ) : null}
    </div>
  )
}
