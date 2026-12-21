import { useMemo } from 'react'
import { MessagesSquare } from 'lucide-react'
import { useThreads, type ThreadRecord } from '@/features/threads'
import { sameProject } from '@/features/projects'
import { useProjectCatalog } from '@/stores/project-catalog-store'
import { projectThreadsToOpen } from '@/lib/project-threads-to-open'
import { openThreadInPane } from '@/app/thread-navigation'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import type { PaneValue } from './PaneContext'
import { leaf, type Node } from './new-tab-terminal'
import { t } from '@/i18n/i18n'

// The "+" quick pick's Threads branch (NewTabMenu.tsx; docs/specs/new-tab-menu-and-pins.md, "Opening a
// thread of the project"): the pane's project's threads, latest first, each opening as a tab of the pane.

type Listed = Pick<ThreadRecord, 'id' | 'agent' | 'title'>

/** The list redraws when a thread's place, agent or title changes, not on every streamed chunk. */
const sameList = (a: Listed[], b: Listed[]) =>
  a.length === b.length && a.every((x, i) => x.id === b[i]!.id && x.agent === b[i]!.agent && x.title === b[i]!.title)

/** The Threads branch for `pane`, or nothing for a No project pane or a project with no thread to list. */
export function useThreadBranch(pane: Pick<PaneValue, 'layoutKey' | 'groupId' | 'project'>): Node[] {
  const { layoutKey, groupId, project } = pane
  const catalog = useProjectCatalog()
  const listed = useThreads(
    (threads): Listed[] =>
      project ? projectThreadsToOpen(threads, project, (a, b) => sameProject(a, b, catalog)).map(({ id, agent, title }) => ({ id, agent, title })) : [],
    sameList
  )
  return useMemo(() => {
    if (listed.length === 0) return []
    const children = listed.map(({ id, agent, title }) =>
      leaf({
        pin: null,
        id: `thread:${id}`,
        scope: 'agent',
        label: title,
        icon: <TuiAgentIcon agent={agent} size={14} />,
        run: () => openThreadInPane(layoutKey, groupId, id)
      })
    )
    return [{ id: 'threads', label: t('Threads'), icon: <MessagesSquare className="size-4" />, children }]
  }, [listed, layoutKey, groupId])
}
