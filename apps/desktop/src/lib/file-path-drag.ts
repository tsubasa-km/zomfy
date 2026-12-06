import { createPointerDragChannel } from '@/lib/pointer-drag'
import { CHAT_COMPOSER_DROP_SELECTOR, chatComposerDropTarget } from '@/lib/chat-composer-drop'

/** Workspace-relative paths dragged from the file explorer: moved by explorer folders, typed by terminals. */
export interface DraggedPaths {
  folderId: string
  paths: string[]
  /** Those of `paths` that are files, which a pane can open as tabs. */
  files?: string[]
}

export const filePathDrag = createPointerDragChannel<DraggedPaths>([
  {
    selector: CHAT_COMPOSER_DROP_SELECTOR,
    target: chatComposerDropTarget<DraggedPaths>('harness:file-drop', ({ folderId: folderId, paths }) =>
      paths.map((path) => ({ workspaceId: folderId, path }))
    )
  }
])
