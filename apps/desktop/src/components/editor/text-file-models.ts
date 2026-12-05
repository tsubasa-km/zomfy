import type { OnMount } from '@monaco-editor/react'
import type { TextEncoding } from '@zomfy/protocol'
import { getState, type EditorTab } from '@/session-store'
import { monaco } from '@/lib/monaco-setup'
import type { TextFormat } from '@/components/editor/file-document'
import type { LineEnding } from '@/components/editor/TextFormatMenus'

// The Monaco models behind the text editor's tabs (TextFileEditor.tsx), and what the window knows of the
// file behind each: they outlive the view, so switching tabs keeps unsaved edits.

export type MonacoEditor = Parameters<OnMount>[0]
export type TextModel = NonNullable<ReturnType<MonacoEditor['getModel']>>

const MODEL_ROOT = 'file:///__harness'

export function modelUri(tab: EditorTab): string {
  return `${MODEL_ROOT}/${tab.workspaceId}/${tab.path}`
}

/** What the window knows of the file behind a model: it lives as long as the model, across visits to the tab. */
export interface DocumentRecord {
  format: TextFormat
  /** The encoding the person picked to read the file in; reloads keep it instead of detecting. */
  chosenEncoding: TextEncoding | undefined
  malformed: boolean
  mtimeMs: number
  size: number
  /** The model's version that is on disk; any other version is unsaved edits. */
  savedVersionId: number
  truncated: boolean
  legacy: boolean
}

export const documents = new Map<string, DocumentRecord>()

/** Models outlive the view so switching tabs keeps unsaved edits; drop the ones whose tab closed. */
export function disposeClosedTabModels(): void {
  const open = new Set(getState().editorTabs.map((t) => monaco.Uri.parse(modelUri(t)).toString()))
  for (const model of monaco.editor.getModels()) {
    const uri = model.uri.toString()
    if (uri.startsWith(MODEL_ROOT + '/') && !open.has(uri)) {
      documents.delete(uri)
      model.dispose()
    }
  }
}

export function isTabDirty(id: string): boolean {
  return getState().editorTabs.find((t) => t.id === id)?.dirty === true
}

/** The model's text in pieces, as it is now, without building it as one string. */
export function* modelPieces(model: TextModel): Generator<string> {
  const snapshot = model.createSnapshot()
  for (let piece = snapshot.read(); piece !== null; piece = snapshot.read()) yield piece
}

export function lineEndingOf(model: TextModel): LineEnding {
  return model.getEOL() === '\r\n' ? 'CRLF' : 'LF'
}
