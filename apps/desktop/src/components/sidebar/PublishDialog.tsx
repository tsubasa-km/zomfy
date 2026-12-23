import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import type { HostingAccount, Project, PublishRepoParams } from '@zomfy/protocol'
import { allFolders, type HostedProject } from '@/session-store'
import { publishProject } from '@/features/add-project'
import { publishAccounts } from '@/lib/add-project-form'
import { accountValue } from '@/lib/hosting-account-choice'
import { useHostAccounts } from '@/lib/hosting-accounts'
import { openPublishDialog, usePublishRequest } from '@/lib/project-dialogs'
import { folderName } from '@/lib/thread-import'
import { loadReview } from '@/stores/hosting-store'
import { HostingAccountField } from '@/components/sidebar/HostingAccountField'
import { submitOnEnter } from '@/components/sidebar/project-form-parts'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { t } from '@/i18n/i18n'

// Publishing a git project with no remote (docs/specs/projects-by-name.md): the account, owner and
// visibility, asked from Project Settings and the Checks panel.

const fieldLabel = 'text-xs font-medium text-muted-foreground'

/** The one the Checks panel asks for (lib/project-dialogs), mounted with the other project dialogs. */
export function RequestedPublishDialog() {
  const project = usePublishRequest()
  return project && <PublishDialog project={project} onClose={() => openPublishDialog(null)} />
}

export function PublishDialog({ project, onClose, onPublished }: { project: HostedProject; onClose: () => void; onPublished?: (project: Project) => void }) {
  const { accounts, reload } = useHostAccounts(project.hostId)
  const usable = publishAccounts(accounts)
  const [picked, setPicked] = useState<HostingAccount | null>(null)
  const [owner, setOwner] = useState('')
  const [visibility, setVisibility] = useState<PublishRepoParams['visibility']>('private')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const account = usable.find((a) => picked && accountValue(a) === accountValue(picked)) ?? usable[0] ?? null
  const none = accounts !== null && usable.length === 0

  // A sign-in finished in the terminal since the accounts were read shows now.
  useEffect(() => {
    if (none) void reload()
    // Once, as the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function publish() {
    if (!account) return
    setBusy(true)
    setError(null)
    try {
      const { provider, host, login } = account
      const published = await publishProject(project.hostId, { projectId: project.id, account: { provider, host, login }, ...(owner.trim() ? { owner: owner.trim() } : {}), visibility })
      // What the Checks panel last said of the project's folders ("no remote") is over.
      for (const folder of allFolders()) if (folder.hostId === project.hostId && folder.projectId === project.id) void loadReview(folder.id, true)
      toast.success(t('Published to GitHub'), { description: `${owner.trim() || login}/${folderName(project.path)}` })
      onPublished?.(published)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setBusy(false)
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg" data-publish-dialog>
        <DialogHeader>
          <DialogTitle>{t('Publish to GitHub')}</DialogTitle>
        </DialogHeader>
        {account ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="publish-account" className={fieldLabel}>
                {t('Account')}
              </Label>
              <Select value={accountValue(account)} disabled={busy} onValueChange={(value) => setPicked(usable.find((a) => accountValue(a) === value) ?? null)}>
                <SelectTrigger id="publish-account" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {usable.map((a) => (
                    <SelectItem key={accountValue(a)} value={accountValue(a)}>
                      {a.host === 'github.com' ? a.login : `${a.login} · ${a.host}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="publish-owner" className={fieldLabel}>
                {t('Owner')}
              </Label>
              <Input
                id="publish-owner"
                value={owner}
                onChange={(e) => {
                  setOwner(e.target.value)
                  setError(null)
                }}
                onKeyDown={submitOnEnter(!busy, () => void publish())}
                placeholder={account.login}
                disabled={busy}
                spellCheck={false}
                autoComplete="off"
              />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="publish-visibility" className={fieldLabel}>
                {t('Visibility')}
              </Label>
              <Select value={visibility} disabled={busy} onValueChange={(v) => setVisibility(v === 'public' ? 'public' : 'private')}>
                <SelectTrigger id="publish-visibility" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="private">{t('Private')}</SelectItem>
                  <SelectItem value="public">{t('Public')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        ) : (
          <HostingAccountField
            id="publish-sign-in"
            hostId={project.hostId}
            remote={{ provider: 'github', host: 'github.com', repo: '' }}
            value={null}
            onChange={() => undefined}
            onLoginOpened={onClose}
            readOnlyWhenSingle
          />
        )}
        {error && (
          <p className="text-[11px] break-words whitespace-pre-line text-destructive" role="alert" data-publish-error>
            {error}
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            {t('Cancel')}
          </Button>
          <Button type="button" onClick={() => void publish()} disabled={busy || !account} data-publish-submit>
            {busy && <Loader2 className="size-3.5 animate-spin" />}
            {t('Publish')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
