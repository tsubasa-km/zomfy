import { useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react'
import { invoke, isTauri } from '@tauri-apps/api/core'
import { Folder, FolderOpen, FolderPlus, GitBranch, Globe, Loader2, X, XCircle } from 'lucide-react'
import type { FolderInspection, HostingAccountRef, HostingRemoteInfo, ProjectCreationDefaults } from '@zomfy/protocol'
import { findFolder, getState, useStore } from '@/session-store'
import type { HostAddress } from '@/daemon/hosts'
import { addProjectOnHost, cloneProjectOnHost, inspectHostFolder, projectDefaults, remoteOfUrl } from '@/features/add-project'
import { requestComposerFocus } from '@/chat-actions'
import { defaultHostId } from '@/lib/default-host'
import { placeForNew } from '@/lib/front-tab'
import { closeNewProjectDialog, useNewProjectRequest, type NewProjectRequest } from '@/lib/project-dialogs'
import { openImport } from '@/stores/import-store'
import { addFolderProject, addPickedProject, completeProjectAdd, completeProjectCreate } from '@/lib/project-add-completion'
import { folderStatus, hostPills, showHostRow } from '@/lib/add-project-form'
import { actionFor, isRepositoryUrl, readEntry, takeUrl, type NewProjectAction, type NewProjectFields } from '@/lib/new-project-form'
import { guessProvider } from '@/lib/hosting-account-choice'
import { canPickOn, pickHostFolder } from '@/lib/host-folder-picker'
import { displayNameToSend, projectFolderName } from '@/lib/project-target-path'
import { folderName as lastSegment } from '@/lib/thread-import'
import { projectLabel } from '@/components/sidebar/folder-visibility'
import { AddRepoHostRow } from '@/components/sidebar/AddRepoHostRow'
import { FolderStatusLine, fieldLabel, folderNameText, submitOnEnter } from '@/components/sidebar/project-form-parts'
import { HostingAccountField } from '@/components/sidebar/HostingAccountField'
import { NestedRepoChips } from '@/components/sidebar/ProjectRepos'
import { SshConnectDialog } from '@/components/sidebar/SshConnectDialog'
import { useDebounced } from '@/components/sidebar/use-debounced-answer'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'

// The New project dialog (docs/specs/projects-by-name.md, "The dialog"): a name and a folder. What is
// entered decides whether the button creates, opens or clones (lib/new-project-form).

function initialHost(requested: HostAddress | undefined): HostAddress {
  if (requested) return requested
  const active = findFolder(placeForNew() ?? '')?.hostId
  return active && getState().hosts[active]?.connection.kind === 'connected' ? active : defaultHostId()
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

export function NewProjectDialog() {
  const request = useNewProjectRequest()
  return request && <NewProject request={request} />
}

const ACTION_ICON = { create: FolderPlus, open: FolderOpen, clone: GitBranch } as const

function actionLabel(action: NewProjectAction, busy: boolean): string {
  switch (action) {
    case 'create':
      return busy ? t('Creating…') : t('Create')
    case 'open':
      return busy ? t('Opening…') : t('Open')
    case 'clone':
      return busy ? t('Cloning…') : t('Clone')
  }
}

/** A long path gives up its beginning: the folder it ends in is what is being named. */
function PathText({ path }: { path: string }) {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return (
    <span className="flex min-w-0 font-mono">
      <span className="min-w-0 truncate">{path.slice(0, cut)}</span>
      <span className="max-w-[70%] shrink-0 truncate">{path.slice(cut)}</span>
    </span>
  )
}

function NewProject({ request }: { request: NewProjectRequest }) {
  const hosts = useStore((s) => s.hosts)
  const [hostId, setHostId] = useState<HostAddress>(() => initialHost(request.hostId))
  const [distros, setDistros] = useState<string[]>([])
  /** Per host; null: the host could not say. */
  const [defaults, setDefaults] = useState<Record<HostAddress, ProjectCreationDefaults | null>>({})
  const [fields, setFields] = useState<NewProjectFields>({ name: '', folder: '', url: null })
  /** Nested repositories picked to join the project (docs/specs/multi-repo-projects.md). */
  const [pickedRepos, setPickedRepos] = useState<string[]>([])
  const [chosen, setChosen] = useState<{ on: string; account: HostingAccountRef | null } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sshOpen, setSshOpen] = useState(false)
  const nameField = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (isTauri()) void invoke<string[]>('wsl_distros').then(setDistros, () => setDistros([]))
  }, [])

  const connected = hosts[hostId]?.connection.kind === 'connected'
  const hostDefaults = defaults[hostId]
  useEffect(() => {
    if (!connected || hostDefaults !== undefined) return
    const answer = (d: ProjectCreationDefaults | null) => setDefaults((all) => ({ ...all, [hostId]: d }))
    void projectDefaults(hostId).then(answer, () => answer(null))
  }, [connected, hostId, hostDefaults])

  const pills = useMemo(() => hostPills(hosts, distros), [hosts, distros])
  const hostLabel = hosts[hostId]?.label ?? hostId
  const projectsFolder = hostDefaults?.projectsFolder ?? ''

  const entry = readEntry(fields, projectsFolder)
  const target = entry.kind === 'none' ? null : entry.path
  const url = entry.kind === 'clone' ? entry.url : null
  const found = useDebounced<FolderInspection>(connected && target ? `${hostId}\n${target}` : null, () => inspectHostFolder(hostId, target!))
  const urlRemote = useDebounced<HostingRemoteInfo | null>(connected && url ? `${hostId}\n${url}` : null, () => remoteOfUrl(hostId, url!))
  const { action, possible } = actionFor(entry, found)
  const existing = action === 'open' && found?.projectId ? hosts[hostId]?.harness?.projects.find((p) => p.id === found.projectId) : undefined
  const problem =
    'problem' in entry && entry.problem && (fields.folder.trim() || url)
      ? folderNameText(entry.problem)
      : action === 'clone' && hostDefaults?.gitAvailable === false
        ? t('Git is required to clone a repository.')
        : action === 'clone' && found?.exists
          ? t('{path} already exists.', { path: found.path })
          : null
  const canSubmit = possible && !problem && !busy && connected && hostDefaults !== undefined

  // Another host or provider has other accounts: the choice starts over at the active one.
  const remote = action === 'clone' ? (urlRemote ?? null) : action === 'open' && !existing ? (found?.remote ?? null) : null
  const remoteKey = remote ? `${hostId}|${remote.provider}|${remote.host}` : ''
  const account = chosen?.on === remoteKey ? chosen.account : null
  const guessing = action === 'clone' && urlRemote === undefined && url !== null && guessProvider(url) !== null

  function change(next: Partial<NewProjectFields>) {
    setFields((all) => ({ ...all, ...next }))
    setError(null)
  }

  /** A pasted URL is taken at once; a typed one when the field is left. */
  function pasteUrl(field: 'name' | 'folder') {
    return (event: ClipboardEvent<HTMLInputElement>) => {
      const text = event.clipboardData.getData('text').trim()
      if (!isRepositoryUrl(text)) return
      event.preventDefault()
      setFields((all) => takeUrl({ ...all, url: null, [field]: text }))
      setError(null)
    }
  }
  const leaveField = () => setFields(takeUrl)

  async function browse() {
    const picked = await pickHostFolder(hostId, t('Choose folder'), entry.kind === 'path' ? entry.path : projectsFolder)
    if (!picked) return
    setHostId(picked.hostId)
    change({ folder: picked.path, url: null })
  }

  async function open(inspected: FolderInspection | null | undefined, path: string, name: string) {
    // Already a project: it opens, and nothing about it changes.
    if (inspected?.projectId) return completeProjectAdd(hostId, () => addProjectOnHost(hostId, { path }))
    const displayName = displayNameToSend(name, lastSegment(inspected?.path ?? path))
    const repos = pickedRepos.filter((r) => inspected?.nestedRepos.includes(r))
    const extra = { ...(displayName ? { displayName } : {}), ...(repos.length ? { repos } : {}), ...(remote && account ? { hostingAccount: account } : {}) }
    // The dialog's line said a folder outside git is one; with no answer, adding asks first.
    return inspected?.kind === 'folder' ? addFolderProject(hostId, path, extra) : addPickedProject(hostId, path, extra)
  }

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      // Enter came before the host said what the folder is: go on only with what the button says.
      let inspected = found
      if (inspected === undefined && target) {
        inspected = await inspectHostFolder(hostId, target).catch(() => null)
        const now = actionFor(entry, inspected)
        if (now.action !== action || !now.possible) return
      }
      const { name, folder } = takeUrl(fields)
      const displayName = displayNameToSend(name, projectFolderName(folder))
      let startTab: string | null = null
      if (action === 'open' && target) await open(inspected, target, name)
      else if (action === 'create') startTab = await completeProjectCreate(hostId, { folder: folder.trim(), ...(displayName ? { displayName } : {}) })
      else if (url) {
        await completeProjectAdd(hostId, () =>
          cloneProjectOnHost(hostId, { url, name: projectFolderName(folder), ...(displayName ? { displayName } : {}), ...(remote && account ? { hostingAccount: account } : {}) })
        )
      }
      closeNewProjectDialog()
      // Once the dialog has let go of the focus.
      if (startTab) requestComposerFocus(startTab)
    } catch (e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }

  const enter = submitOnEnter(canSubmit, () => void submit())
  const PathIcon = problem ? XCircle : ACTION_ICON[action]
  const shownPath = (action === 'open' && found?.exists ? found.path : target) ?? projectsFolder

  return (
    <>
      <Dialog open onOpenChange={(next) => !next && !busy && closeNewProjectDialog()}>
        <DialogContent
          className="flex max-h-[calc(100vh-2rem)] min-w-0 flex-col gap-4 sm:max-w-xl [&>*]:min-w-0"
          // An interrupted clone or create would leave a half-made folder; close explicitly instead.
          onInteractOutside={(event) => busy && event.preventDefault()}
          onEscapeKeyDown={(event) => busy && event.preventDefault()}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            nameField.current?.focus()
          }}
          // Not back to what opened it: the project's tab is in front.
          onCloseAutoFocus={(event) => event.preventDefault()}
          data-new-project-dialog={action}
        >
          <DialogHeader>
            <DialogTitle>{t('Add a project')}</DialogTitle>
          </DialogHeader>

          {showHostRow(pills) && (
            <AddRepoHostRow
              pills={pills}
              hostId={hostId}
              disabled={busy}
              onSelect={(id) => {
                setHostId(id)
                setError(null)
              }}
              onConnectSsh={() => setSshOpen(true)}
            />
          )}

          <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 overflow-y-auto p-0.5">
            <Label htmlFor="new-project-name" className={fieldLabel}>
              {t('Name')}
            </Label>
            <Input
              id="new-project-name"
              ref={nameField}
              value={fields.name}
              onChange={(e) => change({ name: e.target.value })}
              onPaste={pasteUrl('name')}
              onBlur={leaveField}
              onKeyDown={enter}
              disabled={busy}
              spellCheck={false}
              autoComplete="off"
              data-new-project-name
            />
            <Label htmlFor="new-project-folder" className={fieldLabel}>
              {t('Folder')}
            </Label>
            <div className="flex min-w-0 gap-2">
              <Input
                id="new-project-folder"
                value={fields.folder}
                onChange={(e) => change({ folder: e.target.value })}
                onPaste={pasteUrl('folder')}
                onBlur={leaveField}
                onKeyDown={enter}
                className="min-w-0 flex-1 font-mono"
                disabled={busy}
                aria-required
                aria-invalid={problem || (entry.kind === 'path' && found?.exists === false) ? true : undefined}
                spellCheck={false}
                autoComplete="off"
                data-new-project-folder
              />
              {canPickOn(hostId) && (
                <Button type="button" variant="outline" size="icon" onClick={() => void browse()} disabled={busy} aria-label={t('Choose folder')} title={t('Choose folder')} data-new-project-browse>
                  <Folder className="size-4" />
                </Button>
              )}
            </div>

            <div className="col-start-2 min-w-0 space-y-1.5">
              {url && (
                <div className="flex min-h-6 min-w-0 items-center gap-1.5 text-xs" data-new-project-url>
                  <Globe className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate font-mono" title={url}>
                    {url}
                  </span>
                  {fields.url !== null && (
                    <Button type="button" variant="ghost" size="icon-xs" onClick={() => change({ url: null, folder: '' })} disabled={busy} aria-label={t('Remove')} title={t('Remove')}>
                      <X className="size-3" />
                    </Button>
                  )}
                </div>
              )}
              <p
                className={cn('flex min-h-4 min-w-0 items-center gap-1.5 text-xs', problem ? 'text-destructive' : target ? 'text-foreground' : 'text-muted-foreground')}
                title={shownPath}
                data-new-project-path
              >
                <PathIcon className="size-3.5 shrink-0" />
                {problem ? <span className="min-w-0 break-words">{problem}</span> : <PathText path={shownPath} />}
              </p>
              {existing ? (
                <p className="flex min-h-4 items-center gap-1.5 text-[11px] text-muted-foreground" data-new-project-existing>
                  <Folder className="size-3 shrink-0" />
                  <span className="min-w-0 truncate">{projectLabel({ ...existing, hostId })}</span>
                </p>
              ) : action !== 'clone' ? (
                <FolderStatusLine status={action === 'open' && target ? folderStatus(target, found) : null} hostLabel={hostLabel} />
              ) : null}
              {action === 'open' && !existing && (
                <NestedRepoChips
                  found={found?.nestedRepos ?? []}
                  picked={pickedRepos}
                  onToggle={(repo) => setPickedRepos((list) => (list.includes(repo) ? list.filter((r) => r !== repo) : [...list, repo]))}
                />
              )}
            </div>

            {(remote || guessing) && connected && (
              <>
                <Label htmlFor="new-project-account" className={fieldLabel}>
                  {t('Account')}
                </Label>
                {remote ? (
                  <HostingAccountField
                    id="new-project-account"
                    hostId={hostId}
                    remote={remote}
                    value={account}
                    onChange={(next) => setChosen({ on: remoteKey, account: next })}
                    readOnlyWhenSingle
                    disabled={busy}
                    onLoginOpened={closeNewProjectDialog}
                  />
                ) : (
                  <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-label={t('Reading accounts…')} />
                )}
              </>
            )}
          </div>

          {!connected && (
            <p className="text-[11px] text-muted-foreground" data-new-project-offline>
              {t('{host} is not connected. Pick a connected host, or connect it first.', { host: hostLabel })}
            </p>
          )}
          {error && (
            <p className="text-[11px] break-words text-destructive" role="alert" data-new-project-error>
              {error}
            </p>
          )}

          <DialogFooter className="items-center gap-2 sm:justify-between">
            <div className="flex items-center gap-3">
              <button
                type="button"
                className="text-xs text-muted-foreground transition-colors hover:text-foreground"
                data-new-project-import
                onClick={() => {
                  closeNewProjectDialog()
                  openImport({ source: 'orca', hostId })
                }}
              >
                {t('Import…')}
              </button>
              {!showHostRow(pills) && (
                <button type="button" className="text-xs text-muted-foreground transition-colors hover:text-foreground" onClick={() => setSshOpen(true)} data-new-project-other-machine>
                  {t('On another machine…')}
                </button>
              )}
            </div>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={closeNewProjectDialog} disabled={busy}>
                {t('Cancel')}
              </Button>
              <Button type="button" onClick={() => void submit()} disabled={!canSubmit} data-new-project-submit={action}>
                {busy && <Loader2 className="size-3.5 animate-spin" />}
                {actionLabel(action, busy)}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SshConnectDialog open={sshOpen} onClose={() => setSshOpen(false)} onConnecting={setHostId} />
    </>
  )
}
