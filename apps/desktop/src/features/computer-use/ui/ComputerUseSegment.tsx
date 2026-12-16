import { Monitor, Square } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useShortcutLabel } from '@/keybindings/keybinding-registry'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'
import { useOperatingThreads, type OperatingThread } from '../model/selectors'
import { stopAllComputerUse, stopChat } from '../model/stop'
import { STOP_COMMAND } from '../model/stop-shortcut'

// The status bar's screen, lit while any chat operates a window (docs/specs/computer-use.md): its menu
// lists those chats, each stopped on its own, and Stop for all of them with its key.

export function ComputerUseSegment() {
  const chats = useOperatingThreads()
  const shortcut = useShortcutLabel(STOP_COMMAND)
  if (chats.length === 0) return null
  const operated = (chat: OperatingThread) => (chat.wholeScreen ? t('Whole screen') : chat.target ? chat.target.title || chat.target.app : null)
  const asking = chats.some((c) => c.activity === 'asking')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex h-full items-center gap-1 px-1.5 hover:bg-accent"
        aria-label={t('Computer use')}
        data-computer-use-segment={asking ? 'asking' : 'acting'}
      >
        <Monitor className={cn('size-3.5', asking ? 'text-agent-question' : 'text-sky-500 motion-safe:animate-pulse')} aria-hidden="true" />
        {chats.length > 1 && <span className="text-[11px] tabular-nums">{chats.length}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" className="min-w-64">
        {chats.map((chat) => (
          <DropdownMenuItem key={chat.id} onSelect={() => stopChat(chat.hostId, chat.id)} data-computer-use-segment-chat={chat.id}>
            <Monitor className={cn('size-3.5', chat.activity === 'asking' ? 'text-agent-question' : 'text-sky-500')} aria-hidden="true" />
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate">{chat.title}</span>
              {operated(chat) && <span className="truncate text-[10px] text-muted-foreground">{operated(chat)}</span>}
            </span>
            <Square className="size-2.5 fill-current text-muted-foreground" aria-label={t('Stop computer use')} />
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={stopAllComputerUse} data-computer-use-stop-all>
          <Square className="size-3 fill-current" aria-hidden="true" />
          {t('Stop all')}
          {shortcut && <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
