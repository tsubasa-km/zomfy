import type * as acp from "@agentclientprotocol/sdk";
import { CHAT_META, TURN_RECOVERY_META, splitTurnReplies, type SplitReply, type TurnEndMeta } from "@zomfy/protocol";
import { toolCallCommand, toolCallPaths } from "./conversation-messages.ts";
import type { StepToolUse } from "./handlers/handler-context.ts";

// What a stretch of a transcript (one turn's updates) says: how it ended, what it used, what was said.

/** How a turn ended short, from the notice it left (a usage limit, an error), if it did. */
export function turnEndOf(updates: acp.SessionUpdate[]): TurnEndMeta | null {
  for (const update of [...updates].reverse()) {
    const meta = (update as { _meta?: Record<string, unknown> })._meta?.[TURN_RECOVERY_META.turnEnd];
    if (meta && typeof meta === "object") return meta as TurnEndMeta;
  }
  return null;
}

/** A turn its agent ended on a usage limit or an error, with what it said; null for one that ran its course or was stopped. */
export function turnCutShort(updates: acp.SessionUpdate[]): { end: TurnEndMeta; why: string } | null {
  const end = turnEndOf(updates);
  if (!end || end.reason === "interrupted") return null;
  const said = updates.findLast((u) => u.sessionUpdate === "notice" && u._meta?.[TURN_RECOVERY_META.turnEnd] === end);
  return { end, why: said?.sessionUpdate === "notice" ? said.title : "its agent ended the turn" };
}

/** Files a stretch of transcript read and edited, and the commands it ran. */
export function stepToolUse(updates: acp.SessionUpdate[]): StepToolUse {
  const use: StepToolUse = { reads: [], edits: [], commands: [], skills: [], mcp: [], agents: [] };
  for (const update of updates) {
    if (update.sessionUpdate !== "tool_call") continue;
    const input = update.rawInput && typeof update.rawInput === "object" ? (update.rawInput as Record<string, unknown>) : {};
    // Claude names its tool in _meta; other agents title MCP calls "mcp.<server>.<tool>".
    const named = update._meta?.[CHAT_META.toolName];
    const tool = typeof named === "string" ? named : "";
    const text = (v: unknown) => (typeof v === "string" && v.trim() ? [v.trim()] : []);
    if (tool === "Skill") use.skills.push(...text(input.skill ?? input.command ?? input.name));
    else if (tool === "Agent" || tool === "Task") use.agents.push(...text(input.subagent_type));
    const server = tool.startsWith("mcp__") ? tool.split("__")[1] : /^mcp\.([^.]+)\./.exec(update.title ?? "")?.[1];
    if (server) use.mcp.push(server);
    const paths = toolCallPaths(update);
    const command = toolCallCommand(update);
    if (update.kind === "read") use.reads.push(...new Set(paths));
    else if (update.kind === "edit") use.edits.push(...new Set(paths));
    else if (update.kind === "execute" && command) use.commands.push(command);
  }
  return use;
}

const REPLY_BREAKS = new Set<acp.SessionUpdate["sessionUpdate"]>(["agent_thought_chunk", "tool_call", "user_message_chunk"]);

/** The agent's own words in a stretch of transcript, reply by reply. */
function agentReplies(updates: readonly acp.SessionUpdate[]): string[] {
  const replies: string[] = [];
  let apart = true;
  for (const update of updates) {
    if (update.sessionUpdate === "agent_message_chunk" && update.content.type === "text") {
      if (apart) replies.push(update.content.text);
      else replies[replies.length - 1] += update.content.text;
      apart = false;
    } else if (REPLY_BREAKS.has(update.sessionUpdate)) apart = true;
  }
  return replies;
}

/**
 * What the agent said in a turn, each reply a paragraph of its own, and the last next-steps block
 * it wrote; every block that ends a reply is taken out (docs/specs/next-steps-card.md).
 */
export function turnReply(updates: readonly acp.SessionUpdate[]): SplitReply {
  const { texts, nextSteps } = splitTurnReplies(agentReplies(updates));
  return { text: texts.filter((reply) => reply.trim()).join("\n\n"), nextSteps };
}
