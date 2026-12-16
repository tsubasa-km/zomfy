import { useEffect, useMemo, useState } from 'react'
import { HARNESS_METHODS } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { allProjects, allFolders, useStore } from '@/session-store'
import type { HostAddress } from '@/daemon/hosts'
import { placeOfThread, useThreads } from '@/features/threads'
import type { ZomfySources } from './composer-menu-items'
import { useMentionWorkflows } from './use-mention-workflows'

// What the `#` menu offers (docs/specs/mention-sigils.md): threads (this project's first, newest
// first), runs and workflows, this project's worktrees and branches, and projects. Read while the
// menu is open.

const MAX_THREADS = 40
const branchesByFolder = new Map<string, string[]>()

export function useZomfyMentions({
  active,
  sessionId,
  hostId,
  folderId: folderId,
  workflowHome
}: {
  active: boolean
  /** The chat itself, left out of its threads. */
  sessionId: string | null
  hostId: HostAddress
  /** The chat's workspace; null where there is none yet. */
  folderId: string | null
  workflowHome: { hostId: HostAddress; projectId: string | null } | null
}): ZomfySources {
  const { workflows, runs } = useMentionWorkflows(workflowHome, active)
  const sessions = useThreads((threads) => threads)
  const hosts = useStore((s) => s.hosts)
  const [branches, setBranches] = useState<string[]>(() => (folderId ? (branchesByFolder.get(folderId) ?? []) : []))

  useEffect(() => {
    if (!active || !folderId) return
    let live = true
    void harnessRequest(HARNESS_METHODS.gitLocalBranches, { folderId }, hostId)
      .then(({ branches: found }) => {
        branchesByFolder.set(folderId, found)
        if (live) setBranches(found)
      })
      // A folder that is no repository: worktrees' branches still show.
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [active, folderId, hostId])

  return useMemo(() => {
    const folders = allFolders({ hosts })
    const chatFolder = folders.find((w) => w.id === folderId && w.hostId === hostId)
    const projectId = chatFolder?.projectId ?? null
    const placeOf = new Map(folders.map((w) => [w.id, w.displayName || w.name]))
    const inProject = new Set(folders.filter((w) => projectId && w.projectId === projectId).map((w) => w.id))
    const threads = sessions
      .filter((s) => s.id !== sessionId && !s.sideOf && !s.archived)
      .toSorted((a, b) => Number(inProject.has(placeOfThread(b).folderId)) - Number(inProject.has(placeOfThread(a).folderId)) || (b.lastActivityAt ?? b.createdAt) - (a.lastActivityAt ?? a.createdAt))
      .slice(0, MAX_THREADS)
      .map((s) => ({ id: s.id, title: s.title, place: placeOf.get(placeOfThread(s).folderId) ?? '' }))
    const trees = folders.filter((w) => projectId && w.projectId === projectId && w.hostId === hostId)
    const worktrees = trees.map((w) => ({ id: w.id, name: w.displayName || w.name, branch: w.branch }))
    const checkedOut = new Map(trees.filter((w) => w.branch).map((w) => [w.branch!, w.displayName || w.name]))
    const branchNames = [...new Set([...checkedOut.keys(), ...branches])]
    return {
      threads,
      projects: [...new Set(allProjects(hosts).map((p) => p.displayName ?? p.name))].map((name) => ({ name })),
      workflows,
      runs,
      worktrees,
      branches: branchNames.map((name) => ({ name, worktree: checkedOut.get(name) ?? null }))
    }
  }, [sessions, hosts, sessionId, hostId, folderId, workflows, runs, branches])
}
