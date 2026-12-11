import type * as acp from "@agentclientprotocol/sdk";
import { forkSession, getSessionInfo, listSessions } from "@anthropic-ai/claude-agent-sdk";
import { CHAT_META } from "@zomfy/protocol";
import {
  forkedIds,
  isCompactBoundary,
  isMessage,
  messageBefore,
  readSessionFile,
  type SessionLine,
  wholeConversation,
} from "./claude-session-file.ts";
import { toolKind, toolResultContent, toolTitle } from "./claude-turn.ts";

export interface ClaudeConversation {
  claudeSessionId: string;
  title: string;
  lastModified: number;
  gitBranch: string | null;
  /** The folder Claude recorded for it. */
  cwd: string | null;
}

type ListedSession = Awaited<ReturnType<typeof listSessions>>[number];

function conversationOf(s: ListedSession): ClaudeConversation {
  return {
    claudeSessionId: s.sessionId,
    title: (s.customTitle ?? s.summary ?? s.firstPrompt ?? "").replace(/\s+/g, " ").trim() || "Untitled",
    lastModified: s.lastModified,
    gitBranch: s.gitBranch ?? null,
    cwd: s.cwd ?? null,
  };
}

/** Claude's conversations recorded for this folder, newest first; without a folder, every folder's. */
export async function listConversations(cwd?: string, limit = 100): Promise<ClaudeConversation[]> {
  const sessions = await listSessions(cwd ? { dir: cwd, includeWorktrees: false, limit } : { limit });
  return sessions.map(conversationOf).sort((a, b) => b.lastModified - a.lastModified);
}

/** One conversation: looked for in `cwd`'s own record when given, else in every folder's. */
export async function findConversation(claudeSessionId: string, cwd?: string): Promise<ClaudeConversation | null> {
  const found = await getSessionInfo(claudeSessionId, cwd ? { dir: cwd } : {});
  return found ? conversationOf(found) : null;
}

/** Reads an actual Claude name. The display summary can also be a preview of the prompt. */
export async function readClaudeThreadTitle(id: string, cwd: string, transcriptPath?: string): Promise<string | undefined> {
  const info = await getSessionInfo(id, { dir: cwd });
  if (info?.customTitle?.trim()) return info.customTitle;
  if (!transcriptPath) return undefined;

  // The hook supplies the exact file when the turn uses another CLAUDE_CONFIG_DIR.
  // Like the SDK's metadata reader, check the head and tail without loading a large transcript.
  const file = Bun.file(transcriptPath);
  if (!(await file.exists())) return undefined;
  const window = 64 * 1024;
  const head = await file.slice(0, window).text();
  const tail = file.size > window ? await file.slice(Math.max(window, file.size - window)).text() : "";
  let generated: string | undefined;
  let custom: string | undefined;
  for (const line of (head + "\n" + tail).split("\n")) {
    if (!line.includes('"aiTitle"') && !line.includes('"customTitle"')) continue;
    try {
      const metadata = JSON.parse(line);
      if (metadata?.sessionId !== id) continue;
      if (metadata.type === "ai-title" && typeof metadata.aiTitle === "string" && metadata.aiTitle.trim()) generated = metadata.aiTitle;
      if (metadata.type === "custom-title" && typeof metadata.customTitle === "string" && metadata.customTitle.trim()) custom = metadata.customTitle;
    } catch {
      // A partial line may straddle the window or still be written.
    }
  }
  return custom ?? generated;
}

export async function forkConversation(
  claudeSessionId: string,
  cwd: string,
  upToMessageId?: string,
): Promise<string> {
  const { sessionId } = await forkSession(claudeSessionId, {
    dir: cwd,
    ...(upToMessageId ? { upToMessageId } : {}),
  });
  return sessionId;
}

/** A fork of a conversation, and the uuids its messages took in place of the ones they were copied from. */
export interface ForkedConversation {
  claudeSessionId: string;
  ids: Map<string, string>;
}

/**
 * The conversation before one prompt: a fork that stops just ahead of it, or null when the prompt
 * opened the conversation. The prompt is looked for in the whole conversation, before its
 * compactions too; `ordinal` finds a prompt whose uuid Claude does not have (a thread rewound
 * before rewinds carried the fork's uuids over).
 */
