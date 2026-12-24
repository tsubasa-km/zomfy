import type { Window } from '@tauri-apps/api/window'

/** Brings a Zomfy window in front of the others, from minimized or the tray too. */
export async function bringForward(window: Pick<Window, 'unminimize' | 'show' | 'setFocus'>): Promise<void> {
  await window.unminimize()
  await window.show()
  await window.setFocus()
}
