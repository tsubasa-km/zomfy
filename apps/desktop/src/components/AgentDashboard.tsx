import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { PageCloseButton } from '@/components/PageCloseButton'
import { allFolders, setDashboardOpen, useStore } from '@/session-store'
import { selectSession } from '@/app/thread-navigation'
import { placeOfThread, useThreads, useTranscript, type ThreadRecord } from '@/features/threads'
import { hideNextSteps } from '@zomfy/protocol'
import { phaseOf, type TurnPhase } from '@/lib/turn-phase'
import { AgentStateDot, type AgentDotState } from '@/components/AgentStateDot'
import { AgentQuestionIcon } from '@/components/AgentQuestionIcon'
import { TurnGroupMark } from '@/components/TurnGroupMark'
import type { ChatSectionId } from '@/lib/chat-list'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import { sessionAgent } from '@/lib/chat-agents'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { canPopOutDashboard, popOutDashboard } from '@/lib/dashboard-window'
import { WINDOW_ROLE } from '@/lib/window-role'
import { agentQuestionsOf } from '@/components/native-chat/agent-questions'
import { markdownExcerpt } from '@/lib/markdown-excerpt'
import { t } from '@/i18n/i18n'

// Follows Orca's agent dashboard (dashboard-popout/AgentKanbanBoard.tsx, AgentKanbanCard.tsx), its
// lanes for whose turn each thread is (docs/specs/turn-taking-states.md): Needs your answer /
// Working (background work too) / Your turn / Quiet, each known by its mark; the name is its tooltip.

type Bucket = 'attention' | 'working' | 'done' | 'idle'
const BUCKET_LABEL: Record<Bucket, string> = {
  attention: t('Needs your answer'),
  working: t('Working'),
  done: t('Your turn'),
  idle: t('Quiet')
}

const BUCKET_MARK: Record<Bucket, ChatSectionId> = { attention: 'needs-answer', working: 'working', done: 'your-turn', idle: 'quiet' }

const BUCKET_OF: Record<TurnPhase, Bucket> = { 'needs-answer': 'attention', working: 'working', background: 'working', 'your-turn': 'done', quiet: 'idle' }

function bucketOf(session: ThreadRecord): Bucket {
  return BUCKET_OF[phaseOf(session)]
}

