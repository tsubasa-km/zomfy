import { join } from "node:path";
import { claudeProjectsDir, conversationFolder } from "./claude-conversation-move.ts";

// Claude Code's own record of a conversation, `<config>/projects/<folder>/<id>.jsonl`, read whole.
// The Agent SDK's readers return the conversation since its last compaction only: a
// `compact_boundary` line has no `parentUuid`, just a `logicalParentUuid` to what came before it.

/** One line of a session file, as far as Zomfy reads it. */
export interface SessionLine {
  type?: string;
  subtype?: string;
  uuid?: string;
  parentUuid?: string | null;
  logicalParentUuid?: string | null;
  isSidechain?: boolean;
  isMeta?: boolean;
  isCompactSummary?: boolean;
  message?: unknown;
  compactMetadata?: { trigger?: string; preTokens?: number };
  forkedFrom?: { messageUuid?: string };
}

/** Every line of the conversation's file, in the order written; none when Claude has no file for it. */
export async function readSessionFile(claudeSessionId: string, cwd?: string): Promise<SessionLine[]> {
  const folder = await conversationFolder(claudeProjectsDir(), claudeSessionId, cwd);
  if (!folder) return [];
  const text = await Bun.file(join(folder, `${claudeSessionId}.jsonl`)).text();
  const lines: SessionLine[] = [];
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    try {
      const line: unknown = JSON.parse(raw);
      if (typeof line === "object" && line !== null && !Array.isArray(line)) lines.push(line as SessionLine);
    } catch {
      // A line cut short by a write still in progress.
    }
  }
  return lines;
}

export function isMessage(line: SessionLine): boolean {
  return (line.type === "user" || line.type === "assistant") && !line.isSidechain && !!line.uuid;
}

export function isCompactBoundary(line: SessionLine): boolean {
  return line.type === "system" && line.subtype === "compact_boundary";
}

/**
 * The conversation as it went, compactions included: from the newest message back through its
 * parents and, at each compaction, on into what came before it; with the tool results Claude
 * recorded beside it (parallel tool calls), in the order written. Branches it left are not in it.
 */
export function wholeConversation(lines: SessionLine[]): SessionLine[] {
  const byUuid = new Map<string, SessionLine>();
  for (const line of lines) if (line.uuid && !byUuid.has(line.uuid)) byUuid.set(line.uuid, line);
  const onPath = new Set<string>();
  for (let line = lines.findLast(isMessage); line?.uuid && !onPath.has(line.uuid); ) {
    onPath.add(line.uuid);
    const next = line.parentUuid ?? (isCompactBoundary(line) ? line.logicalParentUuid : null);
    line = next ? byUuid.get(next) : undefined;
  }
  const path = [...onPath].flatMap((uuid) => byUuid.get(uuid) ?? []);
  const answered = new Set(path.flatMap((line) => blockIds(line, "tool_result", "tool_use_id")));
  const open = new Set(path.flatMap((line) => blockIds(line, "tool_use", "id")).filter((id) => !answered.has(id)));
  const beside = (line: SessionLine) =>
    isMessage(line) && !!line.parentUuid && onPath.has(line.parentUuid) && blockIds(line, "tool_result", "tool_use_id").some((id) => open.has(id));
  return lines.filter((line) => !!line.uuid && byUuid.get(line.uuid) === line && (onPath.has(line.uuid) || beside(line)));
}

/** The message a line follows: its nearest ancestor that is a message, or null when none is. */
export function messageBefore(lines: SessionLine[], line: SessionLine): SessionLine | null {
  const byUuid = new Map<string, SessionLine>();
  for (const l of lines) if (l.uuid && !byUuid.has(l.uuid)) byUuid.set(l.uuid, l);
  const seen = new Set<string>();
  for (let next = line.parentUuid; next && !seen.has(next); ) {
    seen.add(next);
    const parent = byUuid.get(next);
    if (!parent) return null;
    if (isMessage(parent)) return parent;
    next = parent.parentUuid;
  }
  return null;
}

/** A fork's new uuids by the ones they were copied from (`forkSession` gives every line a new one). */
export function forkedIds(lines: SessionLine[]): Map<string, string> {
  const ids = new Map<string, string>();
  for (const line of lines) {
    const from = line.forkedFrom?.messageUuid;
    if (from && line.uuid && !ids.has(from)) ids.set(from, line.uuid);
  }
  return ids;
}

function blockIds(line: SessionLine, type: string, key: string): string[] {
  const content = (line.message as { content?: unknown } | undefined)?.content;
  if (!Array.isArray(content)) return [];
  return content.flatMap((block) => {
    const id = block?.type === type ? block[key] : undefined;
    return typeof id === "string" ? [id] : [];
  });
}
