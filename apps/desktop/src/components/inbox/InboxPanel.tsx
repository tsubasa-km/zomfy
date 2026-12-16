import { useEffect, useMemo, useState } from 'react'
import { hideNextSteps, mentionsToPlainText } from '@zomfy/protocol'
import { BotMessageSquare, CheckCheck, Inbox, Link2, Trash2, XIcon } from 'lucide-react'
import { allFolders, getState, markSeen, useStore } from '@/session-store'
import { sharedHostId } from '@/daemon/host-ids'
import { selectSession, selectFolder } from '@/app/thread-navigation'
import { getThreads, getTranscript, placeOfThread, useThreads, useTranscriptWith, answerPermission, type ThreadRecord } from '@/features/threads'
import { addTodo, removeTodo, setInboxOpen, setTodoDone, useInbox } from '@/stores/inbox-store'
import { openManager } from '@/manager/open-manager'
import { AgentQuestionIcon } from '@/components/AgentQuestionIcon'
import { AgentStateDot } from '@/components/AgentStateDot'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { useShortcutLabel } from '@/keybindings/keybinding-registry'
import { sessionAgent } from '@/lib/chat-agents'
import { inboxEntries, questionsOf, type Approval, type InboxEntry } from './inbox-entries'
import { questionsToAnswer } from '@/components/native-chat/agent-questions'
import type { TodoItem, TodoLink } from '@zomfy/protocol'
import { useBots } from '@/stores/bots-store'
import { BotAvatar } from '@/components/bots/BotAvatar'
import { AccessRequestRow } from '@/components/bots/AccessRequestRow'
import { BotNoticeRow } from '@/components/bots/BotNoticeRow'
import { t } from '@/i18n/i18n'
import { frontTab } from '@/lib/front-tab'

// One place for everything waiting on the person across hosts (the sidebar's "Waiting for you" and
// the dashboard's Needs You / Done lanes, plus the person's own todos). Anchored above the status
// bar like Orca's notification surfaces; Ctrl/Cmd+Alt+I toggles it.

export function InboxPanel() {
  const open = useInbox((s) => s.open)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInboxOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  if (!open) return null
  return <InboxSurface />
}

