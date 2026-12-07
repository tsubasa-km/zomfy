import { AlertCircle, ExternalLink, Loader2, X } from 'lucide-react'
import type { GithubIssueEnvironmentLine } from '@zomfy/protocol'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { t } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import type { IssueBundleMark } from '../model/bundle'
import { draftLetter, needsTitle, publishedImage, type CommentEdit, type Draft } from '../model/drafts'
import { draftColor } from './draft-colors'

/** One issue to be: its title, the template's sections, its comments and the part the composer writes. */
export function DraftCard({
  draft,
  marks,
  edits,
  sections,
  titlePrefix,
  environment,
  removable,
  onChange,
  onToggle,
  onRemove
}: {
  draft: Draft
  marks: IssueBundleMark[]
  edits: Record<number, CommentEdit>
  sections: string[]
  titlePrefix: string
  environment: GithubIssueEnvironmentLine[]
  removable: boolean
  onChange: (change: Partial<Draft>) => void
  onToggle: (comment: number) => void
  onRemove: () => void
}) {
  const color = draftColor(draft.key)
  const letter = draftLetter(draft.key)
  const { status } = draft
  const busy = status.kind === 'creating'
  const made = status.kind === 'made' ? status : null
  const failed = status.kind === 'failed' ? status : null
  return (
    <section
      data-draft={letter}
      data-status={status.kind}
      className={cn(
        'rounded-lg border bg-card p-4 transition-colors duration-200',
        made ? 'border-emerald-600/70 bg-emerald-500/5' : failed ? 'border-destructive' : 'border-border',
        busy && `ring-2 ${color.ring}`
      )}
    >
      <div className="flex items-center gap-3">
        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-md text-sm font-semibold', color.chip)}>{letter}</span>
        {made ? (
          <a href={made.url} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1 items-center gap-2 hover:underline">
            <span className="text-base font-semibold text-emerald-700 dark:text-emerald-400">#{made.number}</span>
            <span className="truncate">{titlePrefix + draft.title}</span>
            <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
          </a>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-1">
            {titlePrefix && <span className="shrink-0 text-sm text-muted-foreground">{titlePrefix}</span>}
            <Input
              value={draft.title}
              disabled={busy}
              placeholder={t('Title')}
              aria-label={t('Title')}
              aria-invalid={needsTitle(draft)}
              onChange={(e) => onChange({ title: e.target.value })}
              className="h-8 font-medium aria-invalid:border-destructive aria-invalid:placeholder:text-destructive/70"
            />
          </div>
        )}
        {busy ? (
          <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-label={t('Creating')} />
        ) : (
          !made &&
          removable && (
            <Tooltip>
              <TooltipTrigger asChild>
                <button type="button" aria-label={t('Remove issue')} onClick={onRemove} className="flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
                  <X className="size-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent>{t('Remove issue')}</TooltipContent>
            </Tooltip>
          )
        )}
      </div>
      {failed && (
        <p role="alert" className="mt-2 flex items-start gap-1.5 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 break-words">{failed.error}</span>
        </p>
      )}
      {!made && (
        <>
          {sections.map((heading) => (
            <label key={heading} className="mt-3 block">
              <span className="text-xs font-medium text-muted-foreground">{heading}</span>
              <Textarea
                value={draft.sections[heading] ?? ''}
                disabled={busy}
                rows={2}
                onChange={(e) => onChange({ sections: { ...draft.sections, [heading]: e.target.value } })}
                className="mt-1 min-h-12 resize-y text-sm"
              />
            </label>
          ))}
          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label={t('Comments')}>
            {marks.map((mark) => {
              const pressed = draft.comments.includes(mark.number)
              return (
                <button
                  key={mark.number}
                  type="button"
                  aria-pressed={pressed}
                  aria-label={t('Comment {n}', { n: mark.number })}
                  disabled={busy}
                  onClick={() => onToggle(mark.number)}
                  className={cn(
                    'flex size-7 items-center justify-center rounded-full border text-xs font-semibold transition-colors',
                    pressed ? color.pressed : 'border-border text-muted-foreground hover:border-foreground/40 hover:text-foreground'
                  )}
                >
                  {mark.number}
                </button>
              )
            })}
          </div>
          <GeneratedPreview marks={marks.filter((m) => draft.comments.includes(m.number))} edits={edits} environment={environment} />
        </>
      )}
    </section>
  )
}

/** The two sections the composer writes, as the issue will show them: images at their own size. */
function GeneratedPreview({ marks, edits, environment }: { marks: IssueBundleMark[]; edits: Record<number, CommentEdit>; environment: GithubIssueEnvironmentLine[] }) {
  return (
    <div className="mt-3 space-y-3 rounded-md bg-muted/50 p-3 text-sm">
      {marks.length > 0 && (
        <div className="space-y-3">
          <h4 className="font-semibold">Screenshots and comments</h4>
          {marks.map((mark) => {
            const image = publishedImage(mark, edits[mark.number])
            const text = edits[mark.number]?.text ?? mark.comment
            return (
              <div key={mark.number} className="space-y-1.5">
                <div className="font-semibold">{mark.number}</div>
                {image && <img src={image} alt={t('Comment {n}', { n: mark.number })} className="block h-auto max-w-full rounded border border-border" />}
                {text.trim() && <p className="whitespace-pre-wrap">{text}</p>}
              </div>
            )
          })}
        </div>
      )}
      <div>
        <h4 className="font-semibold">Environment</h4>
        <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
          {environment.map((line) => (
            <li key={line.label}>
              <span className="font-medium text-foreground">{line.label}</span> {line.value}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
