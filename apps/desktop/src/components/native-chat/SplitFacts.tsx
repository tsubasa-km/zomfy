import { FileX2, FolderGit2, GitMerge } from 'lucide-react'
import type { SplitApprovalFacts } from '@zomfy/protocol'
import { t } from '@/i18n/i18n'

/**
 * Above a split's parts on its approval card (docs/specs/split-work.md): the branch the parts merge
 * into, and, when approving first makes the folder a git repository, that, with the files too large
 * to go into it.
 */
export function SplitFacts({ facts }: { facts: SplitApprovalFacts }) {
  const leftOut = facts.newRepository?.leftOut ?? []
  return (
    <div className="flex shrink-0 flex-col gap-1.5 text-sm" data-split-facts>
      {facts.newRepository ? (
        <div className="flex items-start gap-2 rounded-md border border-primary/40 bg-primary/5 px-2.5 py-1.5" data-split-new-repository>
          <FolderGit2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <p className="font-medium text-foreground">{t('This folder becomes a git repository')}</p>
            {leftOut.length > 0 ? (
              <p className="flex min-w-0 items-start gap-1.5 text-xs text-muted-foreground" title={t('Left out of git: over 50 MB')} data-split-left-out>
                <FileX2 className="mt-px size-3.5 shrink-0" aria-label={t('Left out of git: over 50 MB')} />
                <span className="min-w-0 font-mono break-all">{leftOut.join(', ')}</span>
              </p>
            ) : null}
          </div>
        </div>
      ) : null}
      <p className="flex min-w-0 items-center gap-1.5 text-muted-foreground" title={t('Merged into')} data-split-merge-into={facts.mergeInto}>
        <GitMerge className="size-3.5 shrink-0" aria-label={t('Merged into')} />
        <span className="truncate font-mono text-xs text-foreground">{facts.mergeInto}</span>
      </p>
    </div>
  )
}
