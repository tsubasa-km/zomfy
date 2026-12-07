import { useEffect } from 'react'
import { loadFeedbackOverlay } from '../model/overlay-loader'
import { useFeedbackToolOn } from '../model/selectors'

/**
 * Loads and mounts the overlay while the tool is on, and takes it away when the switch goes off
 * (docs/specs/feedback-to-issues.md, "The tool in the app"). Renders nothing itself.
 */
export function FeedbackTool() {
  const on = useFeedbackToolOn()
  useEffect(() => {
    if (!on) return
    let unmount: (() => void) | null = null
    let cancelled = false
    void loadFeedbackOverlay().then((overlay) => {
      if (!cancelled) unmount = overlay.mountFeedbackOverlay()
    })
    return () => {
      cancelled = true
      unmount?.()
    }
  }, [on])
  return null
}
