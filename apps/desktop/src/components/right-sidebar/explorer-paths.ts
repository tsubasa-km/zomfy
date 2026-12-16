import { openFolderIn } from '@/components/sidebar/FolderMenu'
import type { HostAddress } from '@/daemon/hosts'
import { t } from '@/i18n/i18n'

// Workspace-relative explorer paths are '/'-separated; absolute ones use the host's own separator.

export function parentDir(path: string): string {
  const slash = path.lastIndexOf('/')
  return slash < 0 ? '' : path.slice(0, slash)
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

export function joinPath(dir: string, name: string): string {
  return dir ? `${dir}/${name}` : name
}

/** True when `path` is `dir` or inside it. */
export function isWithin(path: string, dir: string): boolean {
  return dir === '' || path === dir || path.startsWith(`${dir}/`)
}

export function ancestorsOf(path: string): string[] {
  const dirs: string[] = []
  for (let dir = parentDir(path); dir; dir = parentDir(dir)) dirs.unshift(dir)
  return dirs
}

export function absolutePath(folderPath: string, relative: string): string {
  if (!relative) return folderPath
  const sep = folderPath.includes('\\') ? '\\' : '/'
  return `${folderPath.replace(/[\\/]+$/, '')}${sep}${relative.replaceAll('/', sep)}`
}

export function copyText(text: string): void {
  // The clipboard can reject while the window is unfocused; nothing to recover.
  void navigator.clipboard.writeText(text).catch(() => undefined)
}

const platform = navigator.userAgent

/** Orca's getRevealInFileManagerLabel. */
export const REVEAL_LABEL = platform.includes('Mac')
  ? t('Reveal in Finder')
  : platform.includes('Windows')
    ? t('Reveal in File Explorer')
    : t('Open Containing Folder')

/** Opens a folder in the host's file manager, or the folder holding a file with the file selected. */
export function revealInFileManager(hostId: HostAddress, folderPath: string, relative: string, isDir: boolean): void {
  revealPathInFileManager(hostId, absolutePath(folderPath, relative), isDir)
}

/** The same for a full path on the host, which may lie outside every workspace. */
export function revealPathInFileManager(hostId: HostAddress, path: string, isDir: boolean): void {
  openFolderIn(isDir ? 'explorer' : 'reveal', hostId, path)
}
