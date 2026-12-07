import { HARNESS_METHODS, type FeedbackBundleRef, type FeedbackDelivery, type FeedbackImage, type FeedbackPayload } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'

// A feedback bundle goes to this window's daemon one request at a time, so no message carries all the
// screenshots at once (docs/specs/feedback-to-issues.md, "How").

export function createFeedbackBundle(): Promise<FeedbackBundleRef> {
  return harnessRequest(HARNESS_METHODS.feedbackCreate, {})
}

export async function saveFeedbackImage(id: string, image: FeedbackImage, png: string): Promise<void> {
  await harnessRequest(HARNESS_METHODS.feedbackSaveImage, { id, image, png })
}

export function saveFeedbackPayload(id: string, payload: FeedbackPayload): Promise<FeedbackBundleRef & { summary: string }> {
  return harnessRequest(HARNESS_METHODS.feedbackSave, { id, payload })
}

/** Sends a saved bundle's summary to the chat that asked; `reportTo` is the chat a dev server was started for. */
export function sendFeedbackSummary(id: string, reportTo: string | undefined): Promise<FeedbackDelivery> {
  return harnessRequest(HARNESS_METHODS.feedbackSend, { id, ...(reportTo ? { reportTo } : {}) })
}
