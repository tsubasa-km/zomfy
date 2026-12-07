// arch-exception: docs/decisions/feedback-tool-on-demand.md
// The feedback tool's UI and its libraries (react-grab, modern-screenshot, perfect-freehand) load
// only once the tool is on: in the dev server always, in the installed app when Settings › General ›
// Developer tools is (docs/specs/feedback-to-issues.md). This is the feature's one dynamic import.

export interface FeedbackOverlayModule {
  /** Mounts the overlay in a root of its own at the end of `body`; returns how to take it away. */
  mountFeedbackOverlay(): () => void
}

export function loadFeedbackOverlay(): Promise<FeedbackOverlayModule> {
  return import('../ui/install')
}
