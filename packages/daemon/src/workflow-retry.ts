import type { TurnEndMeta, WorkflowRunRetry } from "@zomfy/protocol";
import { MAX_AUTO_RESUME_ATTEMPTS, nextAutoResume } from "./turn-auto-resume.ts";
import { detectUsageLimit } from "./usage-limit.ts";

// What a workflow step cut short comes to (docs/specs/workflows-recover.md): another try by itself, and
// when, or a failure of the run.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** A passing reason is tried again after these, then it is a failure. */
const RETRY_DELAYS_MS = [30 * SECOND, 2 * MINUTE, 10 * MINUTE, 30 * MINUTE];
/** A step the daemon's restart cut short goes on this long after, so windows can connect first. */
export const RESTART_DELAY_MS = 10 * SECOND;
/** setTimeout's ceiling; a weekly limit can reset further out, so long waits are chained. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/** A step's turn that ended short without throwing: a usage limit, or an error the agent reported. */
export class StepTurnCut extends Error {
  constructor(
    why: string,
    readonly end: TurnEndMeta,
  ) {
    super(why);
  }
}

export type StepFailure = { kind: "limit"; resetsAt: number | null } | { kind: "passing" } | { kind: "real" };

/** Failures that go by themselves: an agent that could not start, a process, connection or provider that went. */
const PASSING = new RegExp(
  [
    "Claude Code was not found",
    "could not start|failed to start|spawn \\S+ E[A-Z]+",
    "\\bE(?:CONNRESET|CONNREFUSED|CONNABORTED|TIMEDOUT|PIPE|NOTFOUND|AI_AGAIN|BUSY|PERM|AGAIN|MFILE|NFILE|NOMEM|HOSTUNREACH|NETUNREACH)\\b",
    "socket hang up|fetch failed|network error|unable to connect",
    "connection (?:error|closed|reset|lost|refused|terminated|was closed)|stream (?:closed|ended|disconnected)",
    "process (?:exited|terminated|crashed)|exited with (?:code|signal)|terminated by signal",
    "overloaded|internal server error|bad gateway|service unavailable|gateway time-?out|request timed out",
    "(?:API Error|HTTP|status)(?: code)?:? \\(?5\\d\\d",
  ].join("|"),
  "i",
);

export function stepFailure(error: unknown): StepFailure {
  if (error instanceof StepTurnCut) {
    if (error.end.reason === "usage-limit") return { kind: "limit", resetsAt: error.end.resetsAt };
    // Only the person can sign in again.
    if (error.end.reason === "error" && error.end.signIn) return { kind: "real" };
  }
  const why = failureText(error);
  const limit = detectUsageLimit({ text: why });
  if (limit) return { kind: "limit", resetsAt: limit.resetsAt };
  return { kind: PASSING.test(why) ? "passing" : "real" };
}

/** An error's own words; of several sessions', each one's. */
export function failureText(error: unknown): string {
  if (error instanceof AggregateError) return [...new Set(error.errors.map(failureText))].join("; ");
  return error instanceof Error ? error.message : String(error);
}

/**
 * When the step is tried again; null when it is not. `before` is the try that was just cut short, when it
 * was itself one: tries of one kind are counted until one gets through.
 */
export function nextRetry(
  step: { nodeId: string; why: string; sessionIds: string[] },
  failure: StepFailure | { kind: "restart" },
  before: WorkflowRunRetry | null,
  now: number,
): WorkflowRunRetry | null {
  if (failure.kind === "real") return null;
  const limit = failure.kind === "limit";
  const attempt = before && before.limit === limit ? before.attempt + 1 : 0;
  if (attempt >= (limit ? MAX_AUTO_RESUME_ATTEMPTS : RETRY_DELAYS_MS.length)) return null;
  const at =
    failure.kind === "limit"
      ? nextAutoResume(failure.resetsAt, attempt, now).fireAt
      : now + (failure.kind === "restart" ? RESTART_DELAY_MS : RETRY_DELAYS_MS[attempt]!);
  return { ...step, limit, attempt, at };
}

/** What a step session is told first when it goes on after being cut short. */
export function retryPreface(retry: Pick<WorkflowRunRetry, "why">): string {
  return `This step was cut short (${retry.why.replace(/\s+/g, " ").slice(0, 200)}). What you had already done, if anything, is in this conversation and the folder: carry on from there, and finish the step as asked below.\n\n`;
}

/** One timer per run, for when it goes on. */
export class RunTimers {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

  set(runId: string, at: number, fire: () => void): void {
    this.clear(runId);
    const delay = Math.max(0, at - Date.now());
    this.timers.set(runId, delay > MAX_TIMER_MS ? setTimeout(() => this.set(runId, at, fire), MAX_TIMER_MS) : setTimeout(fire, delay));
  }

  clear(runId: string): void {
    clearTimeout(this.timers.get(runId));
    this.timers.delete(runId);
  }
}
