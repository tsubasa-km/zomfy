import type { HostAddress } from '@/daemon/hosts'
import { LOCAL_HOST } from '@/daemon/hosts'
import { absolutePath } from '@/components/right-sidebar/explorer-paths'
import { containingFolder, folderRelativePath, isAbsolutePath, toChatFolder } from './link-targets'

// What the right-click menu of a path in a chat offers (docs/specs/path-link-menu.md), decided
// without touching the DOM or the store so it can be tested.

export interface PathMenuTarget {
  /** What Copy Path copies: the full path, or the path as written when it cannot be made full. */
  full: string
  /** Whether `full` is a full path, which a local app or file manager can be given. */
  isFull: boolean
  /** Relative to the chat's folder; null outside the chat's workspace. */
  relative: string | null
  /** The host the path is on; null when it cannot be told. */
  hostId: HostAddress | null
  isDir: boolean
}

type Folder = { id: string; path: string; hostId: HostAddress }

/**
 * Where a path a chat shows lies. `path` is absolute, or relative to the chat's workspace root (a
 * path the agent wrote from its own folder is made so first, as a click does); `chatFolder` is the
 * folder below the root the chat runs in.
 */
export function pathMenuTarget(input: {
  path: string
  isDir: boolean
  /** The chat's workspace. */
  folderId: string | null
  chatFolder: string | null
  folders: readonly Folder[]
  localIsWindows: boolean
}): PathMenuTarget {
  const { path, isDir, folders } = input
  const own = input.folderId ? folders.find((f) => f.id === input.folderId) ?? null : null
  const inOwn = own ? folderRelativePath(path, own.path) : null
  if (own && inOwn !== null) {
    return { full: absolutePath(own.path, inOwn), isFull: true, relative: toChatFolder(inOwn, input.chatFolder), hostId: own.hostId, isDir }
  }
  if (!isAbsolutePath(path)) return { full: path, isFull: false, relative: null, hostId: null, isDir }
  const hostId = own?.hostId ?? LOCAL_HOST
  const other = containingFolder(path, folders.filter((f) => f.hostId === hostId))
  if (other) return { full: path, isFull: true, relative: null, hostId, isDir }
  // Outside every workspace: a Windows path is this computer's; a POSIX one the chat's host's, which
  // cannot be this computer where it runs Windows.
  const posixHost = hostId === LOCAL_HOST && input.localIsWindows ? null : hostId
  return { full: path, isFull: true, relative: null, hostId: path.startsWith('/') ? posixHost : LOCAL_HOST, isDir }
}

/** The file tree's items a path offers, each with what it acts on; null where it does not show. */
export interface PathMenuItems {
  copyPath: string
  copyRelativePath: string | null
  /** The host whose default app opens the file. */
  openDefault: HostAddress | null
  /** The host whose file manager shows it. */
  reveal: HostAddress | null
}

/** Only what works on the path's host: no local app or file manager reaches an SSH host's files. */
export function pathMenuItems(target: PathMenuTarget): PathMenuItems {
  const local = target.isFull && target.hostId !== null && !target.hostId.startsWith('ssh:') ? target.hostId : null
  return { copyPath: target.full, copyRelativePath: target.relative, openDefault: target.isDir ? null : local, reveal: local }
}
