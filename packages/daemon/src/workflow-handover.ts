import { runResumable, type WorkflowRun } from "@zomfy/protocol";

// A run that really failed, told to whoever can do something about it (docs/specs/workflows-recover.md).

const DAY_MS = 24 * 60 * 60_000;

/** The turn it starts in the chat that started the run. */
export function failedRunNote(run: WorkflowRun, why: string): { title: string; text: string } {
  const step = run.workflow.nodes.find((n) => n.id === run.currentNodeId);
  const tries = run.steps.filter((s) => s.nodeId === run.currentNodeId && s.error).length;
  return {
    title: `Workflow failed: ${run.workflow.name}`,
    text: [
      `[A workflow you started has failed]`,
      `Workflow "${run.workflow.name}", run ${run.id}${step ? `, at the step "${step.label}"` : ""}${tries > 1 ? ` (tried ${tries} times)` : ""}.`,
      `Why: ${why}`,
      `It is yours to deal with now, so that it does not just sit:`,
      `- See what happened: get_workflow_run with runId "${run.id}" (its steps, their chats and what they said).`,
      runResumable(run)
        ? `- If you can put the cause right (in the run's folder, or by changing the workflow for later runs), do so, then resume_workflow_run with the same runId: it goes on at that step with its work so far.`
        : `- It reached its end, so it cannot be resumed: run_workflow starts another, once the cause is put right.`,
      `- If only the person can (a sign-in, a decision), tell them plainly what to do; if the work is no longer wanted, say so and leave it. A run nobody picks up is closed after a day.`,
    ].join("\n"),
  };
}

/** The same for the person's Inbox, when no chat can take it. */
export function failedRunTodo(run: WorkflowRun, why: string): string {
  return `Workflow "${run.workflow.name}" failed: ${why.replace(/\s+/g, " ").slice(0, 300)}`;
}

/** A failed or interrupted run nobody picked up in a day, still being offered. */
export function runForgotten(run: WorkflowRun, now: number): boolean {
  return run.interrupted === true && (run.status === "failed" || run.status === "stopped") && now - (run.endedAt ?? 0) >= DAY_MS;
}
