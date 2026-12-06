import { useRef } from 'react'
import {
  AppWindow,
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Columns2,
  Copy,
  CopyX,
  ExternalLink,
  Hash,
  ListX,
  PanelLeftClose,
  PanelRightClose,
  PanelTopOpen,
  Pencil,
  Pin,
  PinOff,
  SquareArrowOutUpRight,
  X
} from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { setTabMeta, useTabLayout } from '@/stores/tab-layout-store'
import { type SplitSide } from '@/stores/layout-tree'
import { tabSelection } from '@/stores/list-selection'
import { currentUrl } from '@/stores/browser-tab-store'
import { cn } from '@/lib/utils'
import {
  absoluteEditorPath,
  canRenameTab,
  closeWorkspaceTabs,
  duplicateBrowserTab,
  workspaceOfTab,
  type WorkspaceTab
} from './workspace-tab-model'
import { moveToDrawer, moveToTabStrip } from './drawer-tab-moves'
import { canOpenInNewWindow, openTabInNewWindow } from '@/lib/workspace-window'
import { closeGroup, splitTabTo } from './tab-group-commands'
import { layoutKeyOf, layoutSplits } from '@/lib/layout-key'
import { shortcutLabel } from './tab-shortcuts'
import { ForkChatTabMenuItem } from '@/components/native-chat/NativeChatForkMenuItem'
import { ContinueInTerminalTabMenuItem } from '@/components/native-chat/NativeChatTerminalMenuItem'
import { setChatArchived } from '@/chat-rename-archive'
import { t } from '@/i18n/i18n'

// Items and order follow Orca's SortableTabContextMenu, EditorFileTabContextMenu and BrowserTab menus.

// Why: a fixed width wraps long labels and Windows' wider shortcut chips; size to content, capped.
const MENU_CLASS = 'min-w-[13rem] max-w-[calc(100vw-1rem)] whitespace-nowrap'

const TAB_COLORS: { label: string; value: string | null }[] = [
  { label: t('None'), value: null },
  { label: t('Blue'), value: '#3b82f6' },
  { label: t('Purple'), value: '#a855f7' },
  { label: t('Pink'), value: '#ec4899' },
  { label: t('Red'), value: '#ef4444' },
  { label: t('Orange'), value: '#f97316' },
  { label: t('Yellow'), value: '#eab308' },
  { label: t('Green'), value: '#22c55e' },
  { label: t('Teal'), value: '#14b8a6' },
  { label: t('Gray'), value: '#9ca3af' }
]

const SPLIT_SIDES: { side: SplitSide; label: string; icon: React.ReactNode }[] = [
  { side: 'right', label: t('Right'), icon: <ArrowRight className="size-3.5 shrink-0" /> },
  { side: 'left', label: t('Left'), icon: <ArrowLeft className="size-3.5 shrink-0" /> },
  { side: 'down', label: t('Down'), icon: <ArrowDown className="size-3.5 shrink-0" /> },
  { side: 'up', label: t('Up'), icon: <ArrowUp className="size-3.5 shrink-0" /> }
]

function copyText(text: string): void {
  void navigator.clipboard.writeText(text).catch(() => undefined)
}

