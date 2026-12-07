import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { t } from '@/i18n/i18n'
import type { FeedbackMark } from '../model/feedback-store'
import { anchorOf, extentOf } from '../model/geometry'
import { CHROME, placeBeside } from './marks'

/** A mark's comment: a small text area beside the mark, focused once placed. */
export function CommentBox({ mark, onChange, onClose, onRemove }: { mark: FeedbackMark; onChange: (comment: string) => void; onClose: () => void; onRemove: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const [x, y] = anchorOf(mark)
  const area = extentOf(mark)
  const areaKey = `${area.x},${area.y},${area.width},${area.height}`
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect()
    setPosition(placeBeside(area, { width: box?.width ?? 240, height: box?.height ?? 64 }, mark.kind === 'element', [x, y]))
  }, [areaKey, x, y])
  // Focus once it is placed: a hidden box cannot take the focus.
  const placed = position !== null
  useEffect(() => {
    if (placed) input.current?.focus()
  }, [placed])
  return (
    <div
      {...CHROME}
      ref={ref}
      className="zf-comment"
      style={{ left: position?.left ?? x + 16, top: position?.top ?? y, visibility: position ? 'visible' : 'hidden' }}
    >
      <span className="zf-number">{mark.n}</span>
      <textarea
        ref={input}
        rows={2}
        aria-label={t('Comment on mark {n}', { n: mark.n })}
        value={mark.comment}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            onClose()
          }
        }}
      />
      <button type="button" title={t('Remove')} aria-label={t('Remove mark {n}', { n: mark.n })} onClick={onRemove} className="zf-remove">
        <X size={14} />
      </button>
    </div>
  )
}
