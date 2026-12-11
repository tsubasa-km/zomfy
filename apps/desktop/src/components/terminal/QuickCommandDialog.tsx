import { useEffect, useState, useSyncExternalStore } from 'react'
import { CHAT_AGENT_IDS, chatAgentLabel, isGuardedChatAgent, type ChatAgentId } from '@zomfy/protocol'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { TuiAgentIcon } from '@/components/terminal/TuiAgentIcon'
import { QuickCommandPlaces, openRepoCommandsFile } from '@/components/terminal/QuickCommandPlaces'
import {
  REPO_QUICK_COMMANDS_PATH,
  defaultPlace,
  placeOf,
  repositoryPlaceState,
  saveQuickCommandAt,
  useFolderQuickCommands,
  type QuickCommandPlace,
  type RunnableQuickCommand
} from '@/lib/quick-commands'
import { SUBMIT_SHORTCUT_LABEL, isSubmitShortcut } from '@/lib/terminal-shortcuts'
import { cn } from '@/lib/utils'
import { allFolders, useStore } from '@/session-store'
import type { HostId } from '@/daemon/hosts'
import { t } from '@/i18n/i18n'

// Ported from Orca's TerminalQuickCommandDialog and its field components.

const TOGGLE_ITEM_CLASS =
  'data-[state=on]:border-foreground/20 data-[state=on]:bg-foreground/10 data-[state=on]:text-foreground data-[state=on]:shadow-xs data-[state=on]:hover:bg-foreground/15 data-[state=on]:hover:text-foreground'

// An agent command starts a chat thread (docs/specs/agents-only-as-chats.md). Sending a saved prompt to
// Antigravity is driving it from another app (GUARDED_CHAT_AGENTS).
const PROMPT_AGENTS: readonly ChatAgentId[] = CHAT_AGENT_IDS.filter((id) => !isGuardedChatAgent(id))
const isPromptAgent = (id: string): id is ChatAgentId => PROMPT_AGENTS.some((agent) => agent === id)

interface EditorRequest {
  folderId: string
  hostId: HostId
  mode: 'add' | 'edit'
  /** A new one starts in `defaultPlace`; a saved one, the person's or the repository's, in its own place. */
  command: RunnableQuickCommand
}

// The menus that open the editor unmount on select, so the request goes through a tiny store.
let request: EditorRequest | null = null
const listeners = new Set<() => void>()

export function requestQuickCommandEditor(next: EditorRequest | null): void {
  request = next
  for (const listener of listeners) listener()
}

interface Draft {
  label: string
  action: RunnableQuickCommand['action']
  command: string
  appendEnter: boolean
  agent: ChatAgentId
  prompt: string
  place: QuickCommandPlace
}

function toDraft(request: EditorRequest, projectId: string | null): Draft {
  const { command } = request
  return {
    label: command.label,
    action: command.action,
    command: command.action === 'terminal-command' ? command.command : '',
    appendEnter: command.action === 'terminal-command' ? command.appendEnter : true,
    agent: command.action === 'agent-prompt' && isPromptAgent(command.agent) ? command.agent : 'claude',
    prompt: command.action === 'agent-prompt' ? command.prompt : '',
    place: request.mode === 'add' ? defaultPlace(projectId) : placeOf(command)
  }
}

/** The tools' folder's `.zomfy/quick-commands.yaml` on its host, written with the folder path's own separator. */
function repoFile(folderPath: string | undefined): string | null {
  if (!folderPath) return null
  const separator = folderPath.includes('\\') ? '\\' : '/'
  return `${folderPath.replace(/[\\/]+$/, '')}${separator}${REPO_QUICK_COMMANDS_PATH.replace(/\//g, separator)}`
}

export function QuickCommandDialog({ folderId: folderId }: { folderId: string }) {
  const current = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => request
  )
  const open = current?.folderId === folderId ? current : null
  // Only an open dialog watches the folder's repository commands.
  return open ? <QuickCommandEditor key={`${open.mode}:${open.command.id}`} open={open} /> : null
}

