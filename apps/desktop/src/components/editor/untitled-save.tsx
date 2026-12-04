import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { save as saveDialog } from '@tauri-apps/plugin-dialog'
import { toast } from 'sonner'
import { HARNESS_METHODS } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { allWorkspaces, becomeSavedFile, type EditorTab } from '@/session-store'
import { LOCAL_HOST } from '@/features/projects'
import { describeDocumentError, writeDocument } from '@/components/editor/file-document'
import { forgetUntitledText, relativeToRoot, savePathFromInput, suggestedFileName, untitledText } from '@/lib/untitled-files'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { t } from '@/i18n/i18n'

// Saving a new untitled file and closing one with text (docs/specs/new-untitled-file.md). On this
// computer the system's Save dialog picks the place; elsewhere (WSL, SSH, the browser preview)
// Zomfy's own asks for a path inside the project folder, which is what the daemon can write.

type Ask =
  | { kind: 'path'; folder: string; name: string; resolve: (path: string | null) => void }
  | { kind: 'close'; name: string; resolve: (choice: 'save' | 'discard' | 'cancel') => void }

let asking: Ask | null = null
const listeners = new Set<() => void>()
function setAsking(next: Ask | null): void {
  asking = next
  for (const listener of listeners) listener()
}

function askPath(folder: string, name: string): Promise<string | null> {
  return new Promise((resolve) => setAsking({ kind: 'path', folder, name, resolve }))
}

function askClose(name: string): Promise<'save' | 'discard' | 'cancel'> {
  return new Promise((resolve) => setAsking({ kind: 'close', name, resolve }))
}

/** Where to save `tab`, relative to its project folder; null when the person cancelled. */
async function pickPath(tab: EditorTab): Promise<string | null> {
  const workspace = allWorkspaces().find((w) => w.id === tab.workspaceId)
  if (!workspace) return null
  const name = suggestedFileName(tab.path)
  if (isTauri() && workspace.hostId === LOCAL_HOST) {
    const sep = workspace.path.includes('\\') ? '\\' : '/'
    const picked = await saveDialog({ defaultPath: `${workspace.path.replace(/[\\/]+$/, '')}${sep}${name}` })
    if (!picked) return null
    const relative = relativeToRoot(picked, workspace.path)
    if (relative === null) {
      toast.error(t('Save inside {folder}', { folder: workspace.path }))
      return null
    }
    return relative
  }
  return askPath(workspace.path, name)
}

/**
 * Saves the untitled `tab`'s `text` where the person picks; the tab then becomes that file's.
 * False when they cancelled or the save failed (the error is shown).
 */
export async function saveUntitledTab(tab: EditorTab, text: string): Promise<boolean> {
  const path = await pickPath(tab)
  if (!path) return false
  try {
    const stat = await harnessRequest(HARNESS_METHODS.fsStat, { workspaceId: tab.workspaceId, path })
    if (stat.exists && !window.confirm(t('Replace {name}?', { name: path }))) return false
    await writeDocument(tab.workspaceId, path, text, { encoding: 'utf8', bom: false })
  } catch (error) {
    toast.error(t("Couldn't save {name}", { name: path }), { description: describeDocumentError(error) })
    return false
  }
  forgetUntitledText(tab.id)
  becomeSavedFile(tab.id, path)
  return true
}

/**
 * Closing untitled tabs with text: each asks Save, Don't Save or Cancel in turn. True when all of
 * them may close (saved or dropped); a Cancel, or a save that did not happen, stops there.
 */
export async function settleUntitledBeforeClose(tabs: EditorTab[]): Promise<boolean> {
  for (const tab of tabs) {
    const choice = await askClose(tab.path)
    if (choice === 'cancel') return false
    if (choice === 'save' && !(await saveUntitledTab(tab, untitledText(tab.id)))) return false
  }
  return true
}

/** Mounted once per window root: whatever the flows above are asking. */
export function UntitledDialogs() {
  const ask = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => asking
  )
  if (!ask) return null
  if (ask.kind === 'close') {
    const choose = (choice: 'save' | 'discard' | 'cancel') => {
      setAsking(null)
      ask.resolve(choice)
    }
    return (
      <Dialog open onOpenChange={(open) => !open && choose('cancel')}>
        <DialogContent className="sm:max-w-md" showCloseButton={false} data-untitled-close>
          <DialogHeader>
            <DialogTitle>{t('Save changes to {name}?', { name: ask.name })}</DialogTitle>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => choose('cancel')}>{t('Cancel')}</Button>
            <Button variant="outline" onClick={() => choose('discard')}>{t("Don't Save")}</Button>
            <Button autoFocus onClick={() => choose('save')}>{t('Save')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    )
  }
  return <PathDialog key={ask.name} ask={ask} />
}

function PathDialog({ ask }: { ask: Extract<Ask, { kind: 'path' }> }) {
  const [value, setValue] = useState(ask.name)
  const input = useRef<HTMLInputElement>(null)
  const parsed = savePathFromInput(value)
  useEffect(() => {
    // The name is selected up to its extension, as a system Save dialog does.
    const dot = ask.name.lastIndexOf('.')
    requestAnimationFrame(() => input.current?.setSelectionRange(0, dot > 0 ? dot : ask.name.length))
  }, [ask.name])
  const finish = (path: string | null) => {
    setAsking(null)
    ask.resolve(path)
  }
  return (
    <Dialog open onOpenChange={(open) => !open && finish(null)}>
      <DialogContent className="sm:max-w-lg" showCloseButton={false} data-untitled-save>
        <DialogHeader>
          {/* Cut from the start, so the project's own folder stays in sight. */}
          <DialogTitle className="truncate text-left font-mono text-sm font-normal text-muted-foreground [direction:rtl]" title={ask.folder}>
            <bdi>{ask.folder}</bdi>
          </DialogTitle>
        </DialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (parsed.ok) finish(parsed.path)
          }}
        >
          <Input
            ref={input}
            autoFocus
            value={value}
            onChange={(event) => setValue(event.target.value)}
            aria-label={t('File name')}
            aria-invalid={!parsed.ok && value.trim() !== ''}
            className="font-mono"
            spellCheck={false}
          />
          <DialogFooter className="mt-4">
            <Button type="button" variant="ghost" onClick={() => finish(null)}>{t('Cancel')}</Button>
            <Button type="submit" disabled={!parsed.ok}>{t('Save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
