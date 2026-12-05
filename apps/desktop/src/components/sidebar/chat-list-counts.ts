import { useMemo } from 'react'
import { floatingWorkspaceId } from '@/session-store'
import { placeOfThread, useThreadsWith, type ThreadRecord } from '@/features/threads'
import { useSidebarStore } from '@/stores/sidebar-store'
import { projectLabel, workspaceLabel } from '@/components/sidebar/workspace-visibility'

/** How many chats the list holds and how many the search keeps, for the search field's counter. */
export function useChatListCounts(): { total: number; matched: number } {
  const query = useSidebarStore((s) => s.filters.query)
  // Counted in the selector and handed out as a string, so a chat streaming does not redraw the sidebar.
  const counts = useThreadsWith((threads, s) => {
    const floating = floatingWorkspaceId(s)
    const listed = threads.filter(
      (x) => !x.sideOf && !x.parentId && x.origin !== 'workflow' && x.origin !== 'bot' && placeOfThread(x).folderId !== floating && !x.archived
    )
    const needle = query.trim().toLowerCase()
    if (!needle) return `${listed.length} ${listed.length}`
    const where = new Map<string, string>()
    for (const host of Object.values(s.hosts)) {
      for (const w of host.harness?.workspaces ?? []) {
        const project = host.harness?.projects.find((p) => p.id === w.projectId)
        where.set(w.id, `${project ? projectLabel(project) : ''} ${w.branch ?? ''} ${workspaceLabel(w)}`.toLowerCase())
      }
    }
    const hit = (x: ThreadRecord) => x.title.toLowerCase().includes(needle) || (where.get(placeOfThread(x).folderId) ?? '').includes(needle)
    // A chat counts as found when a chat under it is: the search shows it, with that one beneath.
    const childHit = new Set(threads.filter((x) => x.parentId && !x.archived && hit(x)).map((x) => x.parentId))
    const matched = listed.filter((x) => hit(x) || childHit.has(x.id))
    return `${listed.length} ${matched.length}`
  })
  return useMemo(() => {
    const [total, matched] = counts.split(' ').map(Number)
    return { total: total!, matched: matched! }
  }, [counts])
}
