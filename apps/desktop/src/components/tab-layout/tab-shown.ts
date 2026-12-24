import { createContext, useContext } from 'react'

/**
 * Whether the tab a view sits in is the one in front of its pane. A pane keeps some tabs mounted
 * behind the one in front (keep-mounted-tabs.ts); those must not act as if they were being read.
 * Nor must the one in front while a page beside the sidebar covers it (docs/specs/sidebar-pages.md).
 * Anything outside a pane's tab body (a side chat, the Master's page) is shown.
 */
export const TabShownContext = createContext(true)

export function useTabShown(): boolean {
  return useContext(TabShownContext)
}
