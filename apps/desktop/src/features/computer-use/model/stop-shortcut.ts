import { isTauri } from '@tauri-apps/api/core'
import { register, unregister } from '@tauri-apps/plugin-global-shortcut'
import { getThreads, subscribeThreads } from '@/features/threads'
import { parseChord } from '@/keybindings/keybinding-chords'
import { registerKeybindingDefinitions } from '@/keybindings/keybinding-definitions'
import { effectiveBindingsFor, registerCommandHandler } from '@/keybindings/keybinding-registry'
import { operatingThreads } from './selectors'
import { stopAllComputerUse } from './stop'

// Ctrl+Alt+Esc stops every operating chat (docs/specs/computer-use.md, decision 6): from anywhere
// while a chat operates, as a system-wide key held only then; inside Zomfy always, as a command that
// Settings › Keyboard can rebind.

export const STOP_COMMAND = 'computerUse.stop'

/** A Zomfy chord (`Ctrl+Alt+Escape`, `Mod+…`) as the global-shortcut plugin writes it. */
export function accelerator(binding: string): string | null {
  const chord = parseChord(binding)
  if (!chord) return null
  return [chord.ctrl && 'Control', chord.meta && 'Super', chord.alt && 'Alt', chord.shift && 'Shift', chord.key].filter(Boolean).join('+')
}

export function startStopShortcut(): () => void {
  registerKeybindingDefinitions([
    { id: STOP_COMMAND, title: 'Stop computer use', group: 'Global', keywords: ['computer use', 'stop', 'agent', 'window'], defaultBindings: ['Ctrl+Alt+Escape'] }
  ])
  const command = registerCommandHandler(STOP_COMMAND, () => {
    stopAllComputerUse()
    return true
  })
  if (!isTauri()) return command
  let held: string | null = null
  let queue = Promise.resolve()
  const follow = () => {
    const binding = operatingThreads(getThreads()).length > 0 ? (effectiveBindingsFor(STOP_COMMAND)[0] ?? null) : null
    const wanted = binding ? accelerator(binding) : null
    if (wanted === held) return
    const before = held
    held = wanted
    queue = queue.then(async () => {
      if (before) await unregister(before).catch(() => undefined)
      if (wanted) await register(wanted, (event) => {
        if (event.state === 'Pressed') stopAllComputerUse()
      }).catch(() => undefined)
    })
  }
  follow()
  const stop = subscribeThreads(follow)
  return () => {
    stop()
    command()
    if (held) void unregister(held).catch(() => undefined)
  }
}
