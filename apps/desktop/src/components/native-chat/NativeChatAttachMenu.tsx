import { useEffect, useMemo, useRef, useState } from 'react'
import { AtSign, ImagePlus, MessageSquare, Plug, Plus, Sparkles, SquareTerminal } from 'lucide-react'
import type { ChatCommand, ChatMcpServer } from '@zomfy/protocol'
import { Input } from '@/components/ui/input'
import { ConnectorIcon } from '@/components/right-sidebar/session-panel/ConnectorIcon'
import { useComposerConnectors } from '@/stores/composer-connectors-store'
import { matchSkills, offeredConnectors } from './composer-menu-items'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { attachTerminal, mentionThread } from '@/lib/chat-attachments'
import { allFolders, useStore } from '@/session-store'
import type { HostAddress } from '@/daemon/hosts'
import { placeOfThread, useThreads, type ThreadRecord } from '@/features/threads'
import { shallowEqual } from '@/stores/external-store'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'

/** Chats and terminals offered, newest first; the rest stay reachable by dragging their tabs in. */
const MENU_LIMIT = 30

/**
 * The composer's +: an image, a workspace file (the @ menu), a skill or one of the chat's MCP
 * servers (a `$` chip), another thread (a `#` chip), or a snapshot of a terminal from any workspace
 * or host. Each item shows the sigil that picks the same from the keyboard (mention-sigils.md). A snapshot is saved for a chat on its host, so the
 * "New thread" tab (no `session` yet) offers what needs none.
 */