function InboxSurface() {
  const sessions = useThreads((threads) => threads)
  const unread = useStore((s) => s.unread)
  const hosts = useStore((s) => s.hosts)
  const todos = useInbox((s) => s.todos)
  const accessRequests = useBots((s) => s.accessRequests)
  const notices = useBots((s) => s.notices)
  const bots = useBots((s) => s.bots)
  const entries = useMemo(() => inboxEntries(sessions, unread, getTranscript), [sessions, unread])
  const managerShortcut = useShortcutLabel('manager.open')
  const waiting = entries.filter((e) => e.kind !== 'finished')
  const finished = entries.filter((e) => e.kind === 'finished')
  const openTodos = todos.filter((t) => !t.done)
  const where = (session: ThreadRecord) => {
    const { hostId, folderId } = placeOfThread(session)
    const folder = allFolders({ hosts }).find((w) => w.id === folderId)
    return `${hosts[hostId]?.label ?? hostId} · ${folder ? (folder.displayName ?? folder.name) : ''}`
  }
  const offline = (session: ThreadRecord) => hosts[placeOfThread(session).hostId]?.connection.kind !== 'connected'

  return (
    <div
      role="dialog"
      aria-label={t('Inbox')}
      data-inbox
      className="fixed right-3 bottom-8 z-[47] flex max-h-[min(640px,calc(100vh-80px))] w-[400px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-lg border border-border bg-card text-foreground shadow-[0_10px_24px_rgba(0,0,0,0.18)]"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
        <Inbox className="size-4 text-muted-foreground" />
        <h2 className="text-[13px] font-semibold">{t('Inbox')}</h2>
        <span className="text-[11px] text-muted-foreground tabular-nums">{waiting.length + accessRequests.length + notices.length + finished.length + openTodos.length}</span>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            data-open-manager
            onClick={() => {
              setInboxOpen(false)
              void openManager()
            }}
            title={`${t('Open the Manager agent')}${managerShortcut ? ` (${managerShortcut})` : ''}`}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <BotMessageSquare className="size-3.5" />
            {t('Manager')}
          </button>
          <button
            type="button"
            aria-label={t('Close inbox')}
            onClick={() => setInboxOpen(false)}
            className="rounded-sm p-1 text-muted-foreground opacity-70 transition-opacity hover:opacity-100"
          >
            <XIcon className="size-4" />
          </button>
        </div>
      </div>
      <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto">
        <InboxSection id="Needs you" title={t('Needs you')} count={waiting.length + accessRequests.length + notices.length}>
          {waiting.map((entry) => (
            <EntryRow key={entryKey(entry)} entry={entry} where={where(entry.session)} offline={offline(entry.session)} />
          ))}
          {/* A bot's access requests wait for its owner here and in Settings → Bots. */}
          {accessRequests.map((request) => (
            <div key={request.id} className="rounded-md border border-agent-question/40 bg-agent-question/[0.06] px-2 py-0.5" data-inbox-entry="access-request">
              <AccessRequestRow request={request} bot={bots?.find((b) => b.id === request.botId)} />
            </div>
          ))}
          {notices.map((notice) => (
            <div key={notice.id} className="rounded-md border border-agent-question/40 bg-agent-question/[0.06] px-2 py-0.5" data-inbox-entry="bot-notice">
              <BotNoticeRow notice={notice} bot={bots?.find((b) => b.id === notice.botId)} />
            </div>
          ))}
        </InboxSection>
        <InboxSection
          id="Finished"
          title={t('Finished')}
          count={finished.length}
          action={
            finished.length > 1 ? (
              <button
                type="button"
                className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                onClick={() => finished.forEach((e) => markSeen(e.session.id))}
              >
                <CheckCheck className="size-3" /> {t('Mark all read')}
              </button>
            ) : null
          }
        >
          {finished.map((entry) => (
            <EntryRow key={entryKey(entry)} entry={entry} where={where(entry.session)} offline={offline(entry.session)} />
          ))}
        </InboxSection>
        <TodoSection todos={todos} />
      </div>
    </div>
  )
}

function entryKey(entry: InboxEntry): string {
  return entry.kind === 'approval' ? `a:${entry.approval.requestId}` : `${entry.kind}:${entry.session.id}`
}

function InboxSection({
  id,
  title,
  count,
  action,
  children
}: {
  /** English, for the data attribute. */
  id: string
  title: string
  count: number
  action?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <section className="border-b border-border/60 px-2 py-2 last:border-b-0" data-inbox-section={id}>
      <header className="flex items-center gap-2 px-1 pb-1.5">
        <span className="text-[11px] font-semibold tracking-[0.05em] text-muted-foreground uppercase">{title}</span>
        <span className="rounded-full bg-muted px-1.5 text-[11px] text-muted-foreground tabular-nums">{count}</span>
        <span className="ml-auto">{action}</span>
      </header>
      {count === 0 ? <p className="px-1 pb-1 text-[11px] text-muted-foreground">{t('Nothing here.')}</p> : <div className="flex flex-col gap-1.5">{children}</div>}
    </section>
  )
}

