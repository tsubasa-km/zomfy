import { lazy, memo, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { filePathDrag, type DraggedPaths } from '@/lib/file-path-drag'
import { usePaneSidebarFolderId } from '@/session-store'
import { holdsProjectPanes, layoutKeyOf } from '@/lib/layout-key'
import { getThread, ensureSessionLoaded, placeOfThread } from '@/features/threads'
import { paneSidebarKey } from '@/features/layout'
import { QuickStart } from '@/components/QuickStart'
import { ThreadView } from '@/components/ThreadView'
import { TerminalTabBody } from '@/components/terminal/TerminalPaneTree'
import { BrowserTabView } from './BrowserTabView'
import { ToolDrawer } from './ToolDrawer'
import { useDrawerEdge } from '@/stores/drawer-dock-store'
import { EmptyPane } from './EmptyPane'
import { WindowEmptyPane } from './WindowEmptyPane'
import { ErrorBoundary, ViewError } from '@/components/ErrorBoundary'
import { ProjectPanelView } from './project-panels'
import { PaneActionsMenu, TabStrip } from './TabStrip'
import { PaneHeader } from './PaneHeader'
import { closeGroup } from './tab-group-commands'
import { PaneSidebar, PaneSidebarToggle } from './PaneSidebar'
import { usePane } from './PaneContext'
import { dropHintRect } from './tab-drop-geometry'
import { resolveTabDropTarget, setInsertionMark, tabDrag, type DraggedTab, type DropZone } from './tab-drag'
import { focusGroup, moveTabTo, openChatAt, openDrawerTabAt, openFilesAt, splitTabTo } from './tab-group-commands'
import { dropProjectOnPane } from '@/app/pane-projects'
import type { ProjectOnHost } from '@/lib/project-drop'
import { sidebarDrag, type DragItem } from '@/components/sidebar/sidebar-drag'
import './pane-split-commands'
import { tabFolderId, type Tab } from './tab-model'
import { keptChatIds, mountedTabs } from './keep-mounted-tabs'
import { TabShownContext } from './tab-shown'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'

// The editors bring Monaco (megabytes of script); loaded on the first file or diff tab, not at startup.
const FileEditorView = lazy(() => import('@/components/FileEditorView').then((m) => ({ default: m.FileEditorView })))
const DiffTabView = lazy(() => import('@/components/EditorTabViews').then((m) => ({ default: m.DiffTabView })))

// The hint covers the place the new split takes: a share of the whole pane, its sidebar included.
const pct = (share: number) => `${share * 100}%`
const overlayRect = (zone: DropZone): React.CSSProperties => {
  const r = dropHintRect(zone)
  return { left: pct(r.left), top: pct(r.top), width: pct(r.width), height: pct(r.height) }
}

/** Memoised: the tab objects are kept while unchanged, so another tab's change leaves this view alone. */
const TabBody = memo(function TabBody({ tab }: { tab: Tab }) {
  switch (tab.kind) {
    case 'start':
      return (
        <div key={tab.id} className="flex min-h-0 flex-1 flex-col overflow-y-auto">
          <QuickStart tabId={tab.id} />
        </div>
      )
    case 'chat':
      return <ThreadView key={tab.id} session={tab.session} />
    case 'terminal':
      return <TerminalTabBody key={tab.id} tabId={tab.id} terminal={tab.terminal} />
    case 'editor':
      return (
        <Suspense fallback={<div key={tab.id} className="min-h-0 flex-1 bg-editor-surface" />}>
          {tab.editor.kind === 'file' ? <FileEditorView key={tab.id} tab={tab.editor} /> : <DiffTabView key={tab.id} tab={tab.editor} />}
        </Suspense>
      )
    case 'browser':
      return <BrowserTabView key={tab.id} tab={tab.browser} />
    case 'panel':
      return (
        // The panel keeps clear of the drawer's handle itself; what it holds (a side chat) keeps no inset of its own.
        <div
          key={tab.id}
          className="flex min-h-0 flex-1 flex-col overflow-hidden bg-sidebar pt-(--tab-top-inset) pr-(--tab-right-inset) pb-(--tab-bottom-inset) pl-(--tab-left-inset) text-sidebar-foreground *:[--tab-bottom-inset:0px] *:[--tab-left-inset:0px] *:[--tab-right-inset:0px] *:[--tab-top-inset:0px]"
        >
          <ProjectPanelView id={tab.panel.panel} folderId={tab.panel.folderId} />
        </div>
      )
  }
})

/**
 * A tab's body in its error boundary: one tab that fails to render keeps to its own pane. Hidden,
 * it stays mounted under the tab in front with its contents skipped (`content-visibility: hidden`):
 * not drawn, not laid out, out of reach of focus, assistive tech and find, yet keeping what was laid
 * out and its scroll position, so coming to the front costs a few milliseconds. `visibility` and
 * `inert` would each restyle every node of a long transcript on the way back.
 */
function TabBodyFrame({ tab, hidden }: { tab: Tab; hidden?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  // Focus does not stay in a body that went out of sight: keys would go to a hidden composer.
  useLayoutEffect(() => {
    const active = document.activeElement
    if (hidden && active instanceof HTMLElement && ref.current?.contains(active)) active.blur()
  }, [hidden])
  return (
    <div
      ref={ref}
      data-tab-body={tab.id}
      data-tab-body-hidden={hidden || undefined}
      // Every body takes the same place, hidden or not; a hidden one goes under the rest, so the
      // pointer reaches only the one in front (its contents are skipped, but its box is there).
      // Nothing inherited changes on the way back (`pointer-events` would restyle every node below).
      className={cn('absolute inset-0 flex min-h-0 min-w-0 flex-col', hidden && '[z-index:-1] [content-visibility:hidden]')}
    >
      <TabShownContext.Provider value={!hidden}>
        <ErrorBoundary fallback={(error, reset) => <ViewError error={error} onRetry={reset} />}>
          <TabBody tab={tab} />
        </ErrorBoundary>
      </TabShownContext.Provider>
    </div>
  )
}

/** Orca's TabGroupPanel: one split pane with its own tab row, body, and drop targets. Memoised (see WorkspaceTabs). */
export const TabGroupPane = memo(function TabGroupPane({
  layoutKey,
  groupId,
  tabs,
  activeId,
  isFocused,
  hasSplit,
  trailing,
  emptyHint,
  sidebar
}: {
  layoutKey: string
  groupId: string
  tabs: Tab[]
  activeId: string | null
  isFocused: boolean
  hasSplit: boolean
  trailing?: React.ReactNode
  emptyHint: string
  /** Whether the pane has a right sidebar of its own (docs/specs/pane-sidebars.md). */
  sidebar: boolean
}) {
  const active = tabs.find((t) => t.id === activeId) ?? null
  // The chats shown last stay mounted behind the tab in front, hidden, whichever set they are in:
  // going back to one (another tab, another set, closing the New thread tab) shows it at once,
  // where mounting a long chat's transcript again stalls the window for a moment. Only chats:
  // other kinds are cheap to mount or keep their view elsewhere (terminals), and a browser tab's
  // view is not hidden by its page's styles.
  const [kept, setKept] = useState<readonly string[]>([])
  const nextKept = keptChatIds(kept, active?.id ?? null, tabs)
  if (nextKept !== kept) setKept(nextKept)
  const bodies = mountedTabs(tabs, active?.id ?? null, nextKept)
  const activeChatId = active?.kind === 'chat' ? active.id : undefined
  // The pane works in its front tab's workspace, else the last one it had
  // (docs/specs/panes-as-workspaces.md): its "+", pins and sidebar act on it. The drawer is the
  // tab's: it holds that tab's terminals.
  const { pane, shown } = usePane(layoutKey, groupId, tabs, active?.id ?? null)
  const context = pane.toolsFolder
  const home = !holdsProjectPanes(layoutKey) ? layoutKey : active ? tabFolderId(active) : null
  const [zone, setZone] = useState<DropZone | null>(null)
  const drawer = Boolean(active && home && active.kind !== 'start')
  const drawerEdge = useDrawerEdge()
  // The pane's own right sidebar, on the pane's workspace.
  const scope = layoutKeyOf(layoutKey)
  const sidebarKey = paneSidebarKey(scope, groupId)
  const ownSidebarFolder = usePaneSidebarFolderId(scope)
  const sidebarFolder = holdsProjectPanes(scope) ? context : ownSidebarFolder
  const showSidebar = sidebar && sidebarFolder !== null

  useEffect(() => {
    if (activeChatId) void ensureSessionLoaded(activeChatId)
  }, [activeChatId])

  // Tabs move only within their own workspace, as before; the floating panel is another workspace.
  // A drawer's tab is in no group, so like a file it splits from every edge (docs/specs/drawer-tabs.md).
  const asDropped = (drag: DraggedTab): DraggedTab => (drag.fromDrawer ? { ...drag, groupId: '' } : drag)
  const dropRef = tabDrag.useDropTarget({
    accepts: (drag) => layoutKeyOf(drag.layoutKey) === layoutKeyOf(layoutKey),
    over: (drag, { point, element }) => {
      const target = resolveTabDropTarget(asDropped(drag), groupId, element, point)
      setInsertionMark(target.kind === 'insert' ? target.mark : null)
      setZone(target.kind === 'split' ? target.side : target.kind === 'move' ? 'center' : null)
    },
    leave: () => {
      setInsertionMark(null)
      setZone(null)
    },
    drop: (drag, { point, element }) => {
      const target = resolveTabDropTarget(asDropped(drag), groupId, element, point)
      if (drag.fromDrawer) openDrawerTabAt(layoutKey, drag.tabId, target)
      else if (target.kind === 'insert') moveTabTo(layoutKey, drag.tabId, target.groupId, target.index)
      else if (target.kind === 'split') splitTabTo(layoutKey, drag.tabId, target.groupId, target.side)
      else if (target.kind === 'move') moveTabTo(layoutKey, drag.tabId, target.groupId, Number.MAX_SAFE_INTEGER)
    }
  })

  // Files from the explorer open here, or in a new split from the pane's edge. As a drag they come
  // from no tab, so every edge splits and the body adds them to this pane.
  const asTab = (drag: DraggedPaths): DraggedTab => ({ layoutKey: drag.folderId, tabId: '', groupId: '', kind: 'editor' })
  const fileDropRef = filePathDrag.useDropTarget({
    accepts: (drag) => (drag.files?.length ?? 0) > 0 && layoutKeyOf(drag.folderId) === layoutKeyOf(layoutKey),
    over: (drag, { point, element }) => {
      const target = resolveTabDropTarget(asTab(drag), groupId, element, point)
      setInsertionMark(target.kind === 'insert' ? target.mark : null)
      setZone(target.kind === 'split' ? target.side : target.kind === 'move' ? 'center' : null)
    },
    leave: () => {
      setInsertionMark(null)
      setZone(null)
    },
    drop: (drag, { point, element }) => {
      const target = resolveTabDropTarget(asTab(drag), groupId, element, point)
      openFilesAt(layoutKey, drag.folderId, drag.files ?? [], target)
    }
  })
  // A thread dragged from the left sidebar opens as a tab the same way; a project card shows that
  // project here (docs/specs/project-drag-to-panes.md), in the window's panes only.
  const droppedChat = (item: DragItem) => {
    const session = item.sessionId ? getThread(item.sessionId) : undefined
    return session && !session.sideOf && layoutKeyOf(placeOfThread(session).folderId) === layoutKeyOf(layoutKey) ? session : null
  }
  const droppedProject = (item: DragItem): ProjectOnHost[] | null =>
    item.kind === 'project' && !item.sessionId && holdsProjectPanes(layoutKeyOf(layoutKey))
      ? [{ hostId: item.hostId, projectId: item.id }, ...(item.copies ?? [])]
      : null
  const chatAsTab = (folder: string): DraggedTab => ({ layoutKey: folder, tabId: '', groupId: '', kind: 'chat' })
  const droppedAsTab = (item: DragItem): DraggedTab => {
    const chat = droppedChat(item)
    return chatAsTab(chat ? placeOfThread(chat).folderId : layoutKey)
  }
  const chatDropRef = sidebarDrag.useDropTarget({
    accepts: (item) => droppedChat(item) !== null || droppedProject(item) !== null,
    over: (item, { point, element }) => {
      const target = resolveTabDropTarget(droppedAsTab(item), groupId, element, point)
      // A project opens in the whole pane, from its tab row too: no place among the tabs is marked.
      const project = droppedChat(item) === null
      setInsertionMark(target.kind === 'insert' && !project ? target.mark : null)
      setZone(target.kind === 'split' ? target.side : target.kind === 'move' || (project && target.kind === 'insert') ? 'center' : null)
    },
    leave: () => {
      setInsertionMark(null)
      setZone(null)
    },
    drop: (item, { point, element }) => {
      const target = resolveTabDropTarget(droppedAsTab(item), groupId, element, point)
      const session = droppedChat(item)
      const project = session ? null : droppedProject(item)
      if (session) openChatAt(layoutKey, session.id, target)
      else if (project) dropProjectOnPane(groupId, { hostId: project[0]!.hostId, projectId: project[0]!.projectId }, target.kind === 'split' ? target.side : null)
    }
  })
  const paneRef = useCallback(
    (element: HTMLDivElement | null) => {
      dropRef(element)
      fileDropRef(element)
      chatDropRef(element)
    },
    [dropRef, fileDropRef, chatDropRef]
  )

  return (
    // A press anywhere in the pane, its sidebar too, makes it the one being worked in.
    // The whole pane, sidebar included, is the drop target: a split divides all of it.
    <div
      ref={paneRef}
      data-tab-pane={groupId}
      className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      onPointerDown={() => !isFocused && focusGroup(layoutKey, groupId)}
    >
      {/* The header row spans the pane, its sidebar included (docs/specs/project-panes.md). */}
      <PaneHeader
        pane={pane}
        isFocused={isFocused}
        hasSplit={hasSplit}
        actions={hasSplit ? <PaneActionsMenu onCloseGroup={() => closeGroup(layoutKey, groupId, tabs)} /> : undefined}
        end={
          <>
            {trailing}
            {showSidebar && (
              <div className="flex shrink-0 items-center pl-1" data-pane-tools>
                <PaneSidebarToggle paneKey={sidebarKey} />
              </div>
            )}
          </>
        }
      />
      <div className="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <div
        data-tab-group-id={groupId}
        data-focused={isFocused ? 'true' : 'false'}
        className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
      >
        <TabStrip
          pane={pane}
          tabs={shown}
          activeId={active?.id ?? null}
          isFocused={isFocused}
          hasSplit={hasSplit}
        />
        {/* Under a drawer's handle the tab's content keeps clear of that edge, each kind in its own way (--tab-*-inset). */}
        <div
          data-tab-group-body-id={groupId}
          className="relative flex min-h-0 min-w-0 flex-1 flex-col"
          data-drawer-content-edge={drawer ? drawerEdge : undefined}
        >
          {/* Their keys differ from the drawer's beside them: siblings sharing a key leave a closed
              tab's view on screen. The same key keeps a chat mounted as it comes to the front. */}
          {bodies.map((tab) => (
            <TabBodyFrame key={`body:${tab.id}`} tab={tab} hidden={tab.id !== active?.id} />
          ))}
          {active ? null : context ? (
            <EmptyPane folderId={context} groupId={groupId} hint={emptyHint} />
          ) : (
            // Nothing open and no project to offer: the list a project's empty pane shows, for the window.
            <WindowEmptyPane />
          )}
          {/* The drawer belongs to the tab on show: none without one, and each tab keeps its own. */}
          {active && home && drawer && (
            <ToolDrawer key={`drawer:${active.id}`} folderId={home} tabId={active.id} exclude={active.id} focused={isFocused} />
          )}
        </div>
      </div>
      {showSidebar && <PaneSidebar paneKey={sidebarKey} folderId={sidebarFolder} />}
      </div>
      {zone && (
        <div aria-hidden data-tab-drop-zone={zone} className="tab-drop-overlay" style={overlayRect(zone)}>
          {zone !== 'center' && (
            <span className="tab-drop-overlay__label pointer-events-none absolute bottom-2 left-2 rounded-sm px-1.5 py-0.5 font-medium">
              {t('New split')}
            </span>
          )}
        </div>
      )}
      {/* Split, the pane being worked in is outlined, so where a keystroke goes is plain to see. */}
      {hasSplit && isFocused && (
        <div aria-hidden data-focused-pane-outline className="pointer-events-none absolute inset-0 z-30 border border-highlight/60" />
      )}
    </div>
  )
})
