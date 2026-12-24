import type { HelperReport } from "./split-work.ts";

// split_work with `worktrees: false` (docs/specs/split-work.md, "Without worktrees"): helpers that
// read, compare and look things up side by side in the chat's own folder. Nothing is owned,
// committed or merged; each helper's answer is the result.

export const MAX_TASKS = 6;

export interface FolderTask {
  title: string;
  task: string;
}

export interface FolderRequest {
  goal: string | null;
  parts: FolderTask[];
}

/** The tool's arguments, checked; throws with what to fix. */
export function readFolderRequest(args: Record<string, unknown>): FolderRequest {
  const raw = Array.isArray(args.parts) ? args.parts : [];
  if (raw.length === 0) throw new Error("Give at least one part, with a title and a task.");
  if (raw.length > MAX_TASKS) throw new Error(`Give at most ${MAX_TASKS} parts.`);
  const parts = raw.map((entry: unknown, i): FolderTask => {
    const e = typeof entry === "object" && entry !== null ? (entry as Record<string, unknown>) : {};
    const title = typeof e.title === "string" && e.title.trim() ? e.title.trim() : `part ${i + 1}`;
    const task = typeof e.task === "string" ? e.task.trim() : "";
    if (!task) throw new Error(`Part ${i + 1} (${title}) has no task.`);
    if (Array.isArray(e.owns) && e.owns.length > 0) {
      throw new Error(`Part ${i + 1} (${title}) owns files, but without worktrees no part may change the project. Leave out worktrees: false for parts that change files.`);
    }
    return { title, task };
  });
  const goal = typeof args.goal === "string" && args.goal.trim() ? args.goal.trim() : null;
  return { goal, parts };
}

export function folderHelperPrompt(request: FolderRequest, part: FolderTask): string {
  const others = request.parts.filter((p) => p !== part);
  return [
    "You are a helper agent on one part of a larger task. You work in the same folder as the chat that asked for it, which may be changing files while you read them, and at the same time as other helpers.",
    ...(request.goal ? ["", "The whole task, for context:", request.goal] : []),
    "",
    `Your part: ${part.title}`,
    part.task,
    ...(others.length > 0 ? ["", `Other helpers take: ${others.map((p) => p.title).join(", ")}. Leave those to them.`] : []),
    "",
    "Do not change the project: no edits to its files, also not through shell commands, no commits or branch switches, no installing packages, and no server left running. When a change is needed, describe it in your result. You may write files outside the project when your part asks for it.",
    "End with your result. The chat reads only its summary, so put your whole answer there: what you found, where (files with line numbers, links), how sure you are, and what is left open. done is true only when your part is answered.",
  ].join("\n");
}

/** Runs every part and returns the report the chat reads, in the order given. */
export async function runInFolder(request: FolderRequest, runHelper: (part: FolderTask, prompt: string) => Promise<HelperReport>): Promise<string> {
  const answers = await Promise.all(
    request.parts.map((part) =>
      runHelper(part, folderHelperPrompt(request, part)).catch(
        (error): HelperReport => ({ text: "", finished: false, why: error instanceof Error ? error.message : String(error) }),
      ),
    ),
  );
  return request.parts
    .map((part, i) => {
      const { text, finished, why } = answers[i]!;
      return [`## ${i + 1}. ${part.title}: ${finished ? "done" : `not done${why ? ` (${why})` : ""}`}`, "", text.trim() || "It gave no answer."].join("\n");
    })
    .join("\n\n");
}