function QuickCommandEditor({ open }: { open: EditorRequest }) {
  const { folderId, hostId } = open
  const folder = useStore((s) => allFolders(s).find((w) => w.id === folderId))
  const projectId = folder?.projectId ?? null
  // The same list the menu shows: whether the folder is a repository comes with its repository's commands.
  const { repo } = useFolderQuickCommands(hostId, projectId ? folderId : null)
  const [draft, setDraft] = useState<Draft>(() => toDraft(open, projectId))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => setError(null), [draft])

  const repository = repositoryPlaceState(projectId, repo)
  const isAgent = draft.action === 'agent-prompt'
  const body = isAgent ? draft.prompt : draft.command
  const placeReady = draft.place !== 'repository' || repository === 'ready'
  const canSave = !saving && placeReady && draft.label.trim().length > 0 && body.trim().length > 0
  const update = (change: Partial<Draft>) => setDraft((d) => ({ ...d, ...change }))
  const file = repo.error?.file ?? ('file' in open.command ? open.command.file : repoFile(folder?.path))

  const save = async () => {
    if (!canSave) return
    const label = draft.label.trim()
    const content = isAgent
      ? { label, action: 'agent-prompt' as const, agent: draft.agent, prompt: draft.prompt.trimEnd() }
      : { label, action: 'terminal-command' as const, command: draft.command.trimEnd(), appendEnter: draft.appendEnter }
    setSaving(true)
    try {
      await saveQuickCommandAt({ hostId, folderId, projectId }, draft.place, content, open.mode === 'edit' ? open.command : null)
      requestQuickCommandEditor(null)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && !saving && requestQuickCommandEditor(null)}>
      <DialogContent
        className="flex max-h-[min(90vh,52rem)] w-full max-w-3xl flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl"
        showCloseButton={false}
      >
        <DialogHeader className="px-6 pt-6 pb-0">
          <DialogTitle className="text-sm">{open.mode === 'edit' ? t('Edit Quick Command') : t('Add Quick Command')}</DialogTitle>
          <DialogDescription className="text-xs">{t('Saved items appear in the tab bar menu for one-click run.')}</DialogDescription>
        </DialogHeader>

        <fieldset
          disabled={saving}
          className="scrollbar-sleek flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto px-6 py-5"
          onKeyDown={(e) => {
            if (isSubmitShortcut(e)) {
              e.preventDefault()
              void save()
            }
          }}
        >
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="space-y-2">
              <Label htmlFor="quick-command-label">{t('Label')}</Label>
              <Input
                id="quick-command-label"
                autoFocus
                value={draft.label}
                onChange={(e) => update({ label: e.target.value })}
                placeholder={t('Start dev server')}
              />
            </div>
            <div className="space-y-2">
              <Label>{t('Action')}</Label>
              <ToggleGroup
                type="single"
                variant="outline"
                value={draft.action}
                onValueChange={(value) => {
                  if (value === 'terminal-command' || value === 'agent-prompt') update({ action: value })
                }}
                className="grid w-[11.5rem] grid-cols-2"
              >
                <ToggleGroupItem value="terminal-command" aria-label={t('Terminal Command')} className={cn(TOGGLE_ITEM_CLASS, 'w-full justify-center')}>
                  {t('Terminal')}
                </ToggleGroupItem>
                <ToggleGroupItem value="agent-prompt" aria-label={t('Agent Prompt')} className={cn(TOGGLE_ITEM_CLASS, 'w-full justify-center')}>
                  {t('Agent')}
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          </div>

          {isAgent && (
            <div className="space-y-2">
              <Label>{t('Agent')}</Label>
              <Select value={draft.agent} onValueChange={(value) => isPromptAgent(value) && update({ agent: value })}>
                <SelectTrigger className="w-full">
                  <SelectValue placeholder={t('Choose agent')} />
                </SelectTrigger>
                <SelectContent position="popper" align="start" className="max-h-[min(20rem,var(--radix-select-content-available-height))]">
                  {PROMPT_AGENTS.map((agent) => (
                    <SelectItem key={agent} value={agent}>
                      <TuiAgentIcon agent={agent} size={16} />
                      {chatAgentLabel(agent)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* The textarea drops its own ring, so the frame carries the focus state. */}
          <div className="overflow-hidden rounded-md border border-border bg-[var(--editor-surface)] transition-[color,box-shadow] focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50">
            <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/70 px-3 py-2">
              <span className="text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                {isAgent ? t('Prompt') : t('Command')}
              </span>
            </div>
            <textarea
              value={body}
              aria-label={isAgent ? t('Prompt') : t('Command')}
              onChange={(e) => update(isAgent ? { prompt: e.target.value } : { command: e.target.value })}
              placeholder={isAgent ? t('Ask the agent to investigate this folder') : 'npm run dev'}
              spellCheck={isAgent}
              rows={10}
              className={cn(
                'min-h-[14rem] w-full resize-y border-0 bg-transparent px-3.5 py-3 text-sm outline-none focus-visible:ring-0',
                !isAgent && 'font-mono text-[13px]'
              )}
            />
            <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/50 px-3 py-2">
              {isAgent ? (
                <span className="text-[11px] text-muted-foreground">{t('Multi-line prompts are fine — keep them focused.')}</span>
              ) : (
                <label className="flex min-w-0 cursor-pointer items-center gap-2">
                  <Switch
                    checked={draft.appendEnter}
                    aria-label={t('Toggle append Enter')}
                    onCheckedChange={(checked) => update({ appendEnter: checked })}
                  />
                  <span className="truncate text-[11px] text-muted-foreground">{t('Append Enter — run immediately')}</span>
                </label>
              )}
              <span className="shrink-0 text-[11px] text-muted-foreground">{t('Drag corner to resize')}</span>
            </div>
          </div>

          <div className="space-y-2">
            <Label>{t('Place')}</Label>
            <QuickCommandPlaces
              value={draft.place}
              onChange={(place) => update({ place })}
              projectId={projectId}
              repository={repository}
              file={file}
              fileError={repo.error?.message ?? null}
              onOpenFile={() => {
                requestQuickCommandEditor(null)
                openRepoCommandsFile(folderId)
              }}
            />
            {error && (
              <p role="alert" className="text-[11px] text-destructive">
                {error}
              </p>
            )}
          </div>
        </fieldset>

        <DialogFooter className="border-t border-border px-6 py-4 sm:justify-end">
          <Button type="button" variant="outline" disabled={saving} onClick={() => requestQuickCommandEditor(null)}>
            {t('Cancel')}
          </Button>
          <Button type="button" disabled={!canSave} onClick={() => void save()} title={t('Save ({shortcut})', { shortcut: SUBMIT_SHORTCUT_LABEL })}>
            {t('Save')}
            <span className="ml-1 text-[10px] opacity-60">{SUBMIT_SHORTCUT_LABEL}</span>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
