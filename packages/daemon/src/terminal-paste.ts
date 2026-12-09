// Text the daemon hands a shell as if the person pasted it (docs/specs/run-code-block-in-terminal.md).

const PASTE_START = '\x1b[200~'
const PASTE_END = '\x1b[201~'

/** Whether the program in a terminal last turned bracketed paste on (DEC 2004), judged from its output. */
export function bracketedPasteOn(output: string): boolean {
  return output.lastIndexOf('\x1b[?2004h') > output.lastIndexOf('\x1b[?2004l')
}

/** Wraps text in bracketed-paste marks, so the program takes it as one paste rather than keystrokes. */
export function bracketedPaste(text: string): string {
  return `${PASTE_START}${text}${PASTE_END}`
}

/**
 * Lines to run as a terminal pastes them, then Enter. With bracketed paste on, the shell's line
 * editor takes all the lines into one input and runs them once Enter comes; otherwise each line is
 * typed with its own Enter. Lines are separated by CR, as a terminal sends a pasted line break.
 */
export function pastedLinesInput(lines: readonly string[], bracketed: boolean): string {
  const text = lines.join('\r')
  return bracketed ? `${bracketedPaste(text)}\r` : `${text}\r`
}