export function AgentDashboard() {
  const sessions = useThreads((threads) => threads)
  const hosts = useStore((s) => s.hosts)
  const [showIdle, setShowIdle] = useState(false)
  const folders = allFolders({ hosts })

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setDashboardOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const buckets: Bucket[] = showIdle ? ['attention', 'working', 'done', 'idle'] : ['attention', 'working', 'done']

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground" data-dashboard>
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
        {WINDOW_ROLE === 'main' && <PageCloseButton label={t('Close dashboard')} onClick={() => setDashboardOpen(false)} />}
        <h1 className="text-[13px] font-semibold">{t('Agents')}</h1>
        <span className="text-[11px] text-muted-foreground">
          {t(sessions.length === 1 ? '{n} session' : '{n} sessions', { n: sessions.length })}{' '}
          {t(Object.keys(hosts).length === 1 ? 'across {n} host' : 'across {n} hosts', { n: Object.keys(hosts).length })}
        </span>
        <div className="ml-auto flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Switch checked={showIdle} onCheckedChange={setShowIdle} />
            {t('Show idle')}
          </label>
          {WINDOW_ROLE === 'main' && canPopOutDashboard() ? (
            <button
              type="button"
              aria-label={t('Open dashboard in its own window')}
              title={t('Open in its own window')}
              data-dashboard-popout
              className="rounded-sm p-1 text-muted-foreground opacity-70 transition-opacity hover:opacity-100"
              onClick={() => void popOutDashboard()}
            >
              <ExternalLink className="size-4" />
            </button>
          ) : null}
        </div>
      </div>
      <div className="scrollbar-sleek flex min-h-0 flex-1 overflow-x-auto p-3">
        <div className="mx-auto flex w-full max-w-[1280px] gap-3">
          {buckets.map((bucket) => {
            const cards = sessions.filter((s) => bucketOf(s) === bucket)
            return (
              <section
                key={bucket}
                data-bucket={bucket}
                className="flex min-w-[264px] flex-1 flex-col rounded-xl border border-border/60 bg-muted/30"
              >
                <header className="flex items-center gap-2 px-3 py-2" title={BUCKET_LABEL[bucket]} aria-label={BUCKET_LABEL[bucket]}>
                  <TurnGroupMark id={BUCKET_MARK[bucket]} />
                  <span className="ml-auto rounded-full bg-background px-1.5 text-[11px] text-muted-foreground tabular-nums">
                    {cards.length}
                  </span>
                </header>
                <div className="scrollbar-sleek flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
                  {cards.map((session) => (
                    <AgentCard
                      key={session.id}
                      session={session}
                      bucket={bucket}
                      folder={folders.find((w) => w.id === placeOfThread(session).folderId)?.name ?? ''}
                      host={hosts[placeOfThread(session).hostId]?.label ?? placeOfThread(session).hostId}
                    />
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      </div>
    </div>
  )
}

const DOT: Record<Bucket, AgentDotState> = { attention: 'waiting', working: 'working', done: 'your-turn', idle: 'idle' }

function AgentCard({
  session,
  bucket,
  folder: folder,
  host
}: {
  session: ThreadRecord
  bucket: Bucket
  folder: string
  host: string
}) {
  const items = useTranscript(session.id)
  const lastAgent = items.findLast((i) => i.kind === 'agent')
  const pendingAsk = items.findLast((i) => i.kind === 'permission' && !i.chosen)
  return (
    <div
      data-dashboard-card={session.id}
      className={cn(
        // Every card looks alike: its lane already says whose turn it is and its dot what state it is
        // in, so the one coloured thing on a card is the ask that waits for the person.
        'group flex w-full flex-col gap-1.5 rounded-lg border border-border/60 bg-card p-2.5 text-left transition-colors hover:border-border hover:bg-accent/40'
      )}
    >
      <button
        type="button"
        onClick={() => selectSession(session.id)}
        className="flex w-full flex-col gap-1.5 text-left focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <div className="flex w-full items-center gap-1.5">
          <span className="inline-flex shrink-0 opacity-50 grayscale transition-[filter,opacity] group-hover:opacity-100 group-hover:grayscale-0">
            <TuiAgentIcon agent={sessionAgent(session)} size={13} />
          </span>
          <span className="min-w-0 truncate text-[13px] font-medium">{session.title}</span>
          <AgentStateDot state={session.status === 'error' ? 'failed' : DOT[bucket]} className="ml-auto" />
        </div>
        <div className="line-clamp-1 text-[11px] leading-snug text-muted-foreground">
          <span className="font-medium text-foreground/45">{host} · </span>
          {folder}
        </div>
        {lastAgent?.kind === 'agent' && (
          <div className="line-clamp-2 w-full text-xs leading-snug text-foreground/90">{markdownExcerpt(hideNextSteps(lastAgent.text))}</div>
        )}
        {pendingAsk?.kind === 'permission' && (
          <div className="flex w-full items-start gap-1 rounded-md bg-agent-question/15 px-1.5 py-1 text-[11px] text-agent-question-text ring-1 ring-agent-question/25 ring-inset">
            <AgentQuestionIcon className="mt-px size-3 shrink-0" />
            <span className="line-clamp-2">
              {agentQuestionsOf(pendingAsk.input).length > 0
                ? agentQuestionsOf(pendingAsk.input).map((q) => q.question).join(' ')
                : t('Allow {title}?', { title: pendingAsk.title })}
            </span>
          </div>
        )}
      </button>
    </div>
  )
}
