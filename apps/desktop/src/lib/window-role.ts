/**
 * Which window this webview is: the app, the agent dashboard, a pane window (a window of its own with project
 * panes, docs/specs/open-in-new-window.md) or, until plan leaf W5, one workspace popped out the old way.
 */
export type WindowRole = 'main' | 'dashboard' | 'pane' | 'workspace'

// Read from the window's URL; with no window (a test, a script), it is the main window.
const params = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.search)
const requested = params.get('window')

export const WINDOW_ROLE: WindowRole = requested === 'dashboard' || requested === 'pane' || requested === 'workspace' ? requested : 'main'

/** A pane window's id: its label, and the key of its tab layout. */
export const WINDOW_ID: string | null = WINDOW_ROLE === 'pane' ? params.get('id') : null

/** The workspace a workspace window shows. */
export const WINDOW_WORKSPACE_ID: string | null = WINDOW_ROLE === 'workspace' ? params.get('workspace') : null

/** The chat a workspace window was opened for (a thread or chat tab dragged out), shown in front. */
export const WINDOW_SESSION_ID: string | null = WINDOW_ROLE === 'workspace' ? params.get('session') : null
