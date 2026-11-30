import { createContext, useContext } from 'react'

/**
 * Whether the tab a view sits in is the one in front of its pane. A pane keeps some tabs mounted
 * behind the one in front (keep-mounted-tabs.ts); those must not act as if they were being read.
 * Anything outside a pane's tab body (a side chat, a pop-out) is shown.
 */
export const TabShownContext = createContext(true)

export function useTabShown(): boolean {
  return useContext(TabShownContext)
}
