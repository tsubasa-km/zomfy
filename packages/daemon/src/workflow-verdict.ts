import type { WorkflowNode, WorkflowOutcome } from "@zomfy/protocol";

// A step's result: what its agent is asked to give, read back from what it gave, and several sessions'
// results as one.

export interface Verdict {
  outcome: WorkflowOutcome;
  summary: string;
  /** Reviews: non-blocking findings for later. */
  followUps?: string[];
  /** Reviews: a blocking finding from last round is still not fixed. */
  repeated?: boolean;
}

/** The structured result every session step must give. */
export function verdictSchema(outcomes: WorkflowOutcome[]): Record<string, unknown> {
  // Steps that can send work back also report what can wait and whether they are going round in circles.
  const review = outcomes.includes("changes")
    ? {
        followUps: { type: "array", items: { type: "string" }, description: "Non-blocking findings for later." },
        repeated: { type: "boolean", description: "A blocking finding from last round is still not fixed." },
      }
    : {};
  return {
    type: "object",
    properties: {
      outcome: { type: "string", enum: outcomes },
      summary: { type: "string" },
      ...review,
    },
    required: ["outcome", "summary"],
    additionalProperties: false,
  };
}

export function parseVerdict(value: unknown, outcomes: WorkflowOutcome[]): Verdict | null {
  if (!value || typeof value !== "object") return null;
  const outcome = "outcome" in value ? value.outcome : undefined;
  const summary = "summary" in value ? value.summary : undefined;
  if (typeof outcome !== "string" || !outcomes.includes(outcome)) return null;
  const followUps = "followUps" in value && Array.isArray(value.followUps) ? value.followUps.filter((f): f is string => typeof f === "string" && !!f.trim()) : [];
  return {
    outcome,
    summary: typeof summary === "string" ? summary : "",
    ...(followUps.length > 0 ? { followUps } : {}),
    ...("repeated" in value && value.repeated === true ? { repeated: true } : {}),
  };
}

/** The last JSON object in an agent's reply that carries an "outcome", fenced or bare. */
export function verdictInText(text: string): unknown {
  const fenced = [...text.matchAll(/```(?:json)?\s*([\s\S]*?)```/g)].map((m) => m[1]!).reverse();
  const end = text.lastIndexOf("}");
  const bare = end < 0 ? [] : [...text.slice(0, end).matchAll(/\{/g)].map((m) => text.slice(m.index, end + 1)).reverse().slice(0, 40);
  for (const candidate of [...fenced, ...bare]) {
    try {
      const value: unknown = JSON.parse(candidate.trim());
      if (value && typeof value === "object" && "outcome" in value) return value;
    } catch {
      // Not this one.
    }
  }
  return null;
}

export function verdictReminder(outcomes: WorkflowOutcome[]): string {
  return `Your reply did not end with the result. Reply with only one JSON object: {"outcome": one of ${outcomes.map((o) => `"${o}"`).join(", ")}, "summary": what the next step needs}.`;
}

/** Without a usable verdict a step goes the plain way on (or fails a review, which must decide). */
export function fallbackOutcome(outcomes: WorkflowOutcome[]): WorkflowOutcome {
  if (outcomes.includes("changes")) return "changes";
  return outcomes.find((o) => o !== "ask") ?? outcomes[0] ?? "next";
}

/** Several sessions' outcomes as the step's one. */
export function combine(node: WorkflowNode, outcomes: WorkflowOutcome[], join: "all" | "majority" | "any" | "first"): WorkflowOutcome {
  if (outcomes.length === 1) return outcomes[0]!;
  if (node.kind === "review") {
    const approvals = outcomes.filter((o) => o === "approve").length;
    const approved = join === "any" ? approvals > 0 : join === "majority" ? approvals * 2 > outcomes.length : approvals === outcomes.length;
    if (approved) return "approve";
    return outcomes.includes("changes") ? "changes" : "ask";
  }
  // Work steps: a question from any session stops for it; otherwise the most common outcome.
  if (outcomes.includes("ask")) return "ask";
  const counts = new Map<WorkflowOutcome, number>();
  for (const o of outcomes) counts.set(o, (counts.get(o) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0];
}
