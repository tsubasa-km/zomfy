import type * as acp from "@agentclientprotocol/sdk";

// `@project:<name>` and `@thread:<title>#<id>` in a prompt are chips the person dropped from the
// sidebar (docs/specs/thread-and-project-mentions.md); `@workflow:` and `@run:` come from the `@`
// menu (docs/specs/workflows-in-chat.md). The transcript keeps them as typed, so the
// person's bubble shows the chips; the agent is handed plain words, and a line per mention saying
// where the project is on this host, or which thread it is and how to read it.

const PROJECT_MENTION = /(?<=^|\s)@project:([^\s@`#]+)/g;
const THREAD_MENTION = /(?<=^|\s)@thread:([^\s@`#]+)#([\w-]+)/g;
/** `@workflow:<name>#<id>` and `@run:<workflow name>#<id>` (docs/specs/workflows-in-chat.md). */
const WORKFLOW_MENTION = /(?<=^|\s)@workflow:([^\s@`#]+)#([\w-]+)/g;
const RUN_MENTION = /(?<=^|\s)@run:([^\s@`#]+)#([\w-]+)/g;
/** `@worktree:<name>#<workspace id>` and `@branch:<name>`, from canonical links (docs/specs/mention-sigils.md). */
const WORKTREE_MENTION = /(?<=^|\s)@worktree:([^\s@`#]+)#([\w-]+)/g;
const BRANCH_MENTION = /(?<=^|\s)@branch:([^\s@`#]+)/g;
/** The longest excerpt of what a mentioned run waits for. */
export const RUN_QUESTION_CHARS = 300;

/** The longest excerpt of a thread's last reply handed to the agent. */
export const THREAD_EXCERPT_CHARS = 300;

/** What the daemon knows on this host, for the lines the mentions become. */
export interface MentionLookup {
  /** The folder of the project shown as `name` here (display name, else name); null when not set up here. */
  projectPath(name: string): string | null;
  /** The thread's last reply, when the thread is on this host. */
  threadLastReply(sessionId: string): Promise<string | null>;
  /** A workflow run on this host: its state, the step it is on and what it waits for; null when unknown here. */
  run?(runId: string): Promise<{ status: string; step: string | null; waitingFor: string | null } | null>;
  /** A worktree on this host: its folder and branch; null when it is not here. */
  worktree?(workspaceId: string): { name: string; path: string; branch: string | null } | null;
  /** The worktree of the chat's project that has the branch checked out, if any. */
  branchWorktree?(branch: string): { name: string; path: string } | null;
}

function decoded(encoded: string): string | null {
  try {
    const text = decodeURIComponent(encoded);
    return text.trim() ? text : null;
  } catch {
    return null;
  }
}

/** The text on one line, cut to `max` characters, or null when it says nothing. */
function clip(text: string | null | undefined, max: number): string | null {
  const flat = text?.replace(/\s+/g, " ").trim();
  if (!flat) return null;
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** The reply cut to THREAD_EXCERPT_CHARS on one line, or null when it says nothing. */
export function threadExcerpt(reply: string | null): string | null {
  return clip(reply, THREAD_EXCERPT_CHARS);
}

/** The text with each mention spelled out, and one line per distinct mention after it. */
export async function expandThreadMentions(text: string, lookup: MentionLookup): Promise<string> {
  const lines: string[] = [];
  const seen = new Set<string>();
  const threads: { title: string; id: string }[] = [];
  let spelled = text.replace(PROJECT_MENTION, (whole, encoded: string) => {
    const name = decoded(encoded);
    if (!name) return whole;
    if (!seen.has(`project:${name}`)) {
      seen.add(`project:${name}`);
      const path = lookup.projectPath(name);
      lines.push(
        path ? `Project \`${name}\`: its folder on this host is \`${path}\`.` : `Project \`${name}\` is not set up on this host.`,
      );
    }
    return `\`${name}\` (project)`;
  });
  spelled = spelled.replace(THREAD_MENTION, (whole, encoded: string, id: string) => {
    const title = decoded(encoded);
    if (!title) return whole;
    if (!seen.has(`thread:${id}`)) {
      seen.add(`thread:${id}`);
      threads.push({ title, id });
      // Held in order; its excerpt is read below.
      lines.push(`\0thread:${id}`);
    }
    return `\`${title}\` (thread)`;
  });
  spelled = spelled.replace(WORKFLOW_MENTION, (whole, encoded: string, id: string) => {
    const name = decoded(encoded);
    if (!name) return whole;
    if (!seen.has(`workflow:${id}`)) {
      seen.add(`workflow:${id}`);
      lines.push(`Workflow \`${name}\` is workflow \`${id}\` of this project; list_workflows with includeGraph shows its steps, run_workflow starts it.`);
    }
    return `\`${name}\` (workflow)`;
  });
  const runs: { name: string; id: string }[] = [];
  spelled = spelled.replace(RUN_MENTION, (whole, encoded: string, id: string) => {
    const name = decoded(encoded);
    if (!name) return whole;
    if (!seen.has(`run:${id}`)) {
      seen.add(`run:${id}`);
      runs.push({ name, id });
      lines.push(`\0run:${id}`);
    }
    return `\`${name}\` (workflow run)`;
  });
  spelled = spelled.replace(WORKTREE_MENTION, (whole, encoded: string, id: string) => {
    const name = decoded(encoded);
    if (!name) return whole;
    if (!seen.has(`worktree:${id}`)) {
      seen.add(`worktree:${id}`);
      const tree = lookup.worktree?.(id) ?? null;
      lines.push(
        tree
          ? `Worktree \`${tree.name}\`: its folder on this host is \`${tree.path}\`, ${tree.branch ? `on branch \`${tree.branch}\`` : "not on a branch"}.`
          : `Worktree \`${name}\` is not on this host.`,
      );
    }
    return `\`${name}\` (worktree)`;
  });
  spelled = spelled.replace(BRANCH_MENTION, (whole, encoded: string) => {
    const branch = decoded(encoded);
    if (!branch) return whole;
    if (!seen.has(`branch:${branch}`)) {
      seen.add(`branch:${branch}`);
      const tree = lookup.branchWorktree?.(branch) ?? null;
      lines.push(
        tree
          ? `Branch \`${branch}\` is checked out in worktree \`${tree.name}\` at \`${tree.path}\`.`
          : `Branch \`${branch}\` is not checked out in any worktree of this project.`,
      );
    }
    return `\`${branch}\` (branch)`;
  });
  if (lines.length === 0) return text;
  for (const { name, id } of runs) {
    const run = await lookup.run?.(id).catch(() => null);
    const question = run?.waitingFor ? clip(run.waitingFor, RUN_QUESTION_CHARS) : null;
    const line = run
      ? `Run \`${id}\` of workflow \`${name}\`: ${run.status}${run.step ? `, on step \`${run.step}\`` : ""}${question ? `, waiting for: "${question}"` : ""}; read it with the harness get_workflow_run tool.`
      : `Run \`${id}\` of workflow \`${name}\`; read it with the harness get_workflow_run tool.`;
    lines[lines.indexOf(`\0run:${id}`)] = line;
  }
  for (const { title, id } of threads) {
    const excerpt = threadExcerpt(await lookup.threadLastReply(id).catch(() => null));
    const line =
      `Thread \`${title}\` is the Zomfy session \`${id}\`; read it with the harness read_session tool.` +
      (excerpt ? ` Its last reply: "${excerpt}"` : "");
    lines[lines.indexOf(`\0thread:${id}`)] = line;
  }
  return `${spelled}\n\n${lines.join("\n")}`;
}

/** Whether the prompt holds a project or thread chip, so the lookup is made only then. */
export function mentionsSidebar(prompt: acp.ContentBlock[]): boolean {
  return prompt.some((b) => b.type === "text" && /(^|\s)@(project|thread|workflow|run|worktree|branch):/.test(b.text));
}

/** A prompt's text blocks with their mentions expanded; other blocks as they were. */
export async function expandThreadMentionsInPrompt(prompt: acp.ContentBlock[], lookup: MentionLookup): Promise<acp.ContentBlock[]> {
  let changed = false;
  const out: acp.ContentBlock[] = [];
  for (const block of prompt) {
    if (block.type !== "text") {
      out.push(block);
      continue;
    }
    const text = await expandThreadMentions(block.text, lookup);
    if (text !== block.text) changed = true;
    out.push(text === block.text ? block : { ...block, text });
  }
  return changed ? out : prompt;
}

/** The agent's last reply in a transcript: its message text after the last prompt. */
export function lastReply(updates: readonly acp.SessionUpdate[]): string | null {
  let reply = "";
  for (const update of updates) {
    if (update.sessionUpdate === "user_message_chunk") reply = "";
    else if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") reply += update.content.text;
  }
  return reply.trim() ? reply : null;
}