function EntryRow({ entry, where, offline }: { entry: InboxEntry; where: string; offline: boolean }) {
  const { session } = entry
  // A bot chat's entry wears the bot's avatar, as Orca's Needs you does.
  const bot = useBots((s) => (session.origin === 'bot' && session.botId ? s.bots?.find((b) => b.id === session.botId) : undefined))
  const lastReply = useTranscriptWith(session.id, (items) => (entry.kind === 'finished' ? items.findLast((i) => i.kind === 'agent') : undefined))
  return (
    <div
      data-inbox-entry={entry.kind}
      data-session-id={session.id}
      className={
        entry.kind === 'finished'
          ? 'rounded-md border border-border/60 bg-background px-2 py-1.5'
          : 'rounded-md border border-agent-question/40 bg-agent-question/[0.06] px-2 py-1.5'
      }
    >
      <button
        type="button"
        onClick={() => {
          setInboxOpen(false)
          selectSession(session.id)
        }}
        className="flex w-full items-center gap-1.5 text-left focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        {bot ? <BotAvatar bot={bot} size={14} /> : <TuiAgentIcon agent={sessionAgent(session)} size={12} />}
        <span className="min-w-0 truncate text-[12px] font-medium">{bot ? `${bot.name} · ${session.title}` : session.title}</span>
        {offline ? (
          <span className="ml-auto shrink-0 text-[10px] text-muted-foreground" title={t('Its host is out of contact; it may still be running')}>
            {t('unverifiable')}
          </span>
        ) : (
          <AgentStateDot
            state={session.status === 'error' ? 'failed' : entry.kind === 'finished' ? 'done' : 'waiting'}
            className="ml-auto"
          />
        )}
      </button>
      <div className="truncate text-[11px] text-muted-foreground">{where}</div>
      {entry.kind === 'approval' && <ApprovalBody approval={entry.approval} sessionId={session.id} />}
      {entry.kind === 'needs-you' && (
        <p className="mt-1 text-[11px] text-agent-question-text">{t('Waiting on an answer in its thread; open it to reply.')}</p>
      )}
      {entry.kind === 'finished' && (
        <div className="mt-1 flex items-start gap-2">
          <p className="line-clamp-2 min-w-0 flex-1 text-[11px] leading-snug text-foreground/85">
            {session.status === 'error' ? t('The turn failed.') : (lastReply?.kind === 'agent' && mentionsToPlainText(hideNextSteps(lastReply.text)).trim()) || t('Turn finished.')}
          </p>
          <button
            type="button"
            className="shrink-0 text-[11px] text-muted-foreground hover:text-foreground"
            onClick={() => markSeen(session.id)}
          >
            {t('Mark read')}
          </button>
        </div>
      )}
    </div>
  )
}

function ApprovalBody({ approval, sessionId }: { approval: Approval; sessionId: string }) {
  const questions = questionsOf(approval)
  // An agent's questions want choices picked and maybe words typed: that happens in its thread.
  const answeredInThread = questionsToAnswer(approval).length > 0
  const options = [...approval.options].sort((a, b) => Number(b.kind.startsWith('allow')) - Number(a.kind.startsWith('allow')))
  return (
    <div className="mt-1">
      <div className="flex items-start gap-1 text-[11px] text-agent-question-text">
        <AgentQuestionIcon className="mt-px size-3 shrink-0" />
        <span className="line-clamp-3 break-words">{questions.length > 0 ? questions.join(' ') : t('Allow {title}?', { title: approval.title })}</span>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {answeredInThread && (
          <button
            type="button"
            data-inbox-answer-questions
            onClick={() => {
              setInboxOpen(false)
              selectSession(sessionId)
            }}
            className="rounded-md bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90"
          >
            {t('Answer in its thread')}
          </button>
        )}
        {!answeredInThread && options.map((option, i) => (
          <button
            key={option.optionId}
            type="button"
            data-inbox-option={option.optionId}
            onClick={() => answerPermission(approval.requestId, option.optionId)}
            className={
              i === 0
                ? 'rounded-md bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90'
                : 'rounded-md border border-border bg-background px-2 py-0.5 text-[11px] text-foreground hover:bg-accent'
            }
          >
            {option.name}
          </button>
        ))}
      </div>
    </div>
  )
}

