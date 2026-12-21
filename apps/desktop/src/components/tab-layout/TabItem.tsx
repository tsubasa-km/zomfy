import { layoutKeyOf } from "@/lib/layout-key";
import { memo, useEffect, useRef, useState } from 'react'
import { Bot, Pin, X } from 'lucide-react'
import { AgentStateDot } from '@/components/AgentStateDot'
import { ComputerUseMark } from '@/features/computer-use'
import { phaseOf, turnPhaseDot, turnPhaseLabel } from '@/lib/turn-phase'
import { Input } from '@/components/ui/input'
import { isImeOwnedKeyboardEvent } from '@/lib/ime-composition-keyboard-event'
import { cn } from '@/lib/utils'
import { keepTab, setTabMeta, useTabLayout } from '@/features/layout'
import { gestureOf, keepTextUnselected, tabSelection } from '@/stores/list-selection'
import { TabContextMenu } from './TabContextMenu'
import { TabKindIcon } from './TabKindIcon'
import { TabProjectMark } from './tab-project-mark'
import { TabHostMark, type TabHost } from './tab-host-mark'
import type { ProjectRef } from '@/features/projects'
import { DragChip } from '@/components/PointerDragLayer'
import { TAB_DRAG_ACTIVATION_DISTANCE_PX, tabDrag, useInsertionMark } from './tab-drag'
import { RENAME_TAB_EVENT } from './use-tab-keyboard'
import { renameChat } from '@/chat-rename-archive'
import {
  activateTab,
  canRenameTab,
  closeTabs,
  defaultTabTitle,
  tabFolderId,
  useFolderPlace,
  folderOfTab,
  type Tab
} from './tab-model'
import { openTabInNewWindow } from '@/lib/windows'
import { SshTagBadge } from '@/components/ssh/SshTagBadge'
import { t } from '@/i18n/i18n'

// Tab chrome follows Orca's SortableTab / EditorFileTab / BrowserTab (drop-indicator.ts, tab-width-rules.ts).

// Why: Orca's vivid insertion bar; the theme accent is too subtle for a drag cue.
const DROP_BEFORE = "before:absolute before:inset-y-0 before:left-0 before:z-10 before:w-[2px] before:bg-blue-500 before:content-['']"
const DROP_AFTER = "after:absolute after:inset-y-0 after:right-0 after:z-10 after:w-[2px] after:bg-blue-500 after:content-['']"

