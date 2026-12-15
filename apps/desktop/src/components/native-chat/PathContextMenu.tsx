import { useState } from 'react'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { CopyPathItem, CopyRelativePathItem, OpenWithDefaultAppItem, RevealItem } from '@/components/FilePathMenuItems'
import { openFolderIn } from '@/components/sidebar/FolderMenu'
import { copyText, revealPathInFileManager } from '@/components/right-sidebar/explorer-paths'
import { allFolders, getState } from '@/session-store'
import { placeForNew } from '@/lib/front-tab'
import { fromChatFolder, linkScope } from '@/lib/link-targets'
import { pathMenuItems, pathMenuTarget, type PathMenuItems } from '@/lib/path-menu'

// The right-click menu of a path a chat shows as clickable (docs/specs/path-link-menu.md): the file
// tree's path items, only those that work on the path's host. The left click stays the child's own.

const IS_WINDOWS = navigator.userAgent.includes('Windows')

export function PathContextMenu({
  path,
  isDir = false,
  from = 'chat',
  children
}: {
  path: string
  isDir?: boolean
  /** What a relative `path` is relative to: the chat's own folder (what its agent writes), or the workspace root. */
  from?: 'chat' | 'root'
  /** The clickable path itself; it becomes the menu's trigger. */
  children: React.ReactElement
}) {
  const [target, setTarget] = useState<{ items: PathMenuItems; isDir: boolean } | null>(null)
  // The chat's workspace is read from the page when the menu opens, as a click reads it.
  const resolve = (event: React.MouseEvent<HTMLElement>) => {
    const { folderId, folder } = linkScope(event.currentTarget)
    const resolved = pathMenuTarget({
      path: from === 'chat' ? fromChatFolder(path, folder) : path,
      isDir,
      folderId: folderId ?? placeForNew(),
      chatFolder: folder,
      folders: allFolders(getState()),
      localIsWindows: IS_WINDOWS
    })
    setTarget({ items: pathMenuItems(resolved), isDir })
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild onContextMenu={resolve}>
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="w-64" data-path-context-menu="">
        {target ? <PathItems {...target} /> : null}
      </ContextMenuContent>
    </ContextMenu>
  )
}

function PathItems({ items, isDir }: { items: PathMenuItems; isDir: boolean }) {
  const { copyPath, copyRelativePath, openDefault, reveal } = items
  return (
    <>
      <CopyPathItem onSelect={() => copyText(copyPath)} />
      {copyRelativePath !== null ? <CopyRelativePathItem onSelect={() => copyText(copyRelativePath)} /> : null}
      {openDefault ? <OpenWithDefaultAppItem onSelect={() => openFolderIn('default', openDefault, copyPath)} /> : null}
      {reveal ? <RevealItem onSelect={() => revealPathInFileManager(reveal, copyPath, isDir)} /> : null}
    </>
  )
}
