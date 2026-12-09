// Escape sequences the app itself writes to a terminal, kept apart from xterm so they can be tested.

const ESC = '\x1b'

/**
 * Written to a new xterm before any output: an alternate-screen round trip (DEC 1047 on, then off).
 * xterm 6 draws no cursor until its first focus, and this starts it, so a terminal nobody has
 * clicked yet (a drawer's, a background split pane's) still shows one. It changes nothing on screen.
 */
export const CURSOR_WAKE = `${ESC}[?1047h${ESC}[?1047l`
