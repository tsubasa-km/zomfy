import { getState, useStore } from '@/session-store'
import { frontTabOf, placeForNewOf, type FrontTab } from './front-tab-of'

// The window's front tab and the place for something new, read from session-store (plan leaf A2). Readers
// of the window's front workspace move here group by group (A3), so that A4 can answer these from the
// focused pane and drop the front workspace.

/** What is on screen: the tab in front and its folder. */
export function frontTab(): FrontTab {
  return frontTabOf(getState())
}

/** frontTab as a hook; it redraws only when the tab or its folder changes. */
export function useFrontTab(): FrontTab {
  const tabId = useStore((s) => frontTabOf(s).tabId)
  const folderId = useStore((s) => frontTabOf(s).folderId)
  return { tabId, folderId }
}

/** Where something new goes by default: a dialog's folder, a link's. */
export function placeForNew(): string | null {
  return placeForNewOf(getState())
}

export function usePlaceForNew(): string | null {
  return useStore((s) => placeForNewOf(s))
}
