import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { Folder } from 'lucide-react'
import type { FolderStatus } from '@/lib/add-project-form'
import { FolderStatusLine, fieldLabel, submitOnEnter } from '@/components/sidebar/project-form-parts'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'

// The two tabs of the set-up dialog (docs/specs/projects-across-hosts.md), as fields only:
// SetUpProjectDialog holds the state and runs them.

const hint = 'text-[11px] text-muted-foreground'

function PathInput({
  id,
  value,
  placeholder,
  busy,
  autoFocus,
  onChange,
  onPick,
  onEnter,
  data
}: {
  id: string
  value: string
  placeholder: string
  busy: boolean
  autoFocus?: boolean
  onChange: (value: string) => void
  /** Absent where no folder picker reaches the host (SSH, remote hosts). */
  onPick?: () => void
  onEnter: (event: KeyboardEvent<HTMLInputElement>) => void
  data?: string
}) {
  return (
    <div className="flex gap-2">
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onEnter}
        placeholder={placeholder}
        className="min-w-0 flex-1 font-mono text-xs placeholder:font-sans"
        disabled={busy}
        autoFocus={autoFocus}
        spellCheck={false}
        autoComplete="off"
        data-add-repo-field={data}
      />
      {onPick ? (
        <Button type="button" variant="outline" onClick={onPick} disabled={busy} data-add-repo-browse>
          <Folder className="size-3.5" />
          {t('Browse…')}
        </Button>
      ) : null}
    </div>
  )
}

export function OpenFolderPanel({
  path,
  status,
  hostLabel,
  busy,
  canSubmit,
  onPathChange,
  onPick,
  onSubmit,
  account,
  nested
}: {
  /** Nested git repositories found in the folder, to include as the project's repositories. */
  nested?: ReactNode
  path: string
  status: FolderStatus | null
  hostLabel: string
  busy: boolean
  canSubmit: boolean
  onPathChange: (value: string) => void
  onPick?: () => void
  onSubmit: () => void
  /** The account field, when the folder's remote is GitHub or GitLab. */
  account: ReactNode
}) {
  return (
    <div className="space-y-4" data-add-repo-panel="open">
      <div className="space-y-1.5">
        <Label htmlFor="add-repo-folder" className={fieldLabel}>
          {t('Folder')}
        </Label>
        <PathInput
          id="add-repo-folder"
          value={path}
          placeholder={onPick ? t('A Git repository or any folder') : t('Path on {host}, e.g. ~/src/project', { host: hostLabel })}
          busy={busy}
          autoFocus
          onChange={onPathChange}
          onPick={onPick}
          onEnter={submitOnEnter(canSubmit, onSubmit)}
          data="path"
        />
        <FolderStatusLine status={status} hostLabel={hostLabel} />
        {nested}
      </div>
      {account}
    </div>
  )
}

/** "Clone into <target>" with Change, which reveals the parent folder (Orca's create location). */
function LocationSummary({
  id,
  label,
  target,
  parent,
  busy,
  startOpen,
  onParentChange,
  onPick,
  onEnter,
  problem
}: {
  id: string
  label: string
  target: string
  parent: string
  busy: boolean
  startOpen: boolean
  onParentChange: (value: string) => void
  onPick?: () => void
  onEnter: (event: KeyboardEvent<HTMLInputElement>) => void
  /** Why nothing can be made at the target (it already exists), shown under it. */
  problem?: string | null
}) {
  const [open, setOpen] = useState(startOpen)
  return (
    <div className="space-y-1.5" data-add-repo-location>
      <div className="flex items-center justify-between gap-2">
        <span className={fieldLabel}>{label}</span>
        {!open && (
          <Button type="button" variant="link" size="sm" className="h-auto px-0 text-xs" onClick={() => setOpen(true)} disabled={busy} data-add-repo-change-location>
            {t('Change')}
          </Button>
        )}
      </div>
      {open ? (
        <PathInput id={id} value={parent} placeholder="~/src" busy={busy} onChange={onParentChange} onPick={onPick} onEnter={onEnter} data="parent" />
      ) : null}
      <p
        className={cn(
          'truncate rounded-md border bg-muted/30 px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground',
          problem ? 'border-destructive/60' : 'border-border/70'
        )}
        title={target}
        data-add-repo-target
      >
        {target || t('Choose a parent folder')}
      </p>
      {problem && (
        <p className="text-[11px] break-words text-destructive" data-add-repo-target-problem>
          {problem}
        </p>
      )}
    </div>
  )
}

export function ClonePanel({
  url,
  folderName,
  folderProblem,
  folderNote,
  targetProblem,
  parent,
  target,
  busy,
  canSubmit,
  gitMissing,
  typedParent,
  onUrlChange,
  onFolderNameChange,
  onParentChange,
  onPickParent,
  onSubmit,
  account
}: {
  url: string
  /** The folder the clone makes, as typed; the repository's name until edited. */
  folderName: string
  /** Why that name cannot be a folder, if it cannot. */
  folderProblem: string | null
  /** The folder really made, when the daemon's name rule changes what was typed. */
  folderNote: string | null
  /** Why the target cannot be cloned into (it already exists). */
  targetProblem: string | null
  parent: string
  target: string
  busy: boolean
  canSubmit: boolean
  gitMissing: boolean
  typedParent: boolean
  onUrlChange: (value: string) => void
  onFolderNameChange: (value: string) => void
  onParentChange: (value: string) => void
  onPickParent?: () => void
  onSubmit: () => void
  account: ReactNode
}) {
  const enter = submitOnEnter(canSubmit, onSubmit)
  return (
    <div className="space-y-4" data-add-repo-panel="clone">
      <div className="space-y-1.5">
        <Label htmlFor="add-repo-url" className={fieldLabel}>
          {t('Repository URL')}
        </Label>
        <Input
          id="add-repo-url"
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
          onKeyDown={enter}
          placeholder="https://github.com/owner/repo.git"
          className="font-mono text-xs placeholder:font-sans"
          disabled={busy}
          autoFocus
          spellCheck={false}
          autoComplete="off"
          data-add-repo-field="url"
        />
      </div>
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor="add-repo-clone-name" className={fieldLabel}>
          {t('Folder name')}
        </Label>
        <Input
          id="add-repo-clone-name"
          value={folderName}
          onChange={(e) => onFolderNameChange(e.target.value)}
          onKeyDown={enter}
          placeholder={t('From the repository URL')}
          className="font-mono text-xs placeholder:font-sans"
          disabled={busy}
          aria-invalid={folderProblem ? true : undefined}
          spellCheck={false}
          autoComplete="off"
          data-add-repo-clone-name
        />
        {folderProblem || folderNote ? (
          <p className={cn(hint, 'flex min-w-0 items-center gap-1', folderProblem && 'text-destructive')} data-add-repo-clone-name-hint>
            {folderProblem ?? (
              <>
                <Folder className="size-3 shrink-0" aria-label={t('Folder name')} />
                <span className="min-w-0 truncate font-mono">{folderNote}</span>
              </>
            )}
          </p>
        ) : null}
      </div>
      {account}
      <LocationSummary
        id="add-repo-clone-parent"
        label={t('Clone into')}
        target={target}
        parent={parent}
        busy={busy}
        startOpen={typedParent && !parent}
        onParentChange={onParentChange}
        onPick={onPickParent}
        onEnter={enter}
        problem={targetProblem}
      />
      {gitMissing && <p className="text-[11px] text-destructive">{t('Git is required to clone a repository.')}</p>}
    </div>
  )
}
