import { Crown, MessageSquarePlus, Settings2 } from 'lucide-react'
import { toast } from 'sonner'
import { useThreads } from '@/features/threads'
import { shallowEqual } from '@/stores/external-store'
import { masterActivity, masterChats } from '@/lib/master-threads'
import { setMasterPageOpen, useMaster } from '@/features/master'
import { startMasterChat } from '@/app/master-chats'
import { openSettings } from '@/stores/app-overlay-store'
import { showThread } from '@/chat-actions'
import { PageCloseButton } from '@/components/PageCloseButton'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { MasterActivityDot, MasterAvatar } from './MasterAvatar'
import { t } from '@/i18n/i18n'

// The page the sidebar's Master row opens (docs/specs/master/overview.md#how-the-person-talks-to-it):
// the Master's conversations, newest first, and New chat to start another in its home.

function failed(title: string) {
  return (error: unknown) => toast.error(title, { description: error instanceof Error ? error.message : String(error) })
}

function relative(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60_000)
  if (minutes < 1) return t('just now')
  if (minutes < 60) return t('{n} min ago', { n: minutes })
  const hours = Math.round(minutes / 60)
  if (hours < 24) return t('{n} h ago', { n: hours })
  return new Date(at).toLocaleDateString()
}

function Conversations() {
  const chats = useThreads((threads) => masterChats(threads), shallowEqual)
  if (chats.length === 0) return null
  return (
    <ul className="flex flex-col gap-0.5" data-master-chats>
      {chats.map((chat) => (
        <li key={chat.id}>
          <button
            type="button"
            data-master-chat={chat.id}
            onClick={() => showThread(chat.id)}
            className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-[13px] text-foreground/85 hover:bg-accent/50"
          >
            <span
              className={cn(
                'size-1.5 shrink-0 rounded-full',
                chat.status === 'needs-you' ? 'bg-agent-question' : chat.status === 'working' ? 'bg-yellow-500' : 'bg-muted-foreground/30'
              )}
            />
            <span className="min-w-0 flex-1 truncate">{chat.title}</span>
            {chat.masterFrom && chat.masterFrom.source !== 'zomfy' ? (
              <span className="shrink-0 text-[10px] text-muted-foreground capitalize">{chat.masterFrom.source}</span>
            ) : null}
            <span className="shrink-0 text-[10px] text-muted-foreground tabular-nums">{relative(chat.lastActivityAt ?? chat.createdAt)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

export function MasterPage() {
  const master = useMaster((s) => s.master)
  const activity = useThreads((threads) => (master ? masterActivity(master, threads) : 'idle'))
  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background"
      data-master-page
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        setMasterPageOpen(false)
      }}
    >
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-border px-3">
        <PageCloseButton label={t('Close Master')} onClick={() => setMasterPageOpen(false)} />
        {master ? <MasterAvatar master={master} size={20} /> : <Crown className="size-4 text-muted-foreground" />}
        <h1 className="text-[13px] font-semibold">{master?.name ?? t('Master')}</h1>
        <MasterActivityDot activity={activity} />
        <Button size="sm" variant="ghost" className="ml-auto" data-master-settings onClick={() => openSettings('master')}>
          <Settings2 />
          {t('Settings')}
        </Button>
        <Button
          size="sm"
          data-master-new-chat
          disabled={!master || master.paused}
          onClick={() => void startMasterChat().catch(failed(t('The chat did not open')))}
        >
          <MessageSquarePlus />
          {t('New chat')}
        </Button>
      </div>
      <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-3xl flex-col gap-2 p-4">
          {master ? <Conversations /> : <p className="py-6 text-center text-xs text-muted-foreground">{t('This computer has no Master.')}</p>}
        </div>
      </div>
    </div>
  )
}
