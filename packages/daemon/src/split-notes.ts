// What a chat is told about split_work: the hint in its instructions, the note while parts run, and
// the report its next turn starts with, which can be found and cut out of saved context again.

/** Appended to a project chat's instructions so it splits work itself instead of the person juggling chats. */
export function splitWorkHint(toolName: string): string {
  return [
    `Zomfy: you can run parts of a large task at the same time with the harness tool ${toolName}.`,
    "Use it when the request has two or more substantial parts that each stand on their own and change different files, for example separate features, modules or pages. Keep each part's tests with it, so its helper can check its own work. Do any groundwork the parts share (types, schemas, interfaces) yourself and commit it first; a part that needs another part's result is not a separate part.",
    "The person approves the split once. It returns at once: end your turn with one short line telling the person the work is under way. When every part is done, Zomfy merges them into your branch in the order you gave and starts your next turn with the report; then verify the combined result and tell the person what was done.",
    "For work that leaves the project's files alone (researching, reading across many files, comparing, looking things up), call it with worktrees: false: one to six helpers work in your own folder, with no approval, commit or merge, and their answers start your next turn. You may go on working meanwhile. Do a quick lookup yourself.",
    "Do small or tightly coupled changes yourself; do not split them. The person should not have to manage worktrees, branches or other chats: you do it for them, and tell them in plain words what happened.",
  ].join("\n");
}

/** What the chat's next turn hears while parts it split off are still running. */
export function runningSplitNote(titles: string[], owns: string[]): string {
  return `Parts you split off are still running in worktrees of their own (${titles.join(", ")}). Leave their files alone (${owns.join(", ")}), do not call finish_worktree, do not reset, amend or rebase your branch, and end each turn with nothing uncommitted, or they cannot be merged; their report starts your next turn. If the person wants them stopped, call manage_split with action "stop".`;
}

/** What the chat's next turn hears while helpers without worktrees are still at work in its folder. */
export function runningInFolderNote(titles: string[]): string {
  return `Helpers you started are still working in your folder (${titles.join(", ")}). They only read the project, so you may go on; their answers start your next turn. If the person wants them stopped, call manage_split with action "stop".`;
}

/** How the report begins, so a turn can tell whether it is still waiting to be read. */
export const SPLIT_REPORT_HEADING = "[split_work] Every part you split off has finished. Report:";

/** How the report ends: with it, the whole report can be cut out of the chat's saved context. */
const SPLIT_REPORT_CLOSING =
  "Now check the combined result in your folder (build, tests), fix what the merge broke, commit, and tell the person in plain words what was done and anything they need to decide.";

/** The same for helpers without worktrees, which changed nothing. */
const FOLDER_REPORT_CLOSING =
  "Now go on with these answers: check what matters before you rely on it, and tell the person in plain words what was found and anything they need to decide.";

/** What the chat's next turn reads once its parts are done. */
export function splitDonePrompt(report: string, inFolder = false): string {
  return [SPLIT_REPORT_HEADING, "", report, "", inFolder ? FOLDER_REPORT_CLOSING : SPLIT_REPORT_CLOSING].join("\n");
}

/** The report in `text` (saved context, say), whole and nothing else, or null. */
export function reportIn(text: string | null | undefined): string | null {
  const at = text?.indexOf(SPLIT_REPORT_HEADING) ?? -1;
  if (!text || at < 0) return null;
  const ends = [SPLIT_REPORT_CLOSING, FOLDER_REPORT_CLOSING].flatMap((closing) => {
    const found = text.indexOf(closing, at);
    return found < 0 ? [] : [found + closing.length];
  });
  return ends.length === 0 ? text.slice(at) : text.slice(at, Math.min(...ends));
}
