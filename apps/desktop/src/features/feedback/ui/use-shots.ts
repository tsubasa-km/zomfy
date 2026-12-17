import { useState } from 'react'
import { createBatches } from '../model/batches'
import { cropShot } from '../model/crop'
import { setFeedbackCrop, updateFeedbackView, type FeedbackMark } from '../model/feedback-store'
import { boxOf } from '../model/pins'
import { onScreen, sameView, viewPrint, type ViewPrint } from '../model/views'
import { captureViewport } from './capture'

/** A mark waiting for its view's shot, and the screen it was made on. */
interface WaitingMark {
  mark: FeedbackMark
  print: ViewPrint
}

/**
 * The shots of the marked views (docs/specs/dev-feedback-overlay.md, "Marks on several screens"), one at a
 * time: `add` a new mark to have its view's shot retaken and, for a pin, its crop cut. `settled` is when
 * every mark has what it will get. `showView` draws a view's marks before its shot.
 */
export function useShots(host: HTMLElement, showView: (view: number) => void): { add: (waiting: WaitingMark) => void; settled: () => Promise<void> } {
  const [shots] = useState(() =>
    createBatches<WaitingMark>(async (batch) => {
      // A mark whose screen changed before its turn came goes without a shot.
      const now = viewPrint(host)
      const here = batch.filter(({ print }) => sameView(print, now)).map(({ mark }) => mark)
      for (const { mark } of batch) if (!here.includes(mark)) setFeedbackCrop(mark.n, null)
      const last = here[here.length - 1]
      if (!last) return
      showView(last.view)
      const boxes = here.map((mark) => (mark.kind === 'element' && onScreen(mark.element, host) ? boxOf(mark.element) : null))
      const shot = await captureViewport(host)
      if (shot) for (const view of new Set(here.map((mark) => mark.view))) updateFeedbackView(view, { shot })
      for (const [i, mark] of here.entries()) {
        const box = boxes[i]
        setFeedbackCrop(mark.n, shot && box ? await cropShot(shot, box).catch(() => null) : null)
      }
    }),
  )
  return shots
}
