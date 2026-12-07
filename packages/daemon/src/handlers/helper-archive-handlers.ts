import { HelperArchiver } from "../helper-archiver.ts";
import { log } from "../log.ts";
import type { HandlerContext } from "./handler-context.ts";

/** The first sweep waits as long too: by then a window has handed over its pins and runs are recovered. */
const SWEEP_MS = 60_000;

/** Archives finished helper threads, once a minute (docs/specs/archive-finished-helpers.md). */
export function registerHelperArchive(ctx: HandlerContext): void {
  const archiver = new HelperArchiver({
    sessions: ctx.sessions,
    runs: async () => (await ctx.services.workflowRuns?.()) ?? [],
    folderExists: (folderId) => !!ctx.folders.folderPath(folderId),
    busy: (sessionId) => ctx.pendingTurns.has(sessionId) || ctx.cli.has(sessionId) || ctx.asks.waiting().some((ask) => ask.sessionId === sessionId),
    reportPending: (session) => ctx.reportPending(session),
    log,
  });
  const later = () =>
    setTimeout(() => {
      void archiver
        .sweep()
        .catch((error) => log(`archiving finished helpers failed: ${String(error)}`))
        .finally(later);
    }, SWEEP_MS).unref();
  later();
}
