import { t } from '@/i18n/i18n'

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6, 7]

/** Rows of the shape the skills list will have, while a host is scanned. */
export function SkillsListSkeleton() {
  return (
    <div>
      <p className="px-2 py-2 text-xs text-muted-foreground" role="status" aria-live="polite">
        {t('Scanning skills')}
      </p>
      {SKELETON_ROWS.map((row) => (
        <div key={row} className="flex items-start gap-3 border-b border-border/50 px-2 py-2.5">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3.5 w-48 animate-pulse rounded bg-muted/70" />
            <div className="h-3 w-full max-w-lg animate-pulse rounded bg-muted/50" />
          </div>
        </div>
      ))}
    </div>
  )
}
