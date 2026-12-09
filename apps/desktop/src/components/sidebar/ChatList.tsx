import { Fragment, type ReactNode } from 'react'
import { ChevronRight, MessageSquare, MoreHorizontal, Plus } from 'lucide-react'
import { floatingFolderId, useStore, type HostedProject, type HostedFolder } from '@/session-store'
import { placeOfThread, projectOfThread, useThreads, type ThreadRecord } from '@/features/threads'
import { listedProject } from '@/features/projects'
import { openStartTab } from '@/app/start-tabs'
import { toggleProjectCollapsed, toggleSectionCollapsed, useSidebarStore } from '@/stores/sidebar-store'
import { ProjectBadge, ProjectMark } from '@/components/sidebar/project-mark'
import { useProjectCatalog } from '@/stores/project-catalog-store'
import { useSetting } from '@/stores/settings-store'
import { SessionRow } from '@/components/sidebar/SessionRow'
import { TurnGroupMark } from '@/components/TurnGroupMark'
import { type ChatCardInfo } from '@/components/sidebar/ChatCard'
import { useWaitingGlow } from '@/components/native-chat/composer-waiting-glow'
import { useOpenPaneProjects } from '@/components/tab-layout/PaneContext'
import '@/components/native-chat/composer-waiting-glow.css'
import type { SidebarActions } from '@/components/sidebar/sidebar-actions'
import { ProjectActionsMenuItems } from '@/components/sidebar/ProjectActionsMenu'
import { idleWorktrees } from '@/lib/idle-worktrees'
import { projectEntries, shortHostNames, type ProjectEntry } from '@/components/sidebar/project-entries'
import { mergeOrder, projectLabel, sortProjects, folderLabel } from '@/components/sidebar/folder-visibility'
import { sortedHosts } from '@/components/settings/HostsPane'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { foldedTurnPhase } from '@zomfy/protocol'
import { cardsByActivity, chatSectionLabel, chatSections, chatTree, projectGroups, rowGlows, rowGlowWarm, searchTree, useCoarseNow, type ChatNode, type ChatSectionId, pinnedThreads } from '@/lib/chat-list'
import { phaseOf, useQuietAfterHours } from '@/lib/turn-phase'
import { defaultHostId } from '@/lib/default-host'
import { cn } from '@/lib/utils'
import { beginSidebarDrag, type DragItem } from '@/components/sidebar/sidebar-drag'
import { cacheWarm, useNowAtExpiry } from '@/lib/glow-expiry'
import { t } from '@/i18n/i18n'

// The sidebar as a stack of project cards, each with its chats inside, pinned first, then most
// recent; nothing is grouped or ordered by whose turn it is. Each row keeps its turn mark, and a
// chat that needs the person glows under its composer's rule, as does a folded card holding one
// (docs/specs/threads-under-projects.md). Archived chats sit on their shelf below.

const NO_PROJECT = 'none'

function SectionHeader({
  id,
  label,
  mark,
  count,
  collapsed,
  trailing
}: {
  id: string
  label: string
  /** A state group: its mark and a hairline instead of its name. */
  mark?: ChatSectionId
  count: number
  collapsed: boolean
  trailing?: ReactNode
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={!collapsed}
      aria-label={mark ? label : undefined}
      title={mark ? label : undefined}
      data-chat-section-header={id}
      // As T3 Code's: the name (or the group's mark) on the left, the count and the fold on the right.
      className="group/section flex h-8 min-w-0 cursor-pointer items-center gap-1.5 pt-2 pr-2 pl-2 select-none"
      onClick={() => toggleSectionCollapsed(id)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        e.preventDefault()
        toggleSectionCollapsed(id)
      }}
    >
      {mark ? (
        <>
          <TurnGroupMark id={mark} />
          <div
            className={cn(
              'h-px min-w-4 flex-1',
              mark === 'needs-answer' ? 'bg-agent-question/35' : mark === 'your-turn' ? 'bg-emerald-500/30' : 'bg-border'
            )}
          />
        </>
      ) : (
        <div className="min-w-0 truncate text-[12px] leading-none font-semibold text-muted-foreground">{label}</div>
      )}
      <div className={cn('flex shrink-0 items-center gap-1', !mark && 'ml-auto')}>
        {trailing && (
          <div className="flex items-center" onClick={(e) => e.stopPropagation()}>
            {trailing}
          </div>
        )}
        <span className="text-[11px] text-muted-foreground tabular-nums">{count}</span>
        <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', !collapsed && 'rotate-90')} />
      </div>
    </div>
  )
}

