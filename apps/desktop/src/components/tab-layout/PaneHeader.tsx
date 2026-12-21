import { useMemo, useRef, useState } from 'react'
import { AppWindow, ChevronDown, Columns2 } from 'lucide-react'
import { allProjects, useStore } from '@/session-store'
import { sameProject, type ProjectRef } from '@/features/projects'
import { useProjectCatalog } from '@/stores/project-catalog-store'
import { openProjectIn, splitProjectRight } from './tab-group-commands'
import { holdsProjectPanes } from '@/lib/layout-key'
import { FLOATING_TABS } from '@/lib/window-role'
import { DragChip } from '@/components/PointerDragLayer'
import { paneHeaderDrag } from './window-drop'
import { canPaneOpenInNewWindow, openPaneInNewWindow } from '@/lib/pane-window'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ProjectBadge } from '@/components/sidebar/project-mark'
import { projectLabel } from '@/components/sidebar/folder-visibility'
import { QuickCommandsButton } from '@/components/terminal/QuickCommandsButton'
import { cn } from '@/lib/utils'
import { PinnedTabButtons } from './PinnedTabButtons'
import type { PaneValue } from './PaneContext'
import { t } from '@/i18n/i18n'

// The row above a pane's tabs (docs/specs/project-panes.md, "The header row"): the project's mark and
// name, which open a menu of projects, then the project's pins and commands, and at the right end the
// pane's own buttons and its sidebar's. Seen at a glance: the mark and name are the one strong element;
// the tools sit in the same places in every pane.

/** A project the window knows, once per catalog project, with the name the sidebar gives it. */
function useProjectChoices(): { ref: ProjectRef; name: string }[] {
  const projects = useStore((s) => allProjects(s.hosts))
  const catalog = useProjectCatalog()
  return useMemo(() => {
    const out: { ref: ProjectRef; name: string }[] = []
    for (const p of projects) {
      const ref = { hostId: p.hostId, projectId: p.id }
      if (!out.some((o) => sameProject(o.ref, ref, catalog))) out.push({ ref, name: projectLabel(p) })
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }, [projects, catalog])
}

/** No project's mark: an empty, dashed square where a project's colour would be. */
function NoProjectMark() {
  return <span aria-hidden className="h-4 w-[18px] shrink-0 rounded-[4px] border border-dashed border-muted-foreground/60" />
}

function PaneProjectMenu({ pane }: { pane: PaneValue }) {
  const choices = useProjectChoices()
  const catalog = useProjectCatalog()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  // The menu closed by a split: the focus goes to the new pane, not back to this button.
  const split = useRef(false)
  const project = pane.project
  const current = project ? choices.find((c) => sameProject(c.ref, project, catalog)) : undefined
  const name = current?.name ?? (pane.project === null ? t('No project') : '')
  const shown = choices.filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase()))
  const pick = (ref: ProjectRef | null) => {
    setOpen(false)
    setQuery('')
    openProjectIn(pane.layoutKey, pane.groupId, ref)
  }
  const row = 'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none'
  const mark = current ? <ProjectBadge name={current.name} project={current.ref} /> : pane.project === null ? <NoProjectMark /> : <span className="h-4 w-[18px] shrink-0" />
  // A pop-out window's pane (the old way) stays on its folder's project: its mark and name show it, with no menu.
  if (!holdsProjectPanes(pane.layoutKey)) {
    return (
      <div data-pane-project={pane.project ? `${pane.project.hostId}:${pane.project.projectId}` : 'none'} className="flex min-w-[4.5rem] shrink-[0.2] items-center gap-2 px-1.5 py-1">
        {mark}
        <span className="min-w-0 truncate text-[13px] font-semibold text-foreground">{name}</span>
      </div>
    )
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          data-pane-project={pane.project ? `${pane.project.hostId}:${pane.project.projectId}` : 'none'}
          className="flex min-w-[4.5rem] shrink-[0.2] items-center gap-2 rounded-md px-1.5 py-1 hover:bg-accent/50"
        >
          {mark}
          <span className="min-w-0 truncate text-[13px] font-semibold text-foreground">{name}</span>
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={4}
        className="w-64 gap-0 p-1"
        onCloseAutoFocus={(event) => {
          if (split.current) event.preventDefault()
          split.current = false
        }}
      >
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('Search projects...')}
          className="mb-1 w-full rounded-md bg-transparent px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground"
        />
        <div className="max-h-72 overflow-y-auto">
          <button type="button" className={cn(row, pane.project === null && 'font-medium')} onClick={() => pick(null)}>
            <NoProjectMark />
            <span className="truncate">{t('No project')}</span>
          </button>
          {shown.map((c) => (
            <button
              key={`${c.ref.hostId}:${c.ref.projectId}`}
              type="button"
              className={cn(row, current?.ref === c.ref && 'font-medium')}
              onClick={() => pick(c.ref)}
            >
              <ProjectBadge name={c.name} project={c.ref} />
              <span className="truncate">{c.name}</span>
            </button>
          ))}
        </div>
        {holdsProjectPanes(pane.layoutKey) && (
          <button
            type="button"
            data-pane-action="split-right"
            className={cn(row, 'mt-1 border-t border-border pt-2')}
            onClick={() => {
              setOpen(false)
              split.current = true
              splitProjectRight(pane.layoutKey, pane.groupId)
            }}
          >
            <Columns2 className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{t('Split right')}</span>
          </button>
        )}
        {canPaneOpenInNewWindow(pane.layoutKey) && (
          <button
            type="button"
            data-pane-action="open-window"
            className={row}
            onClick={() => {
              setOpen(false)
              openPaneInNewWindow(pane.groupId)
            }}
          >
            <AppWindow className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{t('Open in new window')}</span>
          </button>
        )}
      </PopoverContent>
    </Popover>
  )
}

