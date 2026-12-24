import { useState } from 'react'
import { ArrowUpRight, CornerUpLeft, Eraser, History, Settings2 } from 'lucide-react'
import { toast } from 'sonner'
import type { Master, MasterChatFrom } from '@zomfy/protocol'
import { useThreads, type ThreadRecord } from '@/features/threads'
import { freshMasterStart, masterFromLink, useMaster } from '@/features/master'
import { earlierMasterChats, masterActivity } from '@/lib/master-threads'
import { shallowEqual } from '@/stores/external-store'
import { openSettings } from '@/stores/app-overlay-store'
import { openExternalUrl } from '@/lib/link-routing'
import { showThread } from '@/chat-actions'
import { openMaster } from '@/app/master-chats'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { AccessRequestRow } from './AccessRequestRow'
import { MasterActivityDot, MasterAvatar } from './MasterAvatar'
import { MasterNoticeRow } from './MasterNoticeRow'
import { t } from '@/i18n/i18n'

// The bar of the Master's page (docs/specs/master/desktop.md#the-master-page). For the person's one
// conversation: the Master, its activity, Earlier (the other Master chats), Fresh start and Settings,
// with its waiting access requests and notices in a box below. For any other Master chat: where it
// came from ("from Discord · asked by Alex", with a link back) and a way back to the conversation.

const SOURCE_LABELS: Record<MasterChatFrom['source'], string> = {
  zomfy: 'Zomfy',
  discord: 'Discord',
  slack: 'Slack',
  github: 'GitHub',
  linear: 'Linear',
  webhook: 'Webhook'
}

/** A source's mark: a small tile in the source's colour with its initial, so each reads at a glance. */
const SOURCE_MARKS: Record<MasterChatFrom['source'], { letter: string; className: string }> = {
  zomfy: { letter: 'Z', className: 'bg-muted text-muted-foreground' },
  discord: { letter: 'D', className: 'bg-[#5865F2] text-white' },
  slack: { letter: 'S', className: 'bg-[#4A154B] text-white' },
  github: { letter: 'G', className: 'bg-foreground text-background' },
  linear: { letter: 'L', className: 'bg-[#5E6AD2] text-white' },
  webhook: { letter: 'W', className: 'bg-amber-600 text-white' }
}

function failed(title: string) {
  return (error: unknown) => toast.error(title, { description: error instanceof Error ? error.message : String(error) })
}

function SourceMark({ source }: { source: MasterChatFrom['source'] }) {
  const mark = SOURCE_MARKS[source]
  return (
    <span
      className={cn('inline-flex size-3.5 shrink-0 items-center justify-center rounded-[3px] text-[9px] leading-none font-bold', mark.className)}
      title={SOURCE_LABELS[source]}
      aria-label={SOURCE_LABELS[source]}
      data-master-source-mark={source}
    >
      {mark.letter}
    </span>
  )
}

function StatusDot({ status }: { status: ThreadRecord['status'] }) {
  return (
    <span
      className={cn(
        'size-1.5 shrink-0 rounded-full',
        status === 'needs-you' ? 'bg-agent-question' : status === 'working' ? 'bg-yellow-500' : 'bg-muted-foreground/30'
      )}
    />
  )
}

function FromLine({ from }: { from: MasterChatFrom }) {
  const origin = useThreads((threads) => (from.fromSessionId ? threads.find((x) => x.id === from.fromSessionId) : undefined))
  if (from.source === 'zomfy') {
    if (!from.fromSessionId) return null
    return (
      <button
        type="button"
        data-master-from-chat={from.fromSessionId}
        onClick={() => showThread(from.fromSessionId!)}
        disabled={!origin}
        className="inline-flex min-w-0 items-center gap-0.5 truncate text-muted-foreground hover:text-foreground disabled:hover:text-muted-foreground"
      >
        {t('from {chat}', { chat: origin?.title ?? t('a chat that is gone') })}
        {origin ? <ArrowUpRight className="size-3 shrink-0" /> : null}
      </button>
    )
  }
  const link = masterFromLink(from)
  const label = [t('from {source}', { source: SOURCE_LABELS[from.source] }), from.asker ? t('asked by {name}', { name: from.asker }) : null]
    .filter(Boolean)
    .join(' · ')
  return link ? (
    <button
      type="button"
      data-master-from-link
      onClick={() => openExternalUrl(link)}
      className="inline-flex min-w-0 items-center gap-0.5 truncate text-muted-foreground hover:text-foreground"
    >
      {label}
      <ArrowUpRight className="size-3 shrink-0" />
    </button>
  ) : (
    <span className="truncate text-muted-foreground">{label}</span>
  )
}

