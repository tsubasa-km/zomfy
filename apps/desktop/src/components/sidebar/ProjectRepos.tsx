import { useState } from 'react'
import { Check, Folder, FolderGit2, Home, Plus, X } from 'lucide-react'
import type { ProjectRepo } from '@zomfy/protocol'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { t } from '@/i18n/i18n'

// docs/specs/multi-repo-projects.md: a project's repositories as rows, the start one marked with a
// filled home; nested repositories found on disk and not yet added sit below as dashed rows.

/** Nested repositories as chips: dashed until picked, solid with a check once included (Add a project). */
export function NestedRepoChips({ found, picked, onToggle }: { found: string[]; picked: string[]; onToggle: (path: string) => void }) {
  if (found.length === 0) return null
  return (
    <div className="flex flex-wrap gap-1.5" data-nested-repos>
      {found.map((path) => {
        const on = picked.includes(path)
        return (
          <button
            key={path}
            type="button"
            aria-pressed={on}
            title={on ? t('Included in the project') : t('Include in the project')}
            onClick={() => onToggle(path)}
            className={cn(
              'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] transition-colors',
              on ? 'border-primary/60 bg-primary/10 text-foreground' : 'border-dashed border-border text-muted-foreground hover:border-primary/50 hover:text-foreground'
            )}
            data-nested-repo={path}
            data-picked={on}
          >
            {on ? <Check className="size-3" aria-hidden="true" /> : <Plus className="size-3" aria-hidden="true" />}
            <FolderGit2 className="size-3" aria-hidden="true" />
            {path}
          </button>
        )
      })}
    </div>
  )
}

export function ProjectReposField({
  projectName,
  ownKind,
  repos,
  startRepo,
  found,
  onChange
}: {
  projectName: string
  ownKind: ProjectRepo['kind']
  repos: ProjectRepo[]
  startRepo: string
  /** Nested git repositories under the project's folder. */
  found: string[]
  onChange: (repos: ProjectRepo[], startRepo: string) => void
}) {
  const [adding, setAdding] = useState('')
  const offered = found.filter((path) => !repos.some((r) => r.path === path))
  const add = (path: string) => {
    const clean = path.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '')
    if (!clean || clean === '.' || repos.some((r) => r.path === clean)) return
    onChange([...repos, { path: clean, kind: 'git' }], startRepo)
    setAdding('')
  }
  const rows: { path: string; kind: ProjectRepo['kind']; setup?: string; own: boolean }[] = [
    { path: '.', kind: ownKind, own: true },
    ...repos.map((r) => ({ ...r, own: false }))
  ]
  return (
    <div className="space-y-1" data-project-repos>
      {rows.map((row) => {
        const start = row.path === startRepo
        const Icon = row.kind === 'git' ? FolderGit2 : Folder
        return (
          <div key={row.path} className="flex items-center gap-2 rounded-md border border-border/60 px-2 py-1" data-project-repo={row.path} data-start={start}>
            <button
              type="button"
              aria-pressed={start}
              aria-label={start ? t('New threads start here') : t('Start new threads here')}
              title={start ? t('New threads start here') : t('Start new threads here')}
              disabled={row.kind !== 'git'}
              onClick={() => onChange(repos, row.path)}
              className={cn(
                'grid size-6 shrink-0 place-items-center rounded transition-colors disabled:opacity-30',
                start ? 'text-primary' : 'text-muted-foreground/50 hover:text-foreground'
              )}
              data-project-repo-start
            >
              <Home className={cn('size-3.5', start && 'fill-current')} />
            </button>
            <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-label={row.kind === 'git' ? 'Git' : t('Folder')} />
            <span className={cn('min-w-0 truncate font-mono text-xs', row.own && 'font-sans font-medium')}>{row.own ? projectName : row.path}</span>
            {!row.own && (
              <>
                <Input
                  value={row.setup ?? ''}
                  placeholder={t('Setup command')}
                  aria-label={t('Setup command for {repo}', { repo: row.path })}
                  onChange={(e) => onChange(repos.map((r) => (r.path === row.path ? { ...r, setup: e.target.value } : r)), startRepo)}
                  className="ml-auto h-7 max-w-[55%] font-mono text-[11px]"
                  data-project-repo-setup
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-6 shrink-0"
                  aria-label={t('Remove {repo}', { repo: row.path })}
                  title={t('Remove {repo}', { repo: row.path })}
                  onClick={() => onChange(repos.filter((r) => r.path !== row.path), startRepo === row.path ? '.' : startRepo)}
                  data-project-repo-remove
                >
                  <X className="size-3.5" />
                </Button>
              </>
            )}
          </div>
        )
      })}
      {offered.map((path) => (
        <button
          key={path}
          type="button"
          onClick={() => add(path)}
          title={t('Include in the project')}
          className="flex w-full items-center gap-2 rounded-md border border-dashed border-border px-2 py-1 text-left text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
          data-project-repo-found={path}
        >
          <span className="grid size-6 shrink-0 place-items-center">
            <Plus className="size-3.5" aria-hidden="true" />
          </span>
          <FolderGit2 className="size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate font-mono text-xs">{path}</span>
        </button>
      ))}
      <div className="flex gap-2 pt-0.5">
        <Input
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              add(adding)
            }
          }}
          placeholder="../other-repo"
          aria-label={t('Repository path, relative to the project folder')}
          className="h-7 font-mono text-[11px]"
          data-project-repo-add-path
        />
        <Button type="button" variant="outline" size="sm" className="h-7" disabled={!adding.trim()} onClick={() => add(adding)} data-project-repo-add>
          <Plus className="size-3.5" />
          {t('Add')}
        </Button>
      </div>
    </div>
  )
}
