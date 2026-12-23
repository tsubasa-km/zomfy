import { useEffect, useState } from 'react'
import { FolderOpen, Globe, Loader2 } from 'lucide-react'
import type { FolderInspection, HostingAccountRef, HostingRemoteInfo, Project, ProjectCreationDefaults } from '@zomfy/protocol'
import { useStore } from '@/session-store'
import { addProjectOnHost, cloneProjectOnHost, inspectHostFolder, projectDefaults, remoteOfUrl } from '@/features/add-project'
import { completeProjectSetup } from '@/lib/project-add-completion'
import { folderStatus } from '@/lib/add-project-form'
import { guessProvider } from '@/lib/hosting-account-choice'
import { canPickOn, pickHostFolder } from '@/lib/host-folder-picker'
import { setUpProject, useProjectSetup, type ProjectSetup } from '@/lib/project-dialogs'
import { folderNameProblem, joinHostPath, projectFolderName, repoFolderName } from '@/lib/project-target-path'
import { HostingAccountField } from '@/components/sidebar/HostingAccountField'
import { NestedRepoChips } from '@/components/sidebar/ProjectRepos'
import { ClonePanel, OpenFolderPanel } from '@/components/sidebar/SetUpProjectPanels'
import { fieldLabel, folderNameText } from '@/components/sidebar/project-form-parts'
import { useDebounced } from '@/components/sidebar/use-debounced-answer'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { t } from '@/i18n/i18n'

// Setting a project up on another host for a thread (docs/specs/projects-across-hosts.md): that host
// only, by cloning the project's remote there or opening a folder already on it.

type SetupTab = 'clone' | 'open'

export function SetUpProjectDialog() {
  const setup = useProjectSetup()
  return setup && <SetUpProject setup={setup} />
}

