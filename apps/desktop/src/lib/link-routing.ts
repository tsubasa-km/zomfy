import { isTauri } from '@tauri-apps/api/core'
import { openUrl } from '@tauri-apps/plugin-opener'
import { toast } from 'sonner'
import { allFolders, findFolder, getState, openEditorTab, whenState } from '@/session-store'
import { type HostAddress, isSshHost, LOCAL_HOST } from '@/daemon/hosts'
import { folderHost } from '@/lib/host-lists'
import { t } from '@/i18n/i18n'
import { openFolderIn } from '@/components/sidebar/FolderMenu'
import { openBrowserTab, folderPath } from '@/components/tab-layout/tab-model'
import { IS_MAC } from '@/keybindings/keybinding-chords'
import {
  LINK_FOLDER_ID_ATTR,
  classifyLinkHref,
  containingFolder,
  fromChatFolder,
  isAbsolutePath,
  linkScope,
  folderRelativePath,
  opensInAppBrowser,
  type LinkTarget
} from './link-targets'
import { placeForNew } from '@/lib/front-tab'
import { closePagesBesideSidebar } from '@/lib/app-pages'

// One route for every link the app shows, as Orca's http-link-routing: http(s) goes to the system
// browser, Mod+click to an in-app browser tab, paths to the editor. The webview itself never
// navigates or opens windows; Tauri gives it no opener, so an unrouted click would do nothing.

/** Marks a subtree whose path links its component resolves itself (the markdown preview). */
export const SELF_ROUTED_PATHS_ATTR = 'data-link-paths-self'
/** Set on a container (a chat) whose links belong to that workspace rather than the active one. */
export { LINK_FOLDER_ID_ATTR }

const nativeWindowOpen = window.open.bind(window)

/** Whether the click on a web link asks for an in-app browser tab (Mod+click) over the system browser. */
export function opensInAppTab(event: Pick<MouseEvent, 'metaKey' | 'ctrlKey' | 'shiftKey'>): boolean {
  return opensInAppBrowser({ modifier: IS_MAC ? event.metaKey : event.ctrlKey, shift: event.shiftKey })
}

/** The system browser in the app; a new browser tab in the preview, which has no opener. */
export function openExternalUrl(url: string): void {
  if (!isTauri()) {
    nativeWindowOpen(url, '_blank', 'noopener')
    return
  }
  void openUrl(url).catch(() => undefined)
}

export function openLinkTarget(target: LinkTarget, options: { inApp: boolean; folderId: string | null; folder?: string | null }): void {
  switch (target.kind) {
    case 'web':
      if (options.inApp && options.folderId) openBrowserTab(options.folderId, target.url)
      else openExternalUrl(target.url)
      return
    case 'system':
      openExternalUrl(target.url)
      return
    case 'file':
      void openFileLink({ ...target, path: fromChatFolder(target.path, options.folder ?? null) }, options.folderId)
      return
    case 'anchor':
    case 'blocked':
      return
  }
}

/** How long a link waits for its chat's host to list its workspaces (still connecting). */
const HOST_LISTING_WAIT_MS = 20_000

/**
 * A path in the editor: relative to the chat's workspace, or a full path inside it or inside
 * another workspace of the same host (the project's main checkout, a sibling worktree).
 */
async function openFileLink(target: Extract<LinkTarget, { kind: 'file' }>, folderId: string | null): Promise<void> {
  // A workspace on a host still connecting has no root yet; its paths are not "outside" it.
  if (folderId && folderHost(getState().hosts, folderId) === 'pending') {
    await whenState((s) => folderHost(s.hosts, folderId) !== 'pending', HOST_LISTING_WAIT_MS)
  }
  const line = target.line ? { line: target.line } : {}
  const path = folderId ? folderRelativePath(target.path, folderPath(folderId)) : null
  if (folderId && path !== null) {
    closePagesBesideSidebar()
    openEditorTab({ folderId, kind: 'file', path, staged: false, ...line })
    return
  }
  const hostId = (folderId ? findFolder(folderId)?.hostId : null) ?? LOCAL_HOST
  const other = containingFolder(target.path, allFolders(getState()).filter((w) => w.hostId === hostId))
  if (other) {
    closePagesBesideSidebar()
    openEditorTab({ folderId: other.folderId, kind: 'file', path: other.path, staged: false, ...line })
    return
  }
  // The editor reads only the workspaces' files; one elsewhere goes to the OS.
  openOutsideFolder(target.path, folderId)
}

/**
 * A full path outside the workspace, shown selected in the file manager. It is never handed to the
 * app the OS opens it with, so a click on a path an agent wrote never starts a program. Where it
 * cannot be shown (another computer's file, a preview without a file manager) the click says so
 * rather than doing nothing.
 */
function openOutsideFolder(path: string, folderId: string | null): void {
  const cannot = (): void => {
    toast.info(t('{path} is outside the folder, so it cannot be opened here.', { path }))
  }
  if (!isTauri() || !isAbsolutePath(path)) return cannot()
  const folder = folderId ? findFolder(folderId) : null
  let hostId: HostAddress = LOCAL_HOST
  if (path.startsWith('/')) {
    // A POSIX path is the workspace's host's own: WSL's, or this computer's where it is not Windows.
    hostId = folder?.hostId ?? LOCAL_HOST
    if (isSshHost(hostId) || (hostId === LOCAL_HOST && IS_WINDOWS)) return cannot()
  }
  openFolderIn('reveal', hostId, path)
}

const IS_WINDOWS = navigator.userAgent.includes('Windows')

export function openHref(href: string, options: { inApp: boolean; folderId?: string | null; folder?: string | null }): void {
  openLinkTarget(classifyLinkHref(href), { inApp: options.inApp, folderId: options.folderId ?? placeForNew(), folder: options.folder ?? null })
}

function onLinkClick(event: MouseEvent): void {
  if (event.button !== 0 && event.button !== 1) return
  const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
  if (!(anchor instanceof HTMLAnchorElement)) return
  const href = anchor.getAttribute('href') ?? ''
  const target = classifyLinkHref(href)
  if (target.kind === 'anchor') return
  if (target.kind === 'file' && anchor.closest(`[${SELF_ROUTED_PATHS_ATTR}]`)) return
  event.preventDefault()
  const scoped = linkScope(anchor)
  openLinkTarget(target, {
    inApp: opensInAppTab(event),
    folderId: scoped.folderId || placeForNew(),
    folder: scoped.folder
  })
}

let installed = false

/**
 * Capture phase, so a component that stops propagation cannot leave the default action to
 * navigate the app's own webview away. Also routes window.open, which panels call for links.
 */
export function installLinkRouting(): void {
  if (installed) return
  installed = true
  window.addEventListener('click', onLinkClick, true)
  window.addEventListener('auxclick', onLinkClick, true)
  window.open = (url?: string | URL, target?: string, features?: string) => {
    const href = url === undefined ? '' : String(url)
    const classified = classifyLinkHref(href)
    if (isTauri() && (classified.kind === 'web' || classified.kind === 'system')) {
      openExternalUrl(classified.url)
      return null
    }
    return nativeWindowOpen(url, target, features)
  }
}