export function ChatList({ actions }: { actions: SidebarActions }) {
  const hosts = useStore((s) => s.hosts)
  const allSessions = useThreads((threads) => threads)
  const unread = useStore((s) => s.unread)
  const floating = useStore((s) => floatingFolderId(s))
  // Only how many tab terminals each workspace has: a string, so a terminal's new title redraws nothing here.
  const terminalFolders = useStore((s) => s.terminals.flatMap((t) => (t.inline ? [] : [t.folderId])).join(' '))
  const query = useSidebarStore((s) => s.filters.query)
  const pinned = pinnedThreads(allSessions)
  const collapsedSections = useSidebarStore((s) => s.collapsedSections)
  const collapsedProjects = useSidebarStore((s) => s.collapsedProjects)
  const expanded = useSidebarStore((s) => s.expandedChats)
  const summaries = useSidebarStore((s) => s.summaries)
  const projectOrder = useSidebarStore((s) => s.projectOrder)
  const catalog = useProjectCatalog()
  useSetting('defaultHost')
  const defaultHost = defaultHostId()
  // A seen thread goes Quiet with time, not only with a change: the list looks again twice a minute.
  const now = useCoarseNow()
  const quietAfter = useQuietAfterHours()
  const phase = (s: ThreadRecord) => phaseOf(s, now, quietAfter)
  // A row's glow stops when its agent's prompt cache goes cold (docs/specs/composer-waiting-glow.md).
  const glowNow = useNowAtExpiry(allSessions.map((s) => s.cacheWarmUntil))

  const ordered = sortedHosts(hosts)
  const names = shortHostNames(ordered)
  const folders: HostedFolder[] = ordered.flatMap((h) => h.harness?.folders.map((w) => ({ ...w, hostId: h.id })) ?? [])
  const folderById = new Map(folders.map((w) => [w.id, w]))
  const projects: HostedProject[] = ordered.flatMap((h) => sortProjects(h.harness?.projects ?? []).map((p) => ({ ...p, hostId: h.id })))
  const projectOf = (chat: ThreadRecord) => listedProject(projectOfThread(chat), projects)

  const terminalCount = new Map<string, number>()
  for (const folderId of terminalFolders ? terminalFolders.split(' ') : []) {
    terminalCount.set(folderId, (terminalCount.get(folderId) ?? 0) + 1)
  }

  // A row names its host with a mark only in a card whose project (or threads) span hosts
  // (docs/specs/threads-under-projects.md, "Hosts are the threads', not the cards'").
  const cardOf = (session: ThreadRecord, hostMark = false): ChatCardInfo => {
    const place = placeOfThread(session)
    const w = folderById.get(place.folderId)
    const project = projectOf(session)
    return {
      project: project ? projectLabel(project) : w?.scratch ? t('Quick thread') : w ? folderLabel(w) : '',
      quick: !project && Boolean(w?.scratch),
      // Inside its project's card a row need not repeat the project.
      foldered: !session.archived,
      folderId: place.folderId,
      branch: w?.branch,
      worktree: Boolean(w && project && !w.isPrimary),
      path: w?.path,
      terminals: terminalCount.get(place.folderId) ?? 0,
      host: place.hostId !== defaultHost ? (names[place.hostId] ?? place.hostId) : undefined,
      hostMark: hostMark
        ? { id: place.hostId, name: names[place.hostId] ?? place.hostId, platform: hosts[place.hostId]?.harness?.host.platform }
        : undefined,
      pinned: pinned.includes(session.id),
      unread: Boolean(unread[session.id]),
      summary: summaries[place.folderId]
    }
  }

  // The floating panel's chats are that panel's, and a chat whose workspace this window has not heard of has no row to draw.
  const known = allSessions.filter((s) => placeOfThread(s).folderId !== floating && folderById.has(placeOfThread(s).folderId))
  // A workflow run's step chats stay folded under the chat the run was started from. One with no
  // such chat to sit under is left out (the Workflows page has it), unless it waits for the person.
  const parents = new Set(known.map((s) => s.id))
  // Bots' chats live on the Bots page; one waiting for the person still shows here. Nothing about
  // either is set by the person (docs/specs/threads-under-projects.md, "What the list holds").
  const listed = known.filter(
    (s) =>
      (s.origin !== 'workflow' || (s.parentId !== undefined && parents.has(s.parentId)) || s.status === 'needs-you') &&
      (s.origin !== 'bot' || s.status === 'needs-you')
  )
  const needle = query.trim().toLowerCase()
  const matches = (s: ThreadRecord) => {
    if (!needle) return true
    const card = cardOf(s)
    return [s.title, card.project, card.branch ?? ''].some((text) => text.toLowerCase().includes(needle))
  }
  // A search lists the chats it found at the top; one it found under another shows beneath that one, quieter.
  const tree = chatTree(listed, phase)
  const nodeGlows = (n: ChatNode) => rowGlows(phase(n.chat), n.status, rowGlowWarm(n.chat, n.children, glowNow))
  const nodes: (ChatNode & { hits?: ThreadRecord[] })[] = needle ? searchTree(tree, matches) : tree

  const row = (node: ChatNode & { hits?: ThreadRecord[] }, hostMark = false) => {
    const { chat, children } = node
    const open = expanded.includes(chat.id)
    const under = open ? children : (node.hits ?? [])
    const w = folderById.get(placeOfThread(chat).folderId)
    const dragOf = (s: ThreadRecord) => (w ? { kind: 'workspace' as const, id: w.id, hostId: w.hostId, projectId: w.projectId, sessionId: s.id } : undefined)
    // What the chats under it are doing that lifts the row: a child's own Your turn or Quiet does not.
    const childPhase = foldedTurnPhase('quiet', children.map(phase))
    return (
      <Fragment key={chat.id}>
        <SessionRow
          session={chat}
          showActive
          drag={dragOf(chat)}
          card={cardOf(chat, hostMark)}
          phase={node.phase}
          glow={rowGlows(phase(chat), node.status, rowGlowWarm(chat, children, glowNow))}
          fold={children.length > 0 ? { count: children.length, expanded: open, phase: childPhase } : undefined}
        />
        {under.map((child) => (
          <SessionRow
            key={child.id}
            session={child}
            showActive
            drag={dragOf(child)}
            card={cardOf(child, hostMark)}
            phase={phase(child)}
            glow={rowGlows(phase(child), child.status, cacheWarm(child, glowNow))}
            child
            muted={Boolean(needle)}
          />
        ))}
      </Fragment>
    )
  }

  const section = (id: ChatSectionId, list: ChatNode[], trailing?: ReactNode) => {
    const collapsed = collapsedSections.includes(id) && !needle
    return (
      <section key={id} className="mb-1.5" data-chat-section={id}>
        <SectionHeader id={id} label={chatSectionLabel(id)} mark={id} count={list.length} collapsed={collapsed} trailing={trailing} />
        {!collapsed && <div className="space-y-px pr-1">{list.map((n) => row(n))}</div>}
      </section>
    )
  }

  const sections = chatSections(nodes, pinned)
  const empty = (
    <div className="flex flex-col items-center gap-2 px-4 pt-8 text-center text-xs text-muted-foreground" data-chat-list-empty>
      <MessageSquare className="size-5 opacity-60" />
      {needle ? t('No threads match the search.') : t('No threads yet. Start one with New thread.')}
    </div>
  )

  // A card per project, pinned chats first in each; archived ones on their shelf at the bottom.
  const entryKey = (e: ProjectEntry) => `${e.primary.hostId}:${e.primary.id}`
  const unordered = projectEntries(projects, catalog)
  const rank = new Map(mergeOrder(unordered.map(entryKey), projectOrder).map((key, i) => [key, i]))
  const entries = [...unordered].sort((a, b) => rank.get(entryKey(a))! - rank.get(entryKey(b))!)
  const archivedSection = sections.find((s) => s.id === 'archived')
  // A chat's project entry: copies of one project on other hosts share their primary's group.
  const entryOfProject = new Map(entries.flatMap((e) => [e.primary, ...e.copies].map((m) => [`${m.hostId}:${m.id}`, entryKey(e)] as const)))
  const grouped = projectGroups(
    nodes,
    pinned,
    (chat) => {
      const ref = projectOfThread(chat)
      return ref ? (entryOfProject.get(`${ref.hostId}:${ref.projectId}`) ?? null) : null
    },
    entries.map(entryKey)
  )
  const inProject = new Map(grouped.projects.map((g) => [g.key, g.nodes]))
  const loose = grouped.loose
  const looseCollapsed = collapsedProjects.includes(NO_PROJECT) && !needle
  // Which cards a pane shows (docs/specs/threads-under-projects.md): the focused pane's most.
  const panes = useOpenPaneProjects()
  const entryOfPaneProject = (key: string | null) => (key === null ? null : key === 'none' ? NO_PROJECT : (entryOfProject.get(key as `${string}:${string}`) ?? null))
  const openEntries = new Set([...panes.open].map(entryOfPaneProject).filter((k): k is string => k !== null))
  const focusedEntry = entryOfPaneProject(panes.focused)
  // Cards stack newest activity first, the no-project card among them (docs/specs/threads-under-projects.md).
  const cards = cardsByActivity<{ entry: ProjectEntry | null; nodes: ChatNode[] }>([
    ...entries.map((entry) => ({ entry, nodes: inProject.get(entryKey(entry)) ?? [] })),
    ...(loose.length > 0 ? [{ entry: null, nodes: loose }] : [])
  ])
  const looseHosts = new Set(loose.flatMap((n) => [n.chat, ...n.children]).map((s) => placeOfThread(s).hostId)).size > 1
  const looseCard = (
    <ProjectCard
      key={NO_PROJECT}
      id={NO_PROJECT}
      label={t('No project')}
      badge={<span aria-hidden className="block h-4 w-[18px] shrink-0 rounded-[4px] border border-dashed border-muted-foreground/60" />}
      nodes={loose}
      glows={loose.some(nodeGlows)}
      shown={focusedEntry === NO_PROJECT ? 'focused' : openEntries.has(NO_PROJECT) ? 'open' : null}
      collapsed={looseCollapsed}
    >
      {!looseCollapsed && <div className="space-y-px">{loose.map((n) => row(n, looseHosts))}</div>}
    </ProjectCard>
  )

  return (
    <div data-chat-list="project" className="flex min-h-0 flex-1 flex-col">
      {/* Only the cards scroll; the Archived shelf stays at the sidebar's foot (docs/specs/threads-under-projects.md). */}
      <div className="worktree-sidebar-scrollbar flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto px-1 pb-3" data-chat-list-scroll>
        {cards.map(({ entry }) => {
          if (!entry) return looseCard
          const { primary: project, copies } = entry
          const members = [project, ...copies]
          const list = inProject.get(entryKey({ primary: project, copies })) ?? []
          // A search leaves out the projects it found nothing in.
          if (needle && list.length === 0) return null
          const collapsed = collapsedProjects.includes(project.id) && !needle
          const label = projectLabel(project)
          const spansHosts = new Set(members.map((m) => m.hostId)).size > 1
          return (
            <ProjectCard
              key={entryKey({ primary: project, copies })}
              id={project.id}
              label={label}
              title={project.path}
              badge={<ProjectBadge name={label} project={{ hostId: project.hostId, projectId: project.id }} />}
              drag={{ kind: 'project', id: project.id, hostId: project.hostId, projectId: project.id, copies: copies.map((c) => ({ hostId: c.hostId, projectId: c.id })) }}
              nodes={list}
              shown={entryKey({ primary: project, copies }) === focusedEntry ? 'focused' : openEntries.has(entryKey({ primary: project, copies })) ? 'open' : null}
              glows={list.some(nodeGlows)}
              collapsed={collapsed}
              actions={
                <>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={t('New thread in {project}', { project: label })}
                        data-project-new-chat
                        onClick={() => {
                          // The New thread screen, the project picked: the host is chosen there (docs/specs/projects-across-hosts.md).
                          openStartTab({ project: { hostId: project.hostId, projectId: project.id } })
                        }}
                      >
                        <Plus className="size-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="right">{t('New thread in {project}', { project: label })}</TooltipContent>
                  </Tooltip>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="icon-xs" variant="ghost" aria-label={t('Project actions for {project}', { project: label })}>
                        <MoreHorizontal className="size-3.5" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-60">
                      <ProjectActionsMenuItems
                        project={project}
                        actions={actions}
                        copies={copies}
                        badgeFor={(hostId) => names[hostId] ?? hostId}
                        idleWorktrees={idleWorktrees(folders, members, allSessions)}
                      />
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              }
            >
              {!collapsed && (
                <div className="space-y-px">
                  {list.map((n) => row(n, spansHosts))}
                </div>
              )}
            </ProjectCard>
          )
        })}
        {nodes.length === 0 && projects.length === 0 && empty}
      </div>
      {archivedSection && (
        // A hairline across its top edge and a recessed surface set the shelf apart from the cards above.
        <div
          data-chat-list-bottom
          className="worktree-sidebar-scrollbar max-h-[40%] shrink-0 overflow-y-auto border-t border-worktree-sidebar-border bg-worktree-sidebar-accent/40 px-1 pb-2"
        >
          {section('archived', archivedSection.nodes)}
        </div>
      )}
    </div>
  )
}