export function NativeChatAttachMenu({
  session,
  onPickImages,
  onMentionFile,
  skills = [],
  onPickSkill,
  connectors = null,
  onPickConnector
}: {
  session: ThreadRecord | null
  onPickImages: () => void
  /** Absent where no workspace's files can be listed. */
  onMentionFile?: () => void
  /** The composer's skills; the Skill entry shows when there is one. */
  skills?: ChatCommand[]
  onPickSkill?: (name: string) => void
  /** The chat whose connected MCP servers are offered; null offers none. */
  connectors?: { sessionId: string; hostId: HostAddress } | null
  onPickConnector?: (server: ChatMcpServer) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('Attach')} data-native-chat-attach>
              <Plus className="size-4" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {t('Attach')}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        side="top"
        align="start"
        className="w-56"
        // The picked item puts the caret in the composer; returning focus to + would take it back.
        onCloseAutoFocus={(event) => event.preventDefault()}
      >
        <DropdownMenuItem onSelect={onPickImages}>
          <ImagePlus />
          {t('Image…')}
        </DropdownMenuItem>
        {onMentionFile ? (
          <DropdownMenuItem onSelect={onMentionFile} data-attach-file>
            <AtSign />
            <SigilLabel mark="@">{t('File')}</SigilLabel>
          </DropdownMenuItem>
        ) : null}
        {onPickSkill && skills.length > 0 ? (
          <SkillItems
            skills={skills}
            onPick={(name) => {
              setOpen(false)
              onPickSkill(name)
            }}
          />
        ) : null}
        {connectors && onPickConnector ? <ConnectorItems chat={connectors} wanted={open} onPick={onPickConnector} /> : null}
        {session ? <SnapshotItems session={session} /> : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * An item's label, then the sigil that picks the same from the keyboard at the row's right end, where a menu
 * shows a shortcut (docs/specs/mention-sigils.md). The label takes the free space, so the sigil sits before a
 * submenu's chevron; a row without one keeps the chevron's room, and the sigils stay in one column.
 */
function SigilLabel({ mark, children, submenu = false }: { mark: '@' | '$' | '#'; children: React.ReactNode; submenu?: boolean }) {
  return (
    <>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <DropdownMenuShortcut aria-hidden className={cn('w-2.5 text-center font-mono', !submenu && 'mr-6')} data-attach-sigil={mark}>
        {mark}
      </DropdownMenuShortcut>
    </>
  )
}

/** Skills, searchable by name and description; picking one puts its chip at the caret. */
function SkillItems({ skills, onPick }: { skills: ChatCommand[]; onPick: (name: string) => void }) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger data-attach-skills>
        <Sparkles />
        <SigilLabel mark="$" submenu>
          {t('Skill')}
        </SigilLabel>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-80 w-80 overflow-y-auto">
        <SkillList skills={skills} onPick={onPick} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

/** Mounted while the submenu is open, so each opening starts with an empty search that has focus. */
function SkillList({ skills, onPick }: { skills: ChatCommand[]; onPick: (name: string) => void }) {
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  // The menu focuses its first row (keyboard) or keeps the trigger's (pointer) as it opens; typing goes to the search.
  useEffect(() => {
    const frame = requestAnimationFrame(() => search.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])
  const shown = matchSkills(skills, query)
  return (
    <>
      <div className="p-1">
        <Input
          ref={search}
          value={query}
          placeholder={t('Search skills')}
          aria-label={t('Search skills')}
          className="h-7 text-xs md:text-xs"
          data-attach-skill-search
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // The menu's own keys move between rows; the rest are typing, not its type-ahead.
            if (event.key === 'Enter' && shown[0]) {
              event.preventDefault()
              onPick(shown[0].name)
              return
            }
            if (!['ArrowDown', 'ArrowUp', 'Escape', 'Tab'].includes(event.key)) event.stopPropagation()
          }}
        />
      </div>
      {shown.length === 0 ? <DropdownMenuItem disabled>{t('No matching skills')}</DropdownMenuItem> : null}
      {shown.map((skill) => (
        <DropdownMenuItem key={skill.name} data-attach-skill={skill.name} onSelect={() => onPick(skill.name)}>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-mono text-xs">/{skill.name}</span>
            {skill.description ? <span className="block truncate text-xs text-muted-foreground">{skill.description}</span> : null}
          </span>
        </DropdownMenuItem>
      ))}
    </>
  )
}

/** The chat's connected MCP servers, read when the menu opens; each goes in as an `@mcp:` chip. */
function ConnectorItems({
  chat,
  wanted,
  onPick
}: {
  chat: { sessionId: string; hostId: HostAddress }
  wanted: boolean
  onPick: (server: ChatMcpServer) => void
}) {
  const entry = useComposerConnectors(chat.sessionId, chat.hostId, wanted)
  const servers = offeredConnectors(entry.servers)
  // An agent that lists no servers (or none connected) gets no entry.
  if (entry.status !== 'loading' && servers.length === 0) return null
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger data-attach-connectors>
        <Plug />
        <SigilLabel mark="$" submenu>
          {t('Connector')}
        </SigilLabel>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-80 w-72 overflow-y-auto">
        {servers.length === 0 ? <DropdownMenuItem disabled>{t('Loading connectors…')}</DropdownMenuItem> : null}
        {servers.map((server) => (
          <DropdownMenuItem key={server.name} data-attach-connector={server.name} onSelect={() => onPick(server)}>
            <ConnectorIcon server={server} className="size-4" />
            <span className="min-w-0 flex-1 truncate">{server.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

/** Other chats and terminals, each attached as a snapshot. */
function SnapshotItems({ session }: { session: ThreadRecord }) {
  const others = useThreads((threads) => threads.filter((s) => s.id !== session.id && !s.sideOf), shallowEqual)
  const terminals = useStore((s) => s.terminals)
  const hosts = useStore((s) => s.hosts)
  const folderName = useMemo(() => {
    const names = new Map(allFolders({ hosts }).map((w) => [w.id, w.displayName || w.name]))
    return (id: string) => names.get(id) ?? ''
  }, [hosts])
  // This workspace's first, then the newest.
  const here = placeOfThread(session).folderId
  const order = <T extends { createdAt: number }>(list: T[], folderOf: (item: T) => string) =>
    list
      .toSorted((a, b) => Number(folderOf(b) === here) - Number(folderOf(a) === here) || b.createdAt - a.createdAt)
      .slice(0, MENU_LIMIT)
  const chats = order(others, (chat) => placeOfThread(chat).folderId)
  // Run terminals under code blocks count too; often they are the only ones open.
  const shells = order(terminals, (terminal) => terminal.folderId)
  const attach = (run: () => Promise<void>) => void run().catch(() => undefined)

  return (
    <>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <MessageSquare />
          <SigilLabel mark="#" submenu>
            {t('Thread')}
          </SigilLabel>
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="max-h-80 w-72 overflow-y-auto">
          {chats.length === 0 ? <DropdownMenuItem disabled>{t('No other threads')}</DropdownMenuItem> : null}
          {chats.map((chat) => (
            <DropdownMenuItem key={chat.id} data-attach-chat={chat.id} onSelect={() => mentionThread(session, chat.id)}>
              <span className="min-w-0 flex-1 truncate">{chat.title}</span>
              <span className="max-w-24 shrink-0 truncate text-xs text-muted-foreground">{folderName(placeOfThread(chat).folderId)}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          <SquareTerminal />
          {t('Terminal')}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="max-h-80 w-72 overflow-y-auto">
          {shells.length === 0 ? <DropdownMenuItem disabled>{t('No terminals open')}</DropdownMenuItem> : null}
          {shells.map((terminal) => (
            <DropdownMenuItem
              key={terminal.id}
              data-attach-terminal={terminal.id}
              onSelect={() => attach(() => attachTerminal(session, terminal.id))}
            >
              <span className="min-w-0 flex-1 truncate">{terminal.customTitle || terminal.title}</span>
              <span className="max-w-24 shrink-0 truncate text-xs text-muted-foreground">
                {terminal.inline ? t('Run in thread') : folderName(terminal.folderId)}
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </>
  )
}
