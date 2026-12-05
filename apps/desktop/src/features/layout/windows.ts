import { WebviewWindow } from '@tauri-apps/api/webviewWindow'

// Every window Zomfy opens besides the main one is made here (docs/specs/open-in-new-window.md and
// the R12 rule R12-one-window-factory), so that each gets the same title bar and saved layout once
// windows become pane windows (docs/refactor/plan/project-panes.md, leaves W2-W4).

export type AppWindowOptions = NonNullable<ConstructorParameters<typeof WebviewWindow>[1]>

/**
 * Opens a new window labelled `label`; the caller has checked that none with that label is open. A pane
 * window (`pane`) draws Zomfy's own title bar on Windows, as the main window does (TitleBar.tsx), so the
 * OS one is left out there.
 */
export function openAppWindow(label: string, options: AppWindowOptions, pane = false): WebviewWindow {
  const ownTitleBar = pane && navigator.userAgent.includes('Windows')
  return new WebviewWindow(label, ownTitleBar ? { ...options, decorations: false } : options)
}
