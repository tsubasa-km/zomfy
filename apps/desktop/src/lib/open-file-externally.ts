import { isSshHost } from '@/daemon-connection'
import { findFolder } from '@/session-store'
import { openFolderIn } from '@/components/sidebar/WorkspaceMenu'
import { absolutePath } from '@/components/right-sidebar/explorer-paths'

// A workspace file handed to the OS: shown selected in its file manager, or opened in the app the
// OS opens it with. Neither reaches an SSH host's files, which no local app can see.

/** Whether a workspace's files can be opened outside the app. */
export function canOpenFileExternally(folderId: string): boolean {
  const folder = findFolder(folderId)
  return folder !== null && !isSshHost(folder.hostId)
}

function open(target: 'reveal' | 'default', folderId: string, path: string): void {
  const folder = findFolder(folderId)
  if (!folder || isSshHost(folder.hostId)) return
  openFolderIn(target, folder.hostId, absolutePath(folder.path, path))
}

/** The file manager on the file's folder, with the file selected. */
export const revealFile = (folderId: string, path: string): void => open('reveal', folderId, path)

/** The app the OS opens the file with (it asks when there is none). */
export const openFileWithDefaultApp = (folderId: string, path: string): void => open('default', folderId, path)
