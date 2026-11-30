import type * as acp from "@agentclientprotocol/sdk";

// `@project:<name>` and `@thread:<title>#<id>` in a prompt are chips the person dropped from the
// sidebar (docs/specs/thread-and-project-mentions.md). The transcript keeps them as typed, so the
// person's bubble shows the chips; the agent is handed plain words, and a line per mention saying
// where the project is on this host, or which thread it is and how to read it.

const PROJECT_MENTION = /(?<=^|\s)@project:([^\s@`#]+)/g;
const THREAD_MENTION = /(?<=^|\s)@thread:([^\s@`#]+)#([\w-]+)/g;

/** The longest excerpt of a thread's last reply handed to the agent. */
export const THREAD_EXCERPT_CHARS = 300;

/** What the daemon knows on this host, for the lines the mentions become. */
export interface MentionLookup {
  /** The folder of the project shown as `name` here (display name, else name); null when not set up here. */
  projectPath(name: string): string | null;
  /** The thread's last reply, when the thread is on this host. */
  threadLastReply(sessionId: string): Promise<string | null>;
}

function decoded(encoded: string): string | null {
  try {
    const text = decodeURIComponent(encoded);
    return text.trim() ? text : null;
  } catch {
    return null;
  }
}

/** The reply cut to THREAD_EXCERPT_CHARS on one line, or null when it says nothing. */
export function threadExcerpt(reply: string | null): string | null {
  const flat = reply?.replace(/\s+/g, " ").trim();
  if (!flat) return null;
  return flat.length > THREAD_EXCERPT_CHARS ? `${flat.slice(0, THREAD_EXCERPT_CHARS - 1)}…` : flat;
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
  if (lines.length === 0) return text;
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
  return prompt.some((b) => b.type === "text" && /(^|\s)@(project|thread):/.test(b.text));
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
