import { useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { t } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { MIN_DOCKED_CARD_HEIGHT, setDockedCardHeight, useDockedCardHeight } from '@/stores/docked-card-store'

// The card docked above the composer while the agent waits for the person (docs/specs/question-card-size.md):
// its top edge drags, and it folds to one line. Folded, its content stays mounted, so answers are kept.

/** A glowing card keeps its own background under the glow's border. */
const GLOW_SURFACE = { '--composer-glow-surface': 'var(--card)' } as React.CSSProperties
const FOLDED_GLOW_SURFACE = { '--composer-glow-surface': 'color-mix(in srgb, var(--agent-question) 14%, var(--card))' } as React.CSSProperties
const KEY_STEP = 32

export function DockedCard({
  label,
  kind,
  glowing,
  header,
  folded: foldedLine,
  children
}: {
  /** The card's accessible name. */
  label: string
  kind: 'question' | 'approval'
  /** The card's `data-waiting-glow` (useWaitingGlow). */
  glowing: string | undefined
  header: ReactNode
  /** The one line shown folded; left out for a card too small to resize or fold. */
  folded?: ReactNode
  children: ReactNode
}) {
  const [isFolded, setFolded] = useState(false)
  const [dragged, setDragged] = useState<number | null>(null)
  const saved = useDockedCardHeight()
  const root = useRef<HTMLDivElement>(null)
  const drag = useRef<{ y: number; height: number } | null>(null)
  const tall = foldedLine !== undefined
  const limit = dragged ?? saved
  const measure = () => root.current?.offsetHeight ?? 0
  const endDrag = () => {
    if (!drag.current) return
    drag.current = null
    // What it got, which its content and the chat's strip limit, not how far the pointer went.
    if (dragged !== null) setDockedCardHeight(measure())
    setDragged(null)
  }
  return (
    <div
      ref={root}
      className={cn('relative flex min-h-0 flex-col overflow-hidden bg-chat-canvas', isFolded && 'shrink-0', tall && !isFolded && limit === null && 'max-h-1/2')}
      style={tall && !isFolded && limit !== null ? { maxHeight: limit } : undefined}
    >
      {tall && !isFolded ? (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={t('Resize this card')}
          aria-valuenow={limit ?? undefined}
          tabIndex={0}
          data-docked-card-edge
          className="group/edge absolute inset-x-0 top-0 z-10 flex h-3 cursor-row-resize touch-none items-center justify-center outline-none"
          onPointerDown={(e) => {
            e.preventDefault()
            e.currentTarget.setPointerCapture(e.pointerId)
            drag.current = { y: e.clientY, height: measure() }
          }}
          onPointerMove={(e) => {
            if (drag.current && e.clientY !== drag.current.y) setDragged(Math.max(MIN_DOCKED_CARD_HEIGHT, drag.current.height + drag.current.y - e.clientY))
          }}
          onPointerUp={endDrag}
          onLostPointerCapture={endDrag}
          onDoubleClick={() => setDockedCardHeight(null)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp') setDockedCardHeight(measure() + KEY_STEP)
            else if (e.key === 'ArrowDown') setDockedCardHeight(measure() - KEY_STEP)
            else if (e.key === 'Home') setDockedCardHeight(null)
            else return
            e.preventDefault()
          }}
        >
          <span className="h-1 w-10 rounded-full bg-muted-foreground/35 transition-colors group-hover/edge:bg-muted-foreground/80 group-focus-visible/edge:bg-ring" />
        </div>
      ) : null}
      <div className={cn('mx-auto flex min-h-0 w-full max-w-(--chat-content-max-width) flex-col px-3 pb-1 sm:px-4', tall && !isFolded ? 'pt-3' : 'pt-2')}>
        <div
          role="group"
          aria-label={label}
          data-question-card={kind === 'question' ? '' : undefined}
          data-approval-card={kind === 'approval' ? '' : undefined}
          data-folded={isFolded || undefined}
          data-waiting-glow={glowing}
          style={isFolded ? FOLDED_GLOW_SURFACE : GLOW_SURFACE}
          className={cn(
            'flex min-h-0 w-full flex-col overflow-hidden rounded-lg border px-4 shadow-xs',
            isFolded ? 'cursor-pointer border-agent-question/70 bg-agent-question/14 py-2' : 'gap-2.5 border-input bg-card py-3'
          )}
          onClick={isFolded ? () => setFolded(false) : undefined}
        >
          <div className="flex shrink-0 items-start gap-2">
            <div className="min-w-0 flex-1">{isFolded ? foldedLine : header}</div>
            {tall ? (
              <button
                type="button"
                aria-expanded={!isFolded}
                aria-label={isFolded ? t('Unfold this card') : t('Fold this card')}
                title={isFolded ? t('Unfold this card') : t('Fold this card')}
                data-docked-card-fold
                className="-my-0.5 -mr-1.5 flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                onClick={(e) => {
                  e.stopPropagation()
                  setFolded(!isFolded)
                }}
              >
                <ChevronDown className={cn('size-4', isFolded && 'rotate-180')} />
              </button>
            ) : null}
          </div>
          <div className={isFolded ? 'hidden' : 'contents'}>{children}</div>
        </div>
      </div>
    </div>
  )
}

/** A folded card's line: what waits, in the question colour. */
export function FoldedLine({ icon, tag, text, count }: { icon: ReactNode; tag?: string; text: string; count?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2 text-agent-question-text" data-docked-card-line>
      {icon}
      {tag ? <span className="shrink-0 rounded bg-agent-question/20 px-1.5 py-0.5 text-[10px] font-semibold">{tag}</span> : null}
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{text}</span>
      {count ? <span className="shrink-0 text-xs tabular-nums">{count}</span> : null}
    </div>
  )
}
