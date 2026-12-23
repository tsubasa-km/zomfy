// The parents a host's projects already sit in, offered as its Projects folder (docs/specs/projects-by-name.md).

/** The folder `path` is in, in the path's own separators; null directly below a drive, a share or `/`. */
function parentOf(path: string): string | null {
  const parent = path.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, '')
  return !parent || parent === path || /^[A-Za-z]:$/.test(parent) || /^[\\/]{2}[^\\/]*(?:[\\/][^\\/]*)?$/.test(parent) ? null : parent
}

/** One spelling for a folder: a Windows path compares without case and with either separator. */
export function folderKey(path: string): string {
  const bare = path.trim().replace(/[\\/]+$/, '')
  return /^(?:[A-Za-z]:|\\\\)/.test(bare) ? bare.replaceAll('/', '\\').toLowerCase() : bare
}

/** Up to three, the one with most projects first; a parent of a single project only when no other holds more. */
export function projectParents(paths: readonly string[], current: string): string[] {
  const counts = new Map<string, { path: string; count: number }>()
  for (const path of paths) {
    const parent = parentOf(path)
    if (!parent) continue
    const entry = counts.get(folderKey(parent)) ?? { path: parent, count: 0 }
    counts.set(folderKey(parent), { ...entry, count: entry.count + 1 })
  }
  const ranked = [...counts.values()].sort((a, b) => b.count - a.count || a.path.localeCompare(b.path))
  const shared = ranked.filter((p) => p.count > 1)
  return (shared.length > 0 ? shared : ranked)
    .filter((p) => folderKey(p.path) !== folderKey(current))
    .slice(0, 3)
    .map((p) => p.path)
}
