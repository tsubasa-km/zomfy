// The feedback bundle's daemon methods (docs/specs/feedback-to-issues.md, "How"): the dev server and
// the installed app save bundles and send their summary to a chat the same way.
import { HARNESS_METHODS } from "@zomfy/protocol";
import type { Handle } from "../../handlers/handler-context.ts";
import { bundleSummary, createBundle, feedbackBaseDir, saveBundle, saveBundleImage } from "./bundles.ts";
import { deliverFeedback, feedbackTarget } from "./delivery.ts";

export interface FeedbackDeps {
  handle: Handle;
  /** This daemon's own connection file, for a chat on this daemon. */
  ownDaemonFile: string;
  log: (line: string) => void;
  /** Where bundles go; `<os temp>/zomfy-feedback` unless `ZOMFY_FEEDBACK_DIR` says otherwise. */
  baseDir?: string;
  env?: Record<string, string | undefined>;
}

export function registerFeedbackHandlers({ handle, ownDaemonFile, log, baseDir, env = process.env }: FeedbackDeps): void {
  const base = () => baseDir ?? feedbackBaseDir(env);
  handle(HARNESS_METHODS.feedbackCreate, () => createBundle(base()));
  handle(HARNESS_METHODS.feedbackSaveImage, async (p) => ({ path: await saveBundleImage(base(), p.id, p.image, p.png) }));
  handle(HARNESS_METHODS.feedbackSave, async (p) => {
    const saved = await saveBundle(base(), p.id, p.payload);
    log(`feedback saved to ${saved.dir}`);
    return saved;
  });
  handle(HARNESS_METHODS.feedbackSend, async (p) => {
    const summary = await bundleSummary(base(), p.id);
    const delivery = await deliverFeedback(summary, feedbackTarget(p.reportTo, ownDaemonFile, env), { log });
    log(delivery.kind === "clipboard" ? `feedback summary left to the window to copy: ${delivery.reason}` : `feedback ${delivery.kind} to ${delivery.title}`);
    return delivery;
  });
}
