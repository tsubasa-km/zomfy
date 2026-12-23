import { constants } from 'node:fs'
import { access, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, parse, resolve } from 'node:path'
import { PROJECTS_ROOT } from './harness-home.ts'
import { loadHostSettings } from './host-settings.ts'

// The host's Projects folder (docs/specs/projects-by-name.md): the parent of everything Zomfy creates
// or clones there, checked as it is set and made when the first project goes into it.

/** Typed host paths (SSH) often start with `~`; only the daemon knows its home. */
export function expandHome(path: string): string {
  const trimmed = path.trim()
  if (trimmed === '~') return homedir()
  if (/^~[\\/]/.test(trimmed)) return join(homedir(), trimmed.slice(2))
  return trimmed
}

/** The person's Projects folder, else `~/zomfy/projects`. */
export async function projectsFolder(): Promise<string> {
  return (await loadHostSettings()).projectsFolder ?? PROJECTS_ROOT
}

/** On Windows `/dev` counts as absolute but hangs on the daemon's current drive: a drive or share is needed. */
function isWholePath(path: string): boolean {
  return process.platform === 'win32' ? /^(?:[A-Za-z]:[\\/]|[\\/]{2}[^\\/])/.test(path) : isAbsolute(path)
}

/**
 * The Projects folder as it is kept: `~` expanded, or undefined for the default when nothing is typed.
 * A folder that does not exist yet passes when it can be made; one that cannot be used throws why.
 */
export async function checkProjectsFolder(typed: string | null | undefined): Promise<string | undefined> {
  if (!typed?.trim()) return undefined
  const expanded = expandHome(typed)
  if (!isWholePath(expanded)) {
    throw new Error(process.platform === 'win32' ? 'Enter a full path, such as C:\\dev or ~\\projects' : 'Enter a full path, such as /home/me/dev or ~/projects')
  }
  const folder = resolve(expanded)
  if (process.platform === 'win32' && /[<>:"|?*]/.test(folder.slice(parse(folder).root.length))) {
    throw new Error('A folder name cannot hold < > : " | ? *')
  }
  // The nearest folder that exists is what the missing ones would be made in.
  for (let at = folder; ; at = dirname(at)) {
    const found = await stat(at).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null
      throw new Error(`Cannot open ${at}: ${error.message}`)
    })
    if (found && !found.isDirectory()) throw new Error(`${at} is a file, not a folder`)
    if (found) {
      await access(at, constants.W_OK).catch(() => {
        throw new Error(`Zomfy may not write in ${at}`)
      })
      return folder
    }
    if (dirname(at) === at) throw new Error(`${at} is not there on this host`)
  }
}