/** The other Master chats, newest first; the button carries a dot when one of them waits on the person. */
function Earlier({ conversationId }: { conversationId: string }) {
  const [open, setOpen] = useState(false)
  const chats = useThreads((threads) => earlierMasterChats(threads, conversationId), shallowEqual)
  const waiting = chats.some((c) => c.status === 'needs-you')
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="relative text-muted-foreground"
          disabled={chats.length === 0}
          aria-label={t('Earlier')}
          title={t('Earlier')}
          data-master-earlier
        >
          <History />
          {waiting ? <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-agent-question" data-master-earlier-waiting /> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-1" data-master-earlier-list>
        <ul className="scrollbar-sleek flex max-h-80 flex-col gap-0.5 overflow-y-auto">
          {chats.map((chat) => (
            <li key={chat.id}>
              <button
                type="button"
                data-master-earlier-chat={chat.id}
                onClick={() => {
                  setOpen(false)
                  showThread(chat.id)
                }}
                className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[12px] text-foreground/85 hover:bg-accent/50"
              >
                <StatusDot status={chat.status} />
                <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                <SourceMark source={chat.masterFrom?.source ?? 'zomfy'} />
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

/** Fresh start: a first click arms it, a second clears the conversation's agent context; not while a turn runs. */
function FreshStart({ busy }: { busy: boolean }) {
  const [confirming, setConfirming] = useState(false)
  if (confirming && !busy) {
    return (
      <Button
        type="button"
        variant="outline"
        size="xs"
        autoFocus
        onBlur={() => setConfirming(false)}
        onClick={() => {
          setConfirming(false)
          void freshMasterStart().catch(failed(t('The fresh start did not happen')))
        }}
        data-master-fresh-confirm
      >
        <Eraser className="size-3" />
        {t('Fresh start')}
      </Button>
    )
  }
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      className="text-muted-foreground"
      disabled={busy}
      aria-label={t('Fresh start')}
      title={t('Fresh start')}
      onClick={() => setConfirming(true)}
      data-master-fresh
    >
      <Eraser />
    </Button>
  )
}

/** The Master's waiting access requests and notices, under the page's bar. */
export function MasterWaitingBox({ master }: { master: Master }) {
  const requests = useMaster((s) => s.accessRequests)
  const notices = useMaster((s) => s.notices)
  if (requests.length === 0 && notices.length === 0) return null
  return (
    <div className="mx-auto w-full max-w-3xl shrink-0 px-6 pt-2 text-[12px]">
      <div
        className="scrollbar-sleek max-h-[30vh] overflow-y-auto rounded-md border border-agent-question/40 bg-agent-question/5 px-2"
        data-master-header-waiting
      >
        {requests.map((request) => (
          <AccessRequestRow key={request.id} request={request} master={master} />
        ))}
        {notices.map((notice) => (
          <MasterNoticeRow key={notice.id} notice={notice} master={master} />
        ))}
      </div>
    </div>
  )
}

function ConversationActions({ session }: { session: ThreadRecord }) {
  const busy = session.status === 'working' || session.status === 'needs-you'
  return (
    <div className="ml-auto flex items-center gap-0.5">
      <Earlier conversationId={session.id} />
      <FreshStart busy={busy} />
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        className="text-muted-foreground"
        aria-label={t('Settings')}
        title={t('Settings')}
        onClick={() => openSettings('master')}
        data-master-settings
      >
        <Settings2 />
      </Button>
    </div>
  )
}

function BackToConversation({ master }: { master: Master }) {
  return (
    <button
      type="button"
      data-master-back
      onClick={() => void openMaster().catch(failed(t('The chat did not open')))}
      className="ml-auto inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
    >
      <CornerUpLeft className="size-3.5" />
      {t('Back to {name}', { name: master.name })}
    </button>
  )
}

export function MasterChatBar({ master, session }: { master: Master | null; session: ThreadRecord }) {
  const activity = useThreads((threads) => (master ? masterActivity(master, threads) : 'idle'))
  const isConversation = master?.conversationId === session.id
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2" data-master-chat-header={isConversation ? 'conversation' : 'other'}>
      {master ? <MasterAvatar master={master} size={20} /> : null}
      <h1 className="shrink-0 text-[13px] font-semibold">{master?.name ?? t('Master')}</h1>
      {isConversation ? <MasterActivityDot activity={activity} /> : null}
      {!isConversation && session.masterFrom ? (
        <>
          <span className="text-muted-foreground/60">·</span>
          <FromLine from={session.masterFrom} />
        </>
      ) : null}
      {isConversation ? <ConversationActions session={session} /> : master ? <BackToConversation master={master} /> : null}
    </div>
  )
}
