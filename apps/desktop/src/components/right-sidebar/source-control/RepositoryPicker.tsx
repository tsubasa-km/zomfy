import { ChevronDown, FolderGit2 } from 'lucide-react'
import type { GitRepository } from '@zomfy/protocol'
import { allWorkspaces, useStore } from '@/session-store'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'

// Source control's repository picker (SourceControl.tsx): which of the workspace's repositories it shows.

export function RepositoryPicker({
  workspaceId,
  repositories,
  repo,
  onChoose
}: {
  workspaceId: string
  repositories: GitRepository[]
  repo: string
  onChoose: (path: string) => void
}) {
  const workspaceName = useStore((s) => allWorkspaces(s).find((w) => w.id === workspaceId)?.name ?? '')
  const label = (path: string) => path || workspaceName
  const current = repositories.find((r) => r.path === repo)
  return (
    <div className="flex h-8 shrink-0 items-center border-b border-border px-1.5" data-source-control-repos>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" className="flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs hover:bg-accent/60" title={t('Repository')}>
            <FolderGit2 className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate font-medium">{label(repo)}</span>
            {current?.branch && <span className="truncate text-muted-foreground">{current.branch}</span>}
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          {repositories.map((r) => (
            <DropdownMenuItem key={r.path} onSelect={() => onChoose(r.path)} data-source-control-repo={r.path}>
              <span className={cn('min-w-0 flex-1 truncate', r.path === repo && 'font-medium')}>{label(r.path)}</span>
              {r.branch && <span className="max-w-24 shrink-0 truncate text-[11px] text-muted-foreground">{r.branch}</span>}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
