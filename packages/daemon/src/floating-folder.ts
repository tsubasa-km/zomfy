// The host's floating folder (docs/specs/floating-panel-without-project.md): the floating panel's place on
// this host, in no project. It is named after the host, so it stays unique across hosts, and runs in the
// folder set for it, else the home folder, else the daemon's own fallback when home is not usable.

import { mkdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Folder } from '@zomfy/protocol'
import { HARNESS_HOME } from './harness-home.ts'

const FLOATING_FALLBACK = join(HARNESS_HOME, 'floating-workspace')

/** A host's floating folder id. */
export function floatingFolderIdOf(hostId: string): string {
  return `floating-${hostId}`
}

/** Where the floating folder's threads and shells run: the folder set for it (`cwd`), else home. */
export function floatingPath(cwd: string): string {
  return cwd || homedir()
}

/** The floating folder `id` as a folder record, its fallback made when the set folder or home is not usable. */
export async function floatingFolder(id: string, cwd: string): Promise<Folder> {
  const configured = floatingPath(cwd)
  const usable = await stat(configured).then((s) => s.isDirectory(), () => false)
  if (!usable) await mkdir(FLOATING_FALLBACK, { recursive: true })
  return {
    id,
    projectId: null,
    name: 'Floating workspace',
    path: usable ? configured : FLOATING_FALLBACK,
    branch: null,
    isPrimary: false,
    createdAt: 0
  }
}
