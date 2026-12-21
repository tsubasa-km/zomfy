import { ArrowUpRight, MessageSquarePlus } from 'lucide-react'
import { toast } from 'sonner'
import type { MasterChatFrom } from '@zomfy/protocol'
import { useThreads, type ThreadRecord } from '@/features/threads'
import { masterFromLink, useMaster } from '@/features/master'
import { openExternalUrl } from '@/lib/link-routing'
import { showThread } from '@/chat-actions'
import { startMasterChat } from '@/app/master-chats'
import { MasterAvatar } from './MasterAvatar'
import { t } from '@/i18n/i18n'

// The strip above a Master chat (docs/specs/master/overview.md): the Master and, for a chat asked
// from elsewhere, where from ("from Discord · asked by Alex"), with a link back.

const SOURCE_LABELS: Record<MasterChatFrom['source'], string> = {
  zomfy: 'Zomfy',
  discord: 'Discord',
  slack: 'Slack',
  github: 'GitHub',
  linear: 'Linear',
  webhook: 'Webhook'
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

export function MasterChatHeader({ session }: { session: ThreadRecord }) {
  const master = useMaster((s) => s.master)
  if (session.origin !== 'master' || session.parentId) return null
  return (
    <div className="mx-auto flex w-full max-w-3xl items-center gap-2 px-6 pt-2 pb-4 text-[12px]" data-master-chat-header>
      {master ? <MasterAvatar master={master} size={18} /> : null}
      <span className="font-medium">{master?.name ?? t('Master')}</span>
      {session.masterFrom ? (
        <>
          <span className="text-muted-foreground/60">·</span>
          <FromLine from={session.masterFrom} />
        </>
      ) : null}
      {master && !master.paused ? (
        <button
          type="button"
          data-master-header-new-chat
          title={t('A new chat with {name}', { name: master.name })}
          onClick={() =>
            void startMasterChat().catch((e: unknown) =>
              toast.error(t('The chat did not open'), { description: e instanceof Error ? e.message : String(e) })
            )
          }
          className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <MessageSquarePlus className="size-3.5" />
          {t('New chat')}
        </button>
      ) : null}
    </div>
  )
}
