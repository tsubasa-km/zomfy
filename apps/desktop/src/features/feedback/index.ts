// The feedback tool (docs/specs/dev-feedback-overlay.md, docs/specs/feedback-to-issues.md). Only light
// parts are exported here; the overlay's UI loads on demand (model/overlay-loader.ts,
// docs/decisions/feedback-tool-on-demand.md).
export { FeedbackTool } from './ui/FeedbackTool'
export { FeedbackToolButton } from './ui/FeedbackToolButton'
export { useFeedbackToolOn } from './model/selectors'
export {
  clearFeedbackMarks,
  setFeedbackComment,
  setFeedbackMode,
  toggleFeedbackMode,
  useFeedbackMarks,
  useFeedbackMode,
  useFeedbackViews,
  type DrawingMark,
  type ElementMark,
  type FeedbackMark,
  type FeedbackShot,
  type FeedbackViewShot,
} from './model/feedback-store'
export { cropShot as cropFeedbackShot } from './model/crop'
export { extentOf as feedbackMarkArea } from './model/geometry'
export { describePin } from './model/pins'
export { createFeedbackBundle, saveFeedbackImage, saveFeedbackPayload } from './api/feedback-api'
export { withRepoPaths } from './model/source-paths'
