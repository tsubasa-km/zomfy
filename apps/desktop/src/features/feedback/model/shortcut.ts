/**
 * Ctrl+Shift+. (Cmd+Shift+. on macOS) toggles feedback mode, also while a dialog or menu is open.
 * Matched by `code`, so a layout where Shift+. types another character still works.
 */
export function isFeedbackShortcut(event: { code: string; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  return event.code === 'Period' && (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey
}
