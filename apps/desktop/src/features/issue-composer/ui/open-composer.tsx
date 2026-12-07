import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { TooltipProvider } from '@/components/ui/tooltip'
import { clearFeedbackMarks, setFeedbackComment, setFeedbackMode, useFeedbackMarks, useFeedbackViews } from '@/features/feedback'
import type { IssueBundle } from '../model/bundle'
import { saveIssueBundle } from './feedback-bundle'
import { IssueComposer } from './IssueComposer'

// The feedback toolbar's Issues action (docs/specs/feedback-to-issues.md). The toolbar shows only in
// feedback mode, which Issues leaves, so the composer lives in a root of its own over the app.

let open: (() => void) | null = null

function mountComposer(bundle: IssueBundle): void {
  open?.()
  const host = document.createElement('div')
  host.id = 'zomfy-issue-composer'
  document.body.appendChild(host)
  const root = createRoot(host)
  const close = () => {
    root.unmount()
    host.remove()
    if (open === close) open = null
  }
  open = close
  root.render(
    <TooltipProvider>
      <IssueComposer
        bundle={bundle}
        onCommentChange={setFeedbackComment}
        onClose={(allMade) => {
          // Every issue made: the marks are done with. Otherwise they stay, as the bundle does on disk.
          if (allMade) clearFeedbackMarks()
          close()
        }}
      />
    </TooltipProvider>
  )
}

export type IssuesPhase = 'idle' | 'sending' | 'failed'

/** What the toolbar's Issues button shows and does: saving the bundle, then opening the composer. */
export function useIssuesAction(): { phase: IssuesPhase; error: string | null; open: () => void } {
  const marks = useFeedbackMarks()
  const views = useFeedbackViews()
  const latest = useRef({ marks, views })
  useEffect(() => {
    latest.current = { marks, views }
  }, [marks, views])
  const [phase, setPhase] = useState<IssuesPhase>('idle')
  const [error, setError] = useState<string | null>(null)

  const start = async () => {
    if (phase === 'sending' || latest.current.marks.length === 0) return
    setPhase('sending')
    setError(null)
    try {
      // A pin's crop is taken just after the pin; wait a moment for the last ones.
      for (let i = 0; i < 20 && latest.current.marks.some((m) => m.kind === 'element' && m.crop === undefined); i++) {
        await new Promise((resolve) => setTimeout(resolve, 150))
      }
      const bundle = await saveIssueBundle(latest.current.marks, latest.current.views)
      setPhase('idle')
      setFeedbackMode(false)
      mountComposer(bundle)
    } catch (failure) {
      setPhase('failed')
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }
  return { phase, error, open: () => void start() }
}
