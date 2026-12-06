import { createExternalStore } from '@/stores/external-store'
import { readStored, writeStored } from '@/shared/persistence'

// The pane windows that are open and which window the person is using (docs/specs/open-in-new-window.md;
// plan leaf W4), shared by every window of the app through storage: the main window reopens the listed
// windows after a restart, and a new tab no window holds yet goes to the focused one, else the main
// window (decided 2026-12-06).

export interface PaneWindowsState {
  /** The pane windows open, by id, oldest first. */
  windows: string[]
  /** The layout key of the window the person is using (WINDOW_TABS, a pane window's id), null for none. */
  focused: string | null
}

const STORAGE_KEY = 'zomfy.pane-windows.v1'

const read = (): PaneWindowsState => ({ windows: [], focused: null, ...readStored<Partial<PaneWindowsState>>(STORAGE_KEY, {}) })
/** Set while another window's save is applied here, which is not saved again. */
let fromElsewhere = false

const store = createExternalStore<PaneWindowsState>(read(), (state) => {
  if (!fromElsewhere) writeStored(STORAGE_KEY, state)
})

export function getPaneWindows(): PaneWindowsState {
  return store.get()
}

export function usePaneWindows<T>(select: (state: PaneWindowsState) => T): T {
  return store.use(select)
}

export function addPaneWindow(id: string): void {
  store.update((s) => (s.windows.includes(id) ? s : { ...s, windows: [...s.windows, id] }))
}

export function removePaneWindow(id: string): void {
  store.update((s) => ({ windows: s.windows.filter((w) => w !== id), focused: s.focused === id ? null : s.focused }))
}

/**
 * Whether the window keyed `key` takes a new tab no window holds yet: the focused window does; with none
 * focused, or a focused window that is gone, the main window (`main`) does.
 */
export function adoptsNewTabs(state: PaneWindowsState, key: string, main: string): boolean {
  const focused = state.focused !== null && (state.focused === main || state.windows.includes(state.focused)) ? state.focused : null
  return focused === null ? key === main : focused === key
}

/** Keeps the shared focus in step with this window (`key`) and with the other windows' saves. */
export function watchWindowFocus(key: string): () => void {
  const onFocus = () => store.update((s) => (s.focused === key ? s : { ...s, focused: key }))
  // Another window that takes the focus writes its key first; a blur with none taking it leaves none.
  const onBlur = () => setTimeout(() => store.update((s) => (s.focused === key && !document.hasFocus() ? { ...s, focused: null } : s)), 50)
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return
    fromElsewhere = true
    try {
      store.set(read())
    } finally {
      fromElsewhere = false
    }
  }
  window.addEventListener('focus', onFocus)
  window.addEventListener('blur', onBlur)
  window.addEventListener('storage', onStorage)
  if (document.hasFocus()) onFocus()
  return () => {
    window.removeEventListener('focus', onFocus)
    window.removeEventListener('blur', onBlur)
    window.removeEventListener('storage', onStorage)
  }
}
