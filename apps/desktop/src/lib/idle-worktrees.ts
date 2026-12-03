// The worktrees of a project no live thread works in (docs/specs/threads-under-projects.md): the
// project card's "…" menu lists them under Branches with no thread, to open or delete. The main
// checkout is never one.

type WorktreeRef = { id: string; hostId: string; projectId: string | null; isPrimary?: boolean }

export function idleWorktrees<W extends WorktreeRef>(
  workspaces: readonly W[],
  members: readonly { hostId: string; id: string }[],
  sessions: readonly { workspaceId: string; archived?: boolean }[]
): W[] {
  const busy = new Set(sessions.filter((s) => !s.archived).map((s) => s.workspaceId))
  return workspaces.filter((w) => !w.isPrimary && !busy.has(w.id) && members.some((m) => m.hostId === w.hostId && m.id === w.projectId))
}
