import type { SessionInfo } from '@zomfy/protocol'
import type { HostId } from '@/daemon/hosts'
import type { ThreadRecord } from './types'

/**
 * Where a thread runs (docs/refactor/plan/thread-place.md, D6): its host and its folder there. Read
 * through the threads feature only (rule TP1), so the folder's rename to Folder (G2) changes this module
 * and not its readers. A thread's project is projectOfThread.
 */
export interface ThreadPlace {
  hostId: HostId
  /** The folder's id on its host (a main checkout, worktree, scratch folder or the floating folder). */
  folderId: string
  /** Where the agent runs: the folder's root, or a subfolder of it for a thread imported from one. */
  path: string
}

const places = new WeakMap<ThreadRecord, ThreadPlace>()

/** The thread's place; the same object for the same record, so selectors can compare by reference. */
export function placeOfThread(thread: ThreadRecord): ThreadPlace {
  let place = places.get(thread)
  if (!place || place.hostId !== thread.hostId || place.folderId !== thread.workspaceId || place.path !== thread.cwd) {
    place = { hostId: thread.hostId, folderId: thread.workspaceId, path: thread.cwd }
    places.set(thread, place)
  }
  return place
}

/**
 * Whether the thread runs in folder `folderId`. By id alone, as the window has always matched them:
 * folder ids are random, except the floating folder's, which is the same on every host.
 */
export function isThreadInFolder(thread: ThreadRecord, folderId: string): boolean {
  return thread.workspaceId === folderId
}

/**
 * A host's thread as this window keeps it: the info as the host sent it, with the host it came from
 * (the wire does not carry it: docs/refactor/plan/thread-place.md, D1). Null for a session an outside
 * ACP client opened by folder alone, which the window does not list.
 */
export function threadOfInfo(hostId: HostId, info: SessionInfo): ThreadRecord | null {
  return info.workspaceId === null ? null : { ...info, hostId, workspaceId: info.workspaceId }
}
