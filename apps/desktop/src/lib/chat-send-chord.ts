import { useEffect, useState } from 'react'
import { isSubmitShortcut } from '@/lib/terminal-shortcuts'

// Which key press in a composer sends, and whether it then opens New thread
// (docs/specs/send-and-new-thread.md). Shift turns a send into "send, then a new thread":
// Cmd/Ctrl+Shift+Enter whichever key sends, as plain Shift+Enter stays a newline.

export type SendChord = 'send' | 'send-new-thread'

type ChordEvent = { key: string; shiftKey: boolean; altKey: boolean; ctrlKey: boolean; metaKey: boolean }

/** What a key press asks of the composer: a send, a send that opens New thread, or nothing. */
export function sendChordOf(e: ChordEvent, sendKey: 'enter' | 'mod-enter'): SendChord | null {
  if (e.key !== 'Enter' || e.altKey) return null
  if (e.shiftKey) return isSubmitShortcut(e) ? 'send-new-thread' : null
  if (isSubmitShortcut(e)) return 'send'
  return sendKey === 'enter' && !e.ctrlKey && !e.metaKey ? 'send' : null
}

/** Whether Shift is held now; `watch` false skips the listeners and reads false. */
export function useShiftHeld(watch = true): boolean {
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (!watch) return
    const onKey = (event: KeyboardEvent) => setHeld(event.shiftKey)
    // Shift let go in another window never reaches this one.
    const release = () => setHeld(false)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('keyup', onKey, true)
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('keyup', onKey, true)
      window.removeEventListener('blur', release)
      setHeld(false)
    }
  }, [watch])
  return watch && held
}
