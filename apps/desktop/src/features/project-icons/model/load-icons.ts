import { loadProjectIcon } from '../api/icons'
import { locationOfSource } from './icon-sources'
import { setIcon } from './project-icon-store'

const AGAIN_MS = 30 * 60_000
/** When each source was last asked; one that failed is asked again the next time it is wanted. */
const asked = new Map<string, number>()

/** Asks the sources' hosts for their icons, each at most every half hour. */
export function askForIcons(sources: readonly string[]): void {
  for (const source of sources) {
    const at = asked.get(source)
    if (at !== undefined && Date.now() - at < AGAIN_MS) continue
    asked.set(source, Date.now())
    loadProjectIcon(locationOfSource(source)).then(
      (icon) => setIcon(source, icon?.dataUrl ?? null),
      () => asked.delete(source)
    )
  }
}
