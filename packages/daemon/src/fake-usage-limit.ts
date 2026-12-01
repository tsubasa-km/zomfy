import { isChatAgentId, type ChatAgentId } from "@zomfy/protocol";
import { envVar } from "./harness-home.ts";

// A test hook (docs/specs/workflow-usage-limits.md): ZOMFY_FAKE_USAGE_LIMIT=<agent>[:<seconds>[:<times>]]
// makes the next <times> workflow step turns on <agent> end as a usage limit resetting in <seconds>,
// without calling the agent, so a preview can show a run waiting on a limit.

export interface FakeUsageLimitSpec {
  agent: ChatAgentId;
  seconds: number;
  times: number;
}

export function parseFakeUsageLimit(value: string | undefined): FakeUsageLimitSpec | null {
  const [agent, seconds, times] = (value ?? "").trim().split(":");
  if (!isChatAgentId(agent)) return null;
  const s = Number(seconds || 120);
  const n = Number(times || 1);
  return { agent, seconds: Number.isFinite(s) && s > 0 ? s : 120, times: Number.isFinite(n) && n > 0 ? Math.floor(n) : 1 };
}

export class FakeUsageLimit {
  private left: number;

  constructor(private readonly spec: FakeUsageLimitSpec | null = parseFakeUsageLimit(envVar("FAKE_USAGE_LIMIT"))) {
    this.left = spec?.times ?? 0;
  }

  /** The reset of a faked limit for this agent's turn, or null when the turn runs for real. */
  take(agent: ChatAgentId, now = Date.now()): { resetsAt: number } | null {
    if (!this.spec || this.left <= 0 || agent !== this.spec.agent) return null;
    this.left--;
    return { resetsAt: now + this.spec.seconds * 1000 };
  }
}