/** The card's surface, which a glowing border (its own or a row's) is drawn around. */
const CARD_GLOW_SURFACE = { '--composer-glow-surface': 'var(--card)', '--chat-composer-border': 'var(--border)' } as React.CSSProperties

/**
 * A project's card (docs/specs/threads-under-projects.md): a contained region with the project's
 * badge and name on top and its chats inside. Folded, it glows when one of its chats does.
 */
function ProjectCard({
  id,
  label,
  title,
  badge,
  nodes,
  shown = null,
  glows,
  collapsed,
  extra,
  actions,
  drag,
  children
}: {
  /** What dragging the header carries: a project, onto a pane or a composer (docs/specs/project-drag-to-panes.md). */
  drag?: DragItem
  id: string
  label: string
  title?: string
  badge: ReactNode
  nodes: ChatNode[]
  /** A pane shows the project: the focused one, or another. */
  shown?: 'focused' | 'open' | null
  /** One of its threads glows (rowGlows): a folded card glows for it. */
  glows: boolean
  collapsed: boolean
  extra?: ReactNode
  actions?: ReactNode
  children: ReactNode
}) {
  const glowing = useWaitingGlow(collapsed && glows)
  return (
    <section
      className="group/project relative mb-1.5 rounded-lg border border-border bg-card px-1 pb-1 shadow-xs"
      data-chat-project={id}
      data-project-shown={shown ?? undefined}
      data-waiting-glow={glowing}
      style={CARD_GLOW_SURFACE}
    >
      {shown ? (
        <span
          aria-hidden
          className={cn('pointer-events-none absolute top-2 bottom-2 -left-px w-[3px] rounded-full', shown === 'focused' ? 'bg-highlight' : 'bg-highlight/35')}
        />
      ) : null}
      <div
        role="button"
        tabIndex={0}
        aria-expanded={!collapsed}
        className="flex h-8 min-w-0 cursor-pointer items-center gap-1.5 pl-1 select-none"
        title={title}
        data-project-header
        onPointerDown={drag ? (e) => beginSidebarDrag(e, drag, label, badge) : undefined}
        onClick={() => toggleProjectCollapsed(id)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          toggleProjectCollapsed(id)
        }}
      >
        <ChevronRight className={cn('size-3 shrink-0 text-muted-foreground transition-transform', !collapsed && 'rotate-90')} />
        <ProjectMark nodes={collapsed ? nodes : []}>{badge}</ProjectMark>
        <div className="min-w-0 truncate text-[13px] leading-none font-semibold">{label}</div>
        <span className="text-[11px] text-muted-foreground tabular-nums">{nodes.length}</span>
        {extra}
        {actions && (
          <div
            className="ml-auto flex items-center opacity-0 group-hover/project:opacity-100 has-[[data-state=open]]:opacity-100"
            onClick={(e) => e.stopPropagation()}
          >
            {actions}
          </div>
        )}
      </div>
      {children}
    </section>
  )
}
