import { createExternalStore } from '@/stores/external-store'

// The icons the hosts' daemons answered (docs/specs/project-icons.md), as data: URLs, by source
// (icon-sources.ts); null for a project with none. In memory: each window asks again at its start.

const store = createExternalStore<Record<string, string | null>>({})

/** The first of `sources` that has an icon. */
export function useFirstIcon(sources: readonly string[]): string | null {
  return store.use((icons) => sources.map((source) => icons[source]).find((icon) => icon) ?? null)
}

export function setIcon(source: string, dataUrl: string | null): void {
  store.update((icons) => (icons[source] === dataUrl ? icons : { ...icons, [source]: dataUrl }))
}