export async function conversationBefore(
  claudeSessionId: string,
  cwd: string,
  messageId: string,
  ordinal: number,
): Promise<ForkedConversation | null> {
  const lines = await readSessionFile(claudeSessionId, cwd);
  const conversation = wholeConversation(lines);
  const prompt = conversation.find((line) => line.uuid === messageId) ?? conversation.filter(isPersonPrompt)[ordinal];
  if (!prompt) throw new Error("This message is no longer in Claude's transcript");
  const previous = messageBefore(lines, prompt);
  if (!previous?.uuid) return null;
  const fork = await forkConversation(claudeSessionId, cwd, previous.uuid);
  return { claudeSessionId: fork, ids: forkedIds(await readSessionFile(fork, cwd)) };
}

/** A conversation on disk, whole, as the ACP updates a live turn would have sent; without `cwd` it is looked for in every folder's record. */
export async function conversationUpdates(claudeSessionId: string, cwd?: string): Promise<acp.SessionUpdate[]> {
  const updates: acp.SessionUpdate[] = [];
  for (const message of wholeConversation(await readSessionFile(claudeSessionId, cwd))) {
    if (!message.uuid) continue;
    // In place of the summary Claude was handed, the marker the live chat shows.
    if (isCompactBoundary(message)) {
      updates.push({
        sessionUpdate: "compaction_update",
        compactionId: message.uuid,
        status: "completed",
        _meta: { trigger: message.compactMetadata?.trigger, preTokens: message.compactMetadata?.preTokens },
      });
      continue;
    }
    if (message.isCompactSummary) continue;
    const content = messageContent(message);
    if (message.type === "user") {
      if (typeof content === "string") {
        if (isPromptText(content)) {
          updates.push({ sessionUpdate: "user_message_chunk", messageId: message.uuid, content: { type: "text", text: content } });
        }
        continue;
      }
      for (const block of content) {
        if (block.type === "text" && typeof block.text === "string" && isPromptText(block.text)) {
          updates.push({ sessionUpdate: "user_message_chunk", messageId: message.uuid, content: { type: "text", text: block.text } });
        } else if (block.type === "image" && isRecord(block.source) && typeof block.source.data === "string") {
          const mimeType = typeof block.source.media_type === "string" ? block.source.media_type : "image/png";
          updates.push({ sessionUpdate: "user_message_chunk", messageId: message.uuid, content: { type: "image", data: block.source.data, mimeType } });
        } else if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
          updates.push({
            sessionUpdate: "tool_call_update",
            toolCallId: block.tool_use_id,
            status: block.is_error === true ? "failed" : "completed",
            content: toolResultContent(block.content),
          });
        }
      }
    } else if (message.type === "assistant" && typeof content !== "string") {
      for (const block of content) {
        if (block.type === "text" && typeof block.text === "string") {
          updates.push({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: block.text } });
        } else if (block.type === "thinking" && typeof block.thinking === "string") {
          updates.push({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: block.thinking } });
        } else if (block.type === "tool_use" && typeof block.id === "string" && typeof block.name === "string") {
          updates.push({
            sessionUpdate: "tool_call",
            toolCallId: block.id,
            title: toolTitle(block.name, block.input),
            kind: toolKind(block.name),
            status: "in_progress",
            rawInput: block.input,
            _meta: { [CHAT_META.toolName]: block.name },
          });
        }
      }
    }
  }
  return updates;
}

type ContentPart = Record<string, unknown> & { type?: unknown };

function messageContent(line: SessionLine): string | ContentPart[] {
  const body = isRecord(line.message) ? line.message.content : undefined;
  if (typeof body === "string") return body;
  return Array.isArray(body) ? body.filter(isRecord) : [];
}

/**
 * A prompt the person sent, as Zomfy showed it: not the summary a compaction handed Claude, a line
 * Claude Code marks as meta, or the marker it records when a turn is interrupted.
 */
function isPersonPrompt(line: SessionLine): boolean {
  if (line.type !== "user" || !isMessage(line) || line.isMeta || line.isCompactSummary) return false;
  const content = messageContent(line);
  const texts = typeof content === "string" ? [content] : content.flatMap((b) => (b.type === "text" && typeof b.text === "string" ? [b.text] : []));
  if (texts.some((text) => text.trimStart().startsWith("[Request interrupted by user"))) return false;
  return texts.some(isPromptText) || (typeof content !== "string" && content.some((b) => b.type === "image"));
}

// Command echoes and caveats the CLI records as user turns are not the person's words; nor is the
// conversation Claude was handed on taking a chat over from another agent (agent-handoff.ts).
function isPromptText(text: string): boolean {
  const trimmed = text.trimStart();
  return (
    trimmed.length > 0 &&
    !/^<(command-|local-command|system-reminder|agent-handoff>)/.test(trimmed) &&
    !trimmed.startsWith("Caveat:")
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
