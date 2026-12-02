import { isTauri } from '@tauri-apps/api/core'

interface ExplorerDropTarget {
  over: (hit: Element) => void
  leave: () => void
  drop: (hit: Element, paths: string[]) => void
}

const terminalTargets = new Map<string, (paths: string[]) => void>()
const composerTargets = new Map<string, (paths: string[]) => void>()
const explorerTargets = new WeakMap<HTMLElement, ExplorerDropTarget>()
let listening = false
let hoveredComposer: HTMLElement | null = null
let hoveredExplorer: ExplorerDropTarget | undefined

function setHovered(composer: HTMLElement | null, explorer?: ExplorerDropTarget): void {
  if (hoveredComposer !== composer) {
    hoveredComposer?.removeAttribute('data-tab-drop-hover')
    hoveredComposer = composer
    hoveredComposer?.setAttribute('data-tab-drop-hover', '')
  }
  if (hoveredExplorer !== explorer) {
    hoveredExplorer?.leave()
    hoveredExplorer = explorer
  }
}

// Tauri sends physical coordinates once per webview. Hit-test the actual element so only the
// Explorer under the pointer receives the drop, even when its workspace is shown in two places.
function listenForNativeDrops(): void {
  if (listening || !isTauri()) return
  listening = true
  void import('@tauri-apps/api/webview')
    .then(({ getCurrentWebview }) => getCurrentWebview().onDragDropEvent(({ payload }) => {
      if (payload.type === 'leave') return setHovered(null)
      const scale = window.devicePixelRatio || 1
      const hit = document.elementFromPoint(payload.position.x / scale, payload.position.y / scale)
      const explorerElement = hit?.closest<HTMLElement>('[data-file-explorer-drop]')
      const explorer = explorerElement ? explorerTargets.get(explorerElement) : undefined
      const composer = hit?.closest<HTMLElement>('[data-composer-session]') ?? null
      if (payload.type !== 'drop') {
        setHovered(explorer ? null : composer, explorer)
        if (hit) explorer?.over(hit)
        return
      }
      setHovered(null)
      if (payload.paths.length === 0) return
      if (explorer && hit) return explorer.drop(hit, payload.paths)
      const sessionId = composer?.dataset.composerSession
      if (sessionId) return composerTargets.get(sessionId)?.(payload.paths)
      const id = hit?.closest<HTMLElement>('[data-terminal-id]')?.dataset.terminalId
      if (id) terminalTargets.get(id)?.(payload.paths)
    }))
    .catch((error: unknown) => {
      listening = false
      console.error('Could not listen for native file drops', error)
    })
}

export function registerTerminalDropTarget(terminalId: string, onPaths: (paths: string[]) => void): () => void {
  terminalTargets.set(terminalId, onPaths)
  listenForNativeDrops()
  return () => {
    if (terminalTargets.get(terminalId) === onPaths) terminalTargets.delete(terminalId)
  }
}

export function registerComposerDropTarget(sessionId: string, onPaths: (paths: string[]) => void): () => void {
  composerTargets.set(sessionId, onPaths)
  listenForNativeDrops()
  return () => {
    if (composerTargets.get(sessionId) === onPaths) composerTargets.delete(sessionId)
  }
}

export function registerExplorerDropTarget(element: HTMLElement, target: ExplorerDropTarget): () => void {
  explorerTargets.set(element, target)
  listenForNativeDrops()
  return () => {
    explorerTargets.delete(element)
    if (hoveredExplorer === target) setHovered(null)
  }
}