/** Memoised: the strip's tabs keep their objects while unchanged (keepUnchangedTabs). */
export const TabItem = memo(function TabItem({
  layoutKey: layoutKey,
  groupId,
  tab,
  groupTabs,
  active,
  groupActiveId,
  hasSplit,
  groupFocused = true,
  inDrawer = false,
  onActivate,
  paneProject,
  host
}: {
  layoutKey: string
  groupId: string
  tab: Tab
  /** The group's tabs in strip order, as of the strip's last render. */
  groupTabs: { readonly current: Tab[] }
  active: boolean
  /** The group's open tab, which joins the first Ctrl-click's selection. */
  groupActiveId: string | null
  hasSplit: boolean
  /** Whether its pane is the one being worked in; only that pane's active tab is marked in colour. */
  groupFocused?: boolean
  /** A tool drawer's tab: in no group of the layout, shown by the drawer (docs/specs/drawer-tabs.md). */
  inDrawer?: boolean
  /** Shows the tab where it is, in place of activating it in its group. */
  onActivate?: () => void
  /** Its pane's project: a tab of another one shows that project's mark (docs/specs/project-panes.md). */
  paneProject?: ProjectRef | null
  /** Its host, marked in the floating panel while it holds tabs of several hosts (tab-host-mark.tsx). */
  host?: TabHost
}) {
  // A tab acts in its own workspace, which among the window's tabs is not always its pane's.
  const folderId = tabFolderId(tab) ?? layoutKey
  // Every tab names its project (and worktree branch) on a second line, whatever else is open.
  const place = useFolderPlace(tabFolderId(tab))
  const meta = useTabLayout((s) => s.meta[tab.id])
  const preview = useTabLayout((s) => s.preview[layoutKeyOf(folderId)] === tab.id)
  const title = meta?.customTitle ?? defaultTabTitle(tab)
  const pinned = meta?.pinned === true
  const [menu, setMenu] = useState<{ x: number; y: number; open: boolean } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const dropSide = useInsertionMark(tab.id)
  const selected = tabSelection.use((s) => s.scope === groupId && s.ids.length > 1 && s.ids.includes(tab.id))
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [active])

  useEffect(() => {
    const onRename = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === tab.id && canRenameTab(tab)) setRenaming(title)
    }
    window.addEventListener(RENAME_TAB_EVENT, onRename)
    return () => window.removeEventListener(RENAME_TAB_EVENT, onRename)
  }, [tab, title])

  const close = () => !pinned && closeTabs(folderId, [tab])
  const commitRename = () => {
    if (renaming === null) return
    const next = renaming.trim()
    setRenaming(null)
    const keepHere = () => setTabMeta(tab.id, { customTitle: next && next !== defaultTabTitle(tab) ? next : undefined })
    if (tab.kind !== 'chat' || !next) return keepHere()
    // A chat's name lives on its daemon.
    void renameChat(tab.session.id, next).then((result) => {
      if (result === 'ok') setTabMeta(tab.id, { customTitle: undefined })
    })
  }
  // Whose turn the chat is (docs/specs/turn-taking-states.md); a quiet one shows its kind's icon.
  const phase = tab.kind === 'chat' ? phaseOf(tab.session) : undefined
  const dot = tab.kind === 'chat' && phase ? (turnPhaseDot(phase, tab.session.status) ?? undefined) : undefined
  const dotLabel = tab.kind === 'chat' && phase ? turnPhaseLabel(phase, tab.session.status) : undefined
  const dirty = tab.kind === 'editor' && tab.editor.dirty

  return (
    <>
      <div
        ref={ref}
        role="tab"
        aria-selected={active}
        data-tab-id={tab.id}
        data-tab-kind={tab.kind}
        data-tab-phase={phase}
        data-tab-title={title}
        data-pinned={pinned ? 'true' : 'false'}
        data-tab-selected={selected || undefined}
        data-tab-preview={preview || undefined}
        title={[host?.label, title, place].filter(Boolean).join('\n')}
        onPointerDown={(e) => {
          if (renaming !== null) return
          tabDrag.begin(e, {
            payload: () => ({ layoutKey: folderId, tabId: tab.id, groupId, kind: tab.kind, ...(inDrawer ? { fromDrawer: true } : {}) }),
            preview: <DragChip fill icon={dot ? <AgentStateDot state={dot} size="sm" /> : <TabKindIcon tab={tab} />} label={title} />,
            previewMatchesSource: true,
            activationDistance: TAB_DRAG_ACTIVATION_DISTANCE_PX,
            // Orca turns autoscroll off for tab drags: scrolling the strip under the cursor loops.
            autoScroll: false,
            // Released outside the window: the tab's workspace opens in a window of its own there (not a floating panel's tab).
            onDropOutside: (drag, screen) => openTabInNewWindow(drag, screen, folderOfTab)
          })
        }}
        onClick={(e) => {
          const gesture = gestureOf(e)
          if (gesture) {
            tabSelection.gesture(groupId, tab.id, gesture, groupActiveId, groupTabs.current.map((t) => t.id))
            return
          }
          tabSelection.reset(groupId, tab.id)
          if (onActivate) onActivate()
          else activateTab(folderId, groupId, tab.id)
        }}
        onDoubleClick={() => {
          // A preview tab's double click keeps it, as an editor's does; any other one renames.
          if (preview) keepTab(tab.id)
          else if (canRenameTab(tab)) setRenaming(title)
        }}
        onMouseDown={(e) => {
          if (e.button === 1) e.preventDefault()
          else keepTextUnselected(e)
        }}
        onAuxClick={(e) => {
          if (e.button !== 1) return
          e.preventDefault()
          close()
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          setMenu({ x: e.clientX, y: e.clientY, open: true })
        }}
        className={cn(
          // One width for every tab, whatever its name: long names end in an ellipsis, the tooltip has them whole.
          'group relative flex h-full w-[184px] shrink-0 cursor-pointer items-center gap-1.5 border-r border-border pr-1.5 pl-2.5 text-xs select-none',
          active || selected
            ? 'bg-[color-mix(in_srgb,var(--foreground)_6%,var(--card))] text-foreground'
            : 'bg-card text-muted-foreground hover:text-foreground',
          dropSide === 'before' && DROP_BEFORE,
          dropSide === 'after' && DROP_AFTER
        )}
      >
        {host && <TabHostMark host={host} />}
        <span className="flex size-4 shrink-0 items-center justify-center">
          {!inDrawer && <TabProjectMark tab={tab} paneProject={paneProject} />}
          {dot ? <AgentStateDot state={dot} size="sm" title={dotLabel} /> : <TabKindIcon tab={tab} />}
        </span>
        {renaming !== null ? (
          <Input
            autoFocus
            data-tab-rename-input="true"
            aria-label={t('Rename tab {title}', { title })}
            value={renaming}
            onChange={(e) => setRenaming(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (isImeOwnedKeyboardEvent(e)) return
              if (e.key === 'Enter') {
                e.preventDefault()
                commitRename()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setRenaming(null)
              }
            }}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            className="h-5 min-w-[72px] flex-1 px-1 py-0 text-xs"
            spellCheck={false}
          />
        ) : (
          // The name over the project it belongs to, both cut short with an ellipsis at the tab's fixed width.
          <span className="flex min-w-0 flex-1 flex-col justify-center leading-tight">
            <span className={cn('truncate', preview && 'italic')}>{title}</span>
            {place && (
              <span className="truncate text-[10px] text-muted-foreground/70" data-tab-place>
                {place}
              </span>
            )}
          </span>
        )}
        {/* A login to a saved server says how careful to be there, production above all. */}
        {tab.kind === 'terminal' && tab.terminal.connection?.tag && renaming === null && <SshTagBadge tag={tab.terminal.connection.tag} />}
        {/* An agent is typing into it (terminal_send): the bar over the terminal says who, and stops it. */}
        {tab.kind === 'terminal' && tab.terminal.agentControl?.state === 'driving' && renaming === null && (
          <Bot className="size-3 shrink-0 text-highlight" aria-label={t('An agent is typing here')} data-tab-agent-driving />
        )}
        {tab.kind === 'chat' && renaming === null && <ComputerUseMark sessionId={tab.session.id} />}
        {meta?.color && renaming === null && (
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: meta.color }} />
        )}
        {/* VS Code's close slot: a pin to unpin, an unsaved file's dot that turns into the close
            button under the pointer, or the close button on the active tab and the hovered one. */}
        {renaming === null &&
          (pinned ? (
            <button
              type="button"
              aria-label={t('Unpin Tab')}
              title={t('Unpin Tab')}
              data-tab-unpin
              className="flex h-4 w-4 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                setTabMeta(tab.id, { pinned: false })
              }}
            >
              <Pin className="size-3" />
            </button>
          ) : (
            <button
              type="button"
              aria-label={t('Close {title}', { title })}
              className={cn(
                'group/close flex h-4 w-4 shrink-0 items-center justify-center rounded-sm',
                active || dirty
                  ? 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  : 'text-transparent group-hover:text-muted-foreground hover:!bg-muted hover:!text-foreground'
              )}
              onClick={(e) => {
                e.stopPropagation()
                close()
              }}
            >
              {dirty ? (
                <>
                  <span aria-label={t('Unsaved changes')} className="size-2 rounded-full bg-foreground/60 group-hover/close:hidden" />
                  <X className="hidden size-3 group-hover/close:block" />
                </>
              ) : (
                <X className="size-3" />
              )}
            </button>
          ))}
        {active && (
          <span
            className={cn(
              'pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[2px]',
              groupFocused || !hasSplit ? 'bg-highlight' : 'bg-muted-foreground/30'
            )}
          />
        )}
      </div>
      {menu && (
        <TabContextMenu
          layoutKey={folderId}
          groupId={groupId}
          tab={tab}
          groupTabs={groupTabs.current}
          hasSplit={hasSplit}
          inDrawer={inDrawer}
          open={menu.open}
          point={menu}
          onOpenChange={(open) => setMenu((m) => m && { ...m, open })}
          onRename={() => {
            if (onActivate) onActivate()
            else activateTab(folderId, groupId, tab.id)
            setRenaming(title)
          }}
        />
      )}
    </>
  )
})
