// A project's mark on the phone (docs/specs/project-icons.md): its own icon, fetched once per host,
// project and icon choice with `_harness/projectIcon/get`, else its initials on its colour, as the
// desktop draws them. No React Native imports, so it is tested with bun.

import type { Project } from '@zomfy/protocol'
import { Observable } from './observable'

/** Two letters for a project: its first two words' initials, else its first two letters. */
export function projectInitials(name: string): string {
  const words = name.split(/[\s\-_./]+/).filter(Boolean)
  const letters = words.length >= 2 ? [Array.from(words[0]!)[0], Array.from(words[1]!)[0]] : Array.from(words[0] ?? '').slice(0, 2)
  return letters.join('').toUpperCase()
}

/** The same project gets the same colour everywhere: an index into the theme's mark colours. */
export function projectColorIndex(name: string, colors: number): number {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.codePointAt(0)!) | 0
  return Math.abs(hash) % colors
}

/** Fetches a project's icon as a data: URL, null for the initials; throws when the host cannot say. */
export type FetchProjectIcon = (hostId: string, projectId: string) => Promise<string | null>

export class ProjectIconCache {
  /** Known icons by `key()`: a data: URL, or null for the initials. */
  readonly icons = new Observable<ReadonlyMap<string, string | null>>(new Map())
  private readonly pending = new Set<string>()

  constructor(private readonly fetchIcon: FetchProjectIcon) {}

  /** A new choice of icon on the desktop is a new key, so the phone fetches it again. */
  static key(hostId: string, project: Pick<Project, 'id' | 'icon'>): string {
    return `${hostId}/${project.id}/${JSON.stringify(project.icon ?? null)}`
  }

  /** Starts fetching the project's icon unless it is known or on its way; a failure is tried again next time. */
  want(hostId: string, project: Pick<Project, 'id' | 'icon'>): void {
    const key = ProjectIconCache.key(hostId, project)
    if (this.icons.get().has(key) || this.pending.has(key)) return
    this.pending.add(key)
    this.fetchIcon(hostId, project.id)
      .then((icon) => this.icons.update((map) => new Map(map).set(key, icon)))
      .catch(() => undefined)
      .finally(() => this.pending.delete(key))
  }
}