function SetUpProject({ setup }: { setup: ProjectSetup }) {
  const { hostId } = setup
  const hostLabel = useStore((s) => s.hosts[hostId]?.label ?? hostId)
  const connected = useStore((s) => s.hosts[hostId]?.connection.kind === 'connected')
  const [tab, setTab] = useState<SetupTab>(setup.kind === 'git' && setup.url ? 'clone' : 'open')
  /** null: the host could not say; undefined while asking. */
  const [defaults, setDefaults] = useState<ProjectCreationDefaults | null | undefined>(undefined)
  const [path, setPath] = useState('')
  /** Nested repositories picked to join the project (docs/specs/multi-repo-projects.md). */
  const [pickedRepos, setPickedRepos] = useState<string[]>([])
  const [url, setUrl] = useState(setup.url)
  // null: the host's Projects folder, and the repository's name.
  const [typedParent, setTypedParent] = useState<string | null>(null)
  const [typedName, setTypedName] = useState<string | null>(null)
  const [account, setAccount] = useState<HostingAccountRef | null>(setup.account ?? null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (connected) void projectDefaults(hostId).then(setDefaults, () => setDefaults(null))
  }, [connected, hostId])

  const parent = typedParent ?? defaults?.projectsFolder ?? ''
  const gitMissing = defaults?.gitAvailable === false
  const inspection = useDebounced<FolderInspection>(connected && tab === 'open' && path.trim() ? path.trim() : null, () => inspectHostFolder(hostId, path.trim()))
  const urlRemote = useDebounced<HostingRemoteInfo | null>(connected && tab === 'clone' && url.trim() ? url.trim() : null, () => remoteOfUrl(hostId, url.trim()))
  // The clone's folder: the repository's name until edited, checked here and then on the host.
  const name = typedName ?? (url.trim() ? repoFolderName(url) : '')
  const nameIssue = url.trim() ? folderNameProblem(name) : null
  const folder = nameIssue ? '' : projectFolderName(name)
  const target = folder && parent.trim() ? joinHostPath(parent, folder) : parent.trim()
  const targetCheck = useDebounced<FolderInspection>(connected && tab === 'clone' && folder && parent.trim() ? target : null, () => inspectHostFolder(hostId, target))
  const remote = (tab === 'open' ? inspection?.remote : urlRemote) ?? null
  const remoteKey = remote ? `${remote.provider}|${remote.host}` : ''
  // Another provider has other accounts: the choice starts over at the project's own.
  useEffect(() => setAccount(setup.account ?? null), [remoteKey, setup.account])

  const picker = canPickOn(hostId)
  const canOpen = !!path.trim() && !busy && connected && inspection?.exists !== false
  const canClone = !!url.trim() && !!folder && !targetCheck?.exists && !!parent.trim() && !busy && connected && !gitMissing
  const canSubmit = tab === 'open' ? canOpen : canClone
  const hosting = remote && account ? { hostingAccount: account } : {}

  const open = () => {
    const repos = pickedRepos.filter((r) => inspection?.nestedRepos.includes(r))
    // A folder outside git joins a folder project, or when the line under the field has said what it is.
    const requireGit = setup.kind === 'git' && inspection?.kind !== 'folder'
    return addProjectOnHost(hostId, { path: path.trim(), requireGit, ...(repos.length ? { repos } : {}), ...hosting })
  }
  const clone = () => cloneProjectOnHost(hostId, { url: url.trim(), parentPath: parent.trim(), ...(typedName !== null ? { name: folder } : {}), ...hosting })

  async function run(add: () => Promise<Project>) {
    setBusy(true)
    setError(null)
    try {
      await completeProjectSetup(setup, add)
      setUpProject(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }
  const submit = () => void run(tab === 'open' ? open : clone)

  async function pick(title: string, near: string, onPicked: (path: string) => void) {
    const picked = await pickHostFolder(hostId, title, near)
    if (!picked) return
    // The project is being set up on this host: a folder of another one is no answer.
    if (picked.hostId !== hostId) return setError(t('Pick a folder on {host}.', { host: hostLabel }))
    setError(null)
    onPicked(picked.path)
  }

  const typed =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value)
      setError(null)
    }

  // Provider guessed from the URL until the host answers, so the field does not jump in late.
  const guessing = tab === 'clone' && urlRemote === undefined && !!url.trim() && guessProvider(url) !== null
  const accountField =
    remote && connected ? (
      <div className="space-y-1.5" data-add-repo-account>
        <Label htmlFor="add-repo-account" className={fieldLabel}>
          {t('Account')}
        </Label>
        <HostingAccountField
          id="add-repo-account"
          hostId={hostId}
          remote={remote}
          value={account}
          onChange={setAccount}
          readOnlyWhenSingle
          disabled={busy}
          onLoginOpened={() => setUpProject(null)}
        />
      </div>
    ) : guessing ? (
      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        {t('Looking up the accounts for this host…')}
      </p>
    ) : null

  return (
    <Dialog open onOpenChange={(next) => !next && !busy && setUpProject(null)}>
      <DialogContent
        className="flex max-h-[calc(100vh-2rem)] min-w-0 flex-col gap-4 sm:max-w-xl [&>*]:min-w-0"
        // An interrupted clone would leave a half-made folder; close explicitly instead.
        onInteractOutside={(event) => busy && event.preventDefault()}
        onEscapeKeyDown={(event) => busy && event.preventDefault()}
        // The tab's first field takes focus, not the tab strip, so typing starts right away.
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          const content = event.currentTarget as HTMLElement | null
          requestAnimationFrame(() => content?.querySelector<HTMLInputElement>('[data-add-repo-field]')?.focus())
        }}
        data-set-up-project-dialog={tab}
      >
        <DialogHeader>
          <DialogTitle>{t('Set up {project} on {host}', { project: setup.project.name, host: hostLabel })}</DialogTitle>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(v) => typed(setTab)(v as SetupTab)} className="min-h-0 gap-4 overflow-y-auto px-0.5">
          {setup.kind === 'git' && (
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="clone" disabled={busy} data-add-repo-tab="clone">
                <Globe />
                {t('Clone')}
              </TabsTrigger>
              <TabsTrigger value="open" disabled={busy} data-add-repo-tab="open">
                <FolderOpen />
                {t('Open folder')}
              </TabsTrigger>
            </TabsList>
          )}
          <TabsContent value="open">
            <OpenFolderPanel
              path={path}
              status={folderStatus(path, path.trim() ? inspection : null)}
              hostLabel={hostLabel}
              busy={busy}
              canSubmit={canOpen}
              onPathChange={typed(setPath)}
              onPick={picker ? () => void pick(t('Choose folder'), path.trim() || parent, setPath) : undefined}
              onSubmit={submit}
              nested={
                <NestedRepoChips
                  found={inspection?.nestedRepos ?? []}
                  picked={pickedRepos}
                  onToggle={(repo) => setPickedRepos((list) => (list.includes(repo) ? list.filter((r) => r !== repo) : [...list, repo]))}
                />
              }
              account={accountField}
            />
          </TabsContent>
          <TabsContent value="clone">
            <ClonePanel
              url={url}
              folderName={name}
              folderProblem={nameIssue ? folderNameText(nameIssue) : null}
              folderNote={folder && folder !== name.trim() ? folder : null}
              targetProblem={targetCheck?.exists ? t('{path} already exists.', { path: target }) : null}
              onFolderNameChange={typed(setTypedName)}
              parent={parent}
              target={target}
              busy={busy}
              canSubmit={canClone}
              gitMissing={gitMissing}
              typedParent={!picker}
              onUrlChange={typed(setUrl)}
              onParentChange={typed(setTypedParent)}
              onPickParent={picker ? () => void pick(t('Choose the parent folder'), parent, setTypedParent) : undefined}
              onSubmit={submit}
              account={accountField}
            />
          </TabsContent>
        </Tabs>

        {!connected && (
          <p className="text-[11px] text-muted-foreground" data-add-repo-offline>
            {t('{host} is not connected. Pick a connected host, or connect it first.', { host: hostLabel })}
          </p>
        )}
        {error && (
          <p className="text-[11px] break-words text-destructive" role="alert" data-add-repo-error>
            {error}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setUpProject(null)} disabled={busy}>
            {t('Cancel')}
          </Button>
          <Button type="button" onClick={submit} disabled={!canSubmit} data-add-repo-submit>
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {tab === 'clone' ? (busy ? t('Cloning…') : t('Clone')) : busy ? t('Opening…') : t('Open')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