export function TabContextMenu({
  workspaceId,
  groupId,
  tab,
  groupTabs,
  hasSplit,
  inDrawer = false,
  open,
  point,
  onOpenChange,
  onRename
}: {
  workspaceId: string
  groupId: string
  tab: WorkspaceTab
  /** The group's tabs in strip order. */
  groupTabs: WorkspaceTab[]
  hasSplit: boolean
  /** A tool drawer's tab: it moves back to the strip, and the drawer has no splits. */
  inDrawer?: boolean
  open: boolean
  point: { x: number; y: number }
  onOpenChange: (open: boolean) => void
  onRename: () => void
}) {
  const meta = useTabLayout((s) => s.meta)
  const isPinned = meta[tab.id]?.pinned === true
  const index = groupTabs.findIndex((t) => t.id === tab.id)
  const unpinned = (list: WorkspaceTab[]) => list.filter((t) => !meta[t.id]?.pinned)
  const others = unpinned(groupTabs.filter((t) => t.id !== tab.id))
  const toRight = unpinned(groupTabs.slice(index + 1))
  const toLeft = unpinned(groupTabs.slice(0, index))
  // Right-clicking one of several selected tabs acts on the selection.
  const selectedIds = tabSelection.use((s) => (s.scope === groupId && s.ids.length > 1 && s.ids.includes(tab.id) ? s.ids : null))
  const selected = selectedIds ? unpinned(groupTabs.filter((t) => selectedIds.includes(t.id))) : null
  const renameAfterClose = useRef(false)
  const close = (list: WorkspaceTab[]) => closeWorkspaceTabs(workspaceId, list)
  const canOpenInWindow = canOpenInNewWindow() && tab.kind !== 'start'

  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange} modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          aria-hidden
          tabIndex={-1}
          className="pointer-events-none fixed size-px opacity-0"
          style={{ left: point.x, top: point.y }}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        data-tab-context-menu={tab.id}
        className={MENU_CLASS}
        sideOffset={0}
        align="start"
        onCloseAutoFocus={(event) => {
          if (!renameAfterClose.current) return
          renameAfterClose.current = false
          // Why: opening the input in onSelect lets the closing menu take focus back and blur it.
          event.preventDefault()
          onRename()
        }}
      >
        {groupTabs.length > 1 && !inDrawer && layoutSplits(layoutKeyOf(workspaceId)) && (
          <>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="[&>svg:last-child]:size-3.5">
                <Columns2 className="size-3.5 shrink-0" />
                {t('Move Tab to Split')}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="max-w-[calc(100vw-1rem)] whitespace-nowrap">
                {SPLIT_SIDES.map(({ side, label, icon }) => (
                  <DropdownMenuItem key={side} data-split-side={side} onSelect={() => splitTabTo(workspaceId, tab.id, groupId, side)}>
                    {icon}
                    {label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSeparator />
          </>
        )}
        {(tab.kind === 'terminal' || tab.kind === 'browser') && (
          <>
            {inDrawer ? (
              <DropdownMenuItem data-menu-action="move-to-tab-strip" onSelect={() => moveToTabStrip(workspaceId, tab.id)}>
                <SquareArrowOutUpRight className="size-3.5" />
                {t('Move to Tab Strip')}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem data-menu-action="move-to-drawer" onSelect={() => moveToDrawer(workspaceId, tab.id)}>
                <PanelTopOpen className="size-3.5" />
                {t('Move to Drawer')}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
          </>
        )}
        {tab.kind === 'browser' && (
          <>
            <DropdownMenuItem onSelect={() => duplicateBrowserTab(workspaceId, tab.id)}>
              <Copy className="size-3.5" />
              {t('Duplicate Tab')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {tab.kind === 'chat' && (
          <>
            <ForkChatTabMenuItem session={tab.session} />
            <ContinueInTerminalTabMenuItem session={tab.session} />
            <DropdownMenuItem
              data-menu-action={tab.session.archived ? 'unarchive' : 'archive'}
              onSelect={() => void setChatArchived(tab.session.id, !tab.session.archived)}
            >
              {tab.session.archived ? <ArchiveRestore className="size-3.5" /> : <Archive className="size-3.5" />}
              {tab.session.archived ? t('Unarchive Thread') : t('Archive Thread')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {canOpenInWindow && (
          <>
            <DropdownMenuItem data-menu-action="open-window" onSelect={() => openTabInNewWindow({ tabId: tab.id, kind: tab.kind }, undefined, workspaceOfTab)}>
              <AppWindow className="size-3.5" />
              {t('Open in New Window')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={() => setTabMeta(tab.id, { pinned: !isPinned })}>
          {isPinned ? <PinOff className="size-3.5 shrink-0" /> : <Pin className="size-3.5 shrink-0" />}
          {isPinned ? t('Unpin Tab') : t('Pin Tab')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => copyText(tab.id)}>
          <Hash className="size-3.5" />
          {t('Copy Tab ID')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {selected && (
          <DropdownMenuItem
            data-menu-action="close-selected"
            disabled={selected.length === 0}
            onSelect={() => {
              tabSelection.reset()
              close(selected)
            }}
          >
            <X className="size-3.5" />
            {t('Close {n} Selected Tabs', { n: selected.length })}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem data-menu-action="close" disabled={isPinned} onSelect={() => !isPinned && close([tab])}>
          <X className="size-3.5" />
          {t('Close')}
          <DropdownMenuShortcut>{shortcutLabel('tab.close')}</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem data-menu-action="close-others" disabled={others.length === 0} onSelect={() => close(others)}>
          {tab.kind === 'chat' || tab.kind === 'terminal' ? <ListX className="size-3.5" /> : <CopyX className="size-3.5" />}
          {t('Close Others')}
        </DropdownMenuItem>
        {tab.kind === 'editor' && (
          <DropdownMenuItem
            onSelect={() => close(unpinned(groupTabs.filter((t) => t.kind === 'editor')))}
          >
            <ListX className="size-3.5" />
            {t('Close All Editor Tabs')}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem data-menu-action="close-right" disabled={toRight.length === 0} onSelect={() => close(toRight)}>
          <PanelRightClose className="size-3.5" />
          {t('Close Tabs To The Right')}
        </DropdownMenuItem>
        <DropdownMenuItem data-menu-action="close-left" disabled={toLeft.length === 0} onSelect={() => close(toLeft)}>
          <PanelLeftClose className="size-3.5" />
          {t('Close Tabs To The Left')}
        </DropdownMenuItem>
        {hasSplit && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => closeGroup(workspaceId, groupId, groupTabs)}>
              <X className="size-3.5" />
              {t('Close workspace')}
            </DropdownMenuItem>
          </>
        )}
        {tab.kind === 'browser' && (
          <DropdownMenuItem
            disabled={!/^https?:/.test(currentUrl(tab.browser))}
            onSelect={() => window.open(currentUrl(tab.browser), '_blank', 'noopener')}
          >
            <ExternalLink className="size-3.5" />
            {t('Open In Browser')}
          </DropdownMenuItem>
        )}
        {tab.kind === 'editor' && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => copyText(absoluteEditorPath(workspaceId, tab.editor.path))}>
              <Copy className="size-3.5" />
              {t('Copy Path')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => copyText(tab.editor.path)}>
              <Copy className="size-3.5" />
              {t('Copy Relative Path')}
            </DropdownMenuItem>
          </>
        )}
        {canRenameTab(tab) && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem data-menu-action="rename" onSelect={() => (renameAfterClose.current = true)}>
              <Pencil className="size-3.5" />
              {t('Change Title')}
            </DropdownMenuItem>
            <div className="px-2 pt-1.5 pb-1">
              <div className="mb-1.5 text-xs font-medium text-muted-foreground">{t('Tab Color')}</div>
              <div className="flex flex-wrap gap-2">
                {TAB_COLORS.map((color) => (
                  <DropdownMenuItem
                    key={color.label}
                    aria-label={color.label}
                    className={cn(
                      'relative h-4 w-4 min-w-4 rounded-full border p-0',
                      (meta[tab.id]?.color ?? null) === color.value &&
                        'ring-1 ring-foreground/70 ring-offset-1 ring-offset-popover',
                      color.value ? 'border-transparent' : 'border-muted-foreground/50 bg-transparent'
                    )}
                    style={color.value ? { backgroundColor: color.value } : undefined}
                    onSelect={() => setTabMeta(tab.id, { color: color.value })}
                  >
                    {color.value === null && <span className="absolute block h-px w-3 rotate-45 bg-muted-foreground/80" />}
                  </DropdownMenuItem>
                ))}
              </div>
            </div>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
