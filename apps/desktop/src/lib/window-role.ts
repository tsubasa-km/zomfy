/**
 * Which window this webview is: the app, the agent dashboard or a pane window (a window of its own with project
 * panes, docs/specs/open-in-new-window.md).
 */
export type WindowRole = 'main' | 'dashboard' | 'pane'

// Read from the window's URL; with no window (a test, a script), it is the main window.
const params = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search)
const requested = params.get('window')

export const WINDOW_ROLE: WindowRole = requested === 'dashboard' || requested === 'pane' ? requested : 'main'

/** A pane window's id: its label, and the key of its tab layout. */
export const WINDOW_ID: string | null = WINDOW_ROLE === 'pane' ? params.get('id') : null

/** The main window's layout key (its tab layout, its own front tab), where a pane window's is its id. */
export const WINDOW_TABS = 'window'