export function PaneHeader({
  pane,
  isFocused,
  hasSplit,
  actions,
  end
}: {
  pane: PaneValue
  isFocused: boolean
  hasSplit: boolean
  /** The pane's own menu (shown when the window is split). */
  actions?: React.ReactNode
  /** What sits at the right end: the window's buttons (floating panel), the sidebar's toggle. */
  end?: React.ReactNode
}) {
  return (
    <div
      data-pane-header={pane.groupId}
      // Dragged out of the window by its empty space, the pane leaves for another window or one of its own
      // (docs/specs/open-in-new-window.md); its buttons keep their clicks.
      onPointerDown={(event) => {
        if (!canPaneOpenInNewWindow(pane.layoutKey) || (event.target as HTMLElement).closest('button, a, input')) return
        paneHeaderDrag.begin(event, {
          payload: () => ({ groupId: pane.groupId }),
          preview: <DragChip icon={<AppWindow className="size-3.5" />} label={t('Open in new window')} />,
          onDropOutside: (item, screen) => openPaneInNewWindow(item.groupId, screen)
        })
      }}
      data-focused={isFocused ? 'true' : 'false'}
      className={cn(
        '@container/pane-header flex h-9 shrink-0 items-center gap-1 border-b border-border pr-1 pl-1.5',
        hasSplit && isFocused ? 'bg-accent/40' : 'bg-card'
      )}
    >
      {/* The floating panel has no project, so no project slot (docs/specs/floating-panel-without-project.md). */}
      {pane.layoutKey !== FLOATING_TABS && <PaneProjectMenu pane={pane} />}
      {/* In a narrow pane the tools give way first (the commands' word, then the pins clip); the mark, the
          name (truncated) and the end stay. */}
      <div className="flex min-w-0 shrink items-stretch overflow-hidden @max-[26rem]/pane-header:[&_[data-quick-commands-label]]:hidden">
        <PinnedTabButtons pane={pane} />
        {pane.toolsFolder && <QuickCommandsButton folderId={pane.toolsFolder} />}
      </div>
      <div className="min-w-0 flex-1" />
      {actions}
      {end}
    </div>
  )
}
