import type { KeyboardEvent } from 'react'
import { AlertTriangle, FolderGit2, GitBranch, Loader2, XCircle } from 'lucide-react'
import type { FolderStatus } from '@/lib/add-project-form'
import type { FolderNameProblem } from '@/lib/project-target-path'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'

// What the New project and Set up dialogs, and publishing, share.

export const fieldLabel = 'text-xs font-medium text-muted-foreground'

export function submitOnEnter(canSubmit: boolean, submit: () => void) {
  return (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (canSubmit) submit()
  }
}

export function folderNameText(problem: FolderNameProblem): string {
  switch (problem) {
    case 'empty':
      return t('Enter a folder name.')
    case 'separator':
      return t('A folder name cannot hold / or \\.')
    case 'character':
      return t('A folder name cannot hold < > : " | ? * or control characters.')
    case 'trailing':
      return t('A folder name cannot end in a dot.')
    case 'dots':
      return t('Pick a name other than . or ..')
    case 'reserved':
      return t('Windows reserves this name; pick another.')
  }
}

const STATUS_ICON = {
  checking: Loader2,
  'git-remote': FolderGit2,
  'git-other-remote': GitBranch,
  'git-no-remote': GitBranch,
  folder: AlertTriangle,
  missing: XCircle
} as const

function statusText(status: FolderStatus, hostLabel: string): string {
  switch (status.kind) {
    case 'checking':
      return t('Checking…')
    case 'git-remote':
      return t('Git repository · {remote}', { remote: status.remote })
    case 'git-other-remote':
      return t('Git repository whose remote is not GitHub or GitLab')
    case 'git-no-remote':
      return t('Git repository with no remote')
    case 'folder':
      return t('Not a Git repository: it opens as a folder, without worktrees')
    case 'missing':
      return t('No folder at this path on {host}', { host: hostLabel })
  }
}

/** What the folder to open is; keeps its height with nothing to say. */
export function FolderStatusLine({ status, hostLabel }: { status: FolderStatus | null; hostLabel: string }) {
  const Icon = status ? STATUS_ICON[status.kind] : null
  return (
    <p
      className={cn(
        'flex min-h-4 items-center gap-1.5 text-[11px]',
        status?.tone === 'error' ? 'text-destructive' : status?.tone === 'warning' ? 'text-amber-600 dark:text-amber-400' : 'text-muted-foreground'
      )}
      data-add-repo-status={status?.kind ?? 'none'}
    >
      {Icon && status ? (
        <>
          <Icon className={cn('size-3 shrink-0', status.kind === 'checking' && 'animate-spin')} />
          <span className="min-w-0 truncate">{statusText(status, hostLabel)}</span>
        </>
      ) : null}
    </p>
  )
}