/** The active tab (or workspace) as a link target for a new todo. */
function currentLink(): { link: TodoLink; label: string } | null {
  const threads = getThreads()
  const front = frontTab()
  const folderId = front.folderId
  const folder = folderId ? allFolders().find((w) => w.id === folderId) : undefined
  if (!folder) return null
  const tab = front.tabId
  const session = threads.find((s) => s.id === tab)
  return {
    link: { hostId: sharedHostId(folder.hostId, getState().hosts), folderId: folder.id, ...(session ? { sessionId: session.id } : {}) },
    label: session ? session.title : (folder.displayName ?? folder.name)
  }
}

function TodoSection({ todos }: { todos: TodoItem[] }) {
  const [text, setText] = useState('')
  const [linkIt, setLinkIt] = useState(false)
  const [showDone, setShowDone] = useState(false)
  const target = useMemo(currentLink, [])
  const open = todos.filter((t) => !t.done)
  const done = todos.filter((t) => t.done)
  const submit = () => {
    const value = text.trim()
    if (!value) return
    setText('')
    void addTodo(value, linkIt && target ? target.link : undefined)
  }
  return (
    <>
      <InboxSection
        id="To do"
        title={t('To do')}
        count={open.length}
        action={
          done.length > 0 ? (
            <button type="button" className="text-[11px] text-muted-foreground hover:text-foreground" onClick={() => setShowDone(!showDone)}>
              {showDone ? t('Hide done') : t('Show done ({n})', { n: done.length })}
            </button>
          ) : null
        }
      >
        {[...open, ...(showDone ? done : [])].map((todo) => (
          <TodoRow key={todo.id} todo={todo} />
        ))}
      </InboxSection>
      <form
        className="flex items-center gap-1.5 px-3 pb-3"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <Input
          data-todo-input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('Add a todo…')}
          className="h-7 text-xs"
        />
        {target && (
          <button
            type="button"
            aria-pressed={linkIt}
            onClick={() => setLinkIt(!linkIt)}
            title={linkIt ? t('Linked to {target}', { target: target.label }) : t('Link to {target}', { target: target.label })}
            className={
              linkIt
                ? 'shrink-0 rounded-md bg-accent p-1.5 text-foreground'
                : 'shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground'
            }
          >
            <Link2 className="size-3.5" />
          </button>
        )}
      </form>
    </>
  )
}

function TodoRow({ todo }: { todo: TodoItem }) {
  const session = useThreads((threads) => (todo.link?.sessionId ? threads.find((x) => x.id === todo.link?.sessionId) : undefined))
  const folder = todo.link?.folderId ? allFolders().find((w) => w.id === todo.link?.folderId) : undefined
  const linkLabel = session?.title ?? (folder ? (folder.displayName ?? folder.name) : null)
  return (
    <div data-todo={todo.id} className="group flex items-start gap-2 rounded-md px-1 py-1 hover:bg-accent/40">
      <Checkbox className="mt-0.5" checked={todo.done} onCheckedChange={(v) => setTodoDone(todo.id, v === true)} aria-label={t('Done')} />
      <div className="min-w-0 flex-1">
        <p className={todo.done ? 'text-[12px] break-words text-muted-foreground line-through' : 'text-[12px] break-words'}>{mentionsToPlainText(todo.text)}</p>
        {(todo.fromAgent || linkLabel) && (
          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            {todo.fromAgent && <span>{t('from {agent}', { agent: todo.fromAgent })}</span>}
            {linkLabel && (
              <button
                type="button"
                className="inline-flex min-w-0 items-center gap-0.5 hover:text-foreground"
                onClick={() => {
                  setInboxOpen(false)
                  if (session) selectSession(session.id)
                  else if (folder) selectFolder(folder.id)
                }}
              >
                <Link2 className="size-3 shrink-0" />
                <span className="truncate">{linkLabel}</span>
              </button>
            )}
          </div>
        )}
      </div>
      <button
        type="button"
        aria-label={t('Delete todo')}
        onClick={() => removeTodo(todo.id)}
        className="shrink-0 rounded-sm p-0.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground"
      >
        <Trash2 className="size-3.5" />
      </button>
    </div>
  )
}
