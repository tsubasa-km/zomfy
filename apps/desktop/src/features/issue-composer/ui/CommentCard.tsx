import { Crop, Maximize2 } from 'lucide-react'
import { Textarea } from '@/components/ui/textarea'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { t } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import type { IssueBundleMark } from '../model/bundle'
import { draftLetter, publishedImage, type CommentEdit, type Draft } from '../model/drafts'
import { CardImage } from './CardImage'
import { draftColor } from './draft-colors'

/** One mark of the bundle: its number, the image it publishes, its comment, and the drafts it is in. */
export function CommentCard({
  mark,
  edit,
  drafts,
  onEdit
}: {
  mark: IssueBundleMark
  edit: CommentEdit
  drafts: Draft[]
  onEdit: (change: Partial<CommentEdit>) => void
}) {
  const image = publishedImage(mark, edit)
  const canSwitch = !!mark.crop && !!mark.view
  const label = edit.wholeView ? t('Crop') : t('Whole view')
  return (
    <div
      data-comment={mark.number}
      className={cn('rounded-lg border border-border bg-card p-2 transition-opacity duration-200', drafts.length === 0 && 'opacity-45')}
    >
      <div className="flex items-center gap-2">
        <span className="flex size-6 items-center justify-center rounded-full bg-foreground text-xs font-semibold text-background">{mark.number}</span>
        <div className="flex min-h-5 flex-1 flex-wrap gap-1">
          {drafts.map((d) => (
            <span
              key={d.key}
              aria-label={t('In issue {letter}', { letter: draftLetter(d.key) })}
              className={cn('flex h-5 min-w-5 items-center justify-center rounded px-1 text-[11px] font-semibold', draftColor(d.key).chip)}
            >
              {draftLetter(d.key)}
            </span>
          ))}
        </div>
        {canSwitch && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={label}
                aria-pressed={edit.wholeView}
                onClick={() => onEdit({ wholeView: !edit.wholeView })}
                className={cn(
                  'flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground',
                  edit.wholeView && 'bg-accent text-foreground'
                )}
              >
                {edit.wholeView ? <Crop className="size-3.5" /> : <Maximize2 className="size-3.5" />}
              </button>
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        )}
      </div>
      {image && <CardImage key={image} src={image} alt={t('Comment {n}', { n: mark.number })} focus={image === mark.crop ? mark.focus : undefined} />}
      <Textarea
        value={edit.text}
        aria-label={t('Comment {n}', { n: mark.number })}
        onChange={(event) => onEdit({ text: event.target.value })}
        rows={2}
        className="mt-2 min-h-12 resize-y text-sm"
      />
    </div>
  )
}
