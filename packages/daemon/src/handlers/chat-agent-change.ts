// Replacing the agent behind a chat: the chat's own agent change (`_harness/sessions/setAgent`) and the
// Master's conversation following Settings → Master (docs/specs/master/overview.md#one-conversation).
// The chat stays (transcript, title, place); nothing of the old agent's context moves over: the new
// one is handed the conversation as text (agent-handoff.ts).

import { NEW_CHAT_TITLE, chatAgentLabel, isChatAgentId, type ChatAgentId, type ChatPermissionMode } from "@zomfy/protocol";
import type { HandlerContext } from "./handler-context.ts";
import { DEFAULT_SESSION_OPTIONS, type SessionRecord } from "../session-registry.ts";
import { agentSwitchNotice, answeredBefore, pendingHandoff } from "../agent-handoff.ts";
import { emptyAgentState } from "../acp-agent-session.ts";
import { resolveChatAgent } from "../chat-agent-launch-specs.ts";
import { releaseFinishedTurn } from "../claude-turn.ts";
import { log } from "../log.ts";

export const PERMISSION_MODES = new Set<string>(["default", "acceptEdits", "plan", "auto", "bypassPermissions"]);

type AgentChangeContext = Pick<HandlerContext, "sessions" | "pendingTurns" | "acpAgents" | "autoResume" | "emit">;

export async function changeChatAgent(ctx: AgentChangeContext, sessionId: string, agent: unknown, permissionMode?: ChatPermissionMode): Promise<SessionRecord> {
  const { sessions, pendingTurns, acpAgents, autoResume, emit } = ctx;
  const requireSession = () => {
    const record = sessions.get(sessionId);
    if (!record) throw new Error(`Unknown session ${sessionId}`);
    return record;
  };
  const session = requireSession();
  if (!isChatAgentId(agent)) throw new Error(`Unknown agent ${String(agent)}`);
  const to: ChatAgentId = agent;
  if (to === session.agent) return session;
  const refuseBusy = () => {
    if (pendingTurns.has(session.id) || session.status === "working" || session.status === "needs-you") {
      throw new Error("Stop the agent, or answer what it asks, before changing this chat's agent");
    }
  };
  refuseBusy();
  // The Manager and Lead chats are Claude with the harness's own instructions and tools.
  if (session.role) throw new Error("This chat runs on Claude only");
  // A workflow step's local-only data would reach the new agent with the conversation.
  if (session.localOnly) throw new Error("This chat works with local-only data, so its agent cannot change");
  const resolved = await resolveChatAgent(to);
  if (resolved.status !== "ready") throw new Error(`${chatAgentLabel(to)} cannot run on this host: ${resolved.detail}`);
  // Claude's finished turn may still wait on its prompt suggestion, which is for Claude's next turn.
  await releaseFinishedTurn(session.id);
  const transcript = await sessions.transcript(session.id);
  // Nothing waits from here to the record's update: no turn starts on the agent being let go, and
  // a second change asked for meanwhile sees this one done.
  if (requireSession() !== session) throw new Error(`Unknown session ${session.id}`);
  refuseBusy();
  const from: ChatAgentId = session.agent;
  if (to === from) return session;
  const resumes = to === "claude" ? session.claudeSessionId !== null : !!session.agentSessionIds?.[to];
  const answered = answeredBefore(transcript, from, to);
  const notice = agentSwitchNotice(from, to, resumes && answered);
  const handoffContext = pendingHandoff([...transcript, notice], { agent: to, cwd: session.cwd, resumes });
  acpAgents.release(session.id);
  // A resume scheduled for the old agent's usage limit is not the new agent's to run.
  autoResume.disable(session.id);
  sessions.update(session.id, {
    agent: to,
    // An external agent reports its own options once its session opens; Claude chats have none of these.
    agentState: to === "claude" ? undefined : emptyAgentState(),
    handoffContext,
    promptSuggestion: null,
    // A saved chat still named after its agent would now carry the wrong one.
    ...(session.title === chatAgentLabel(from) ? { title: NEW_CHAT_TITLE } : {}),
    // Claude keeps the options it had in this chat; where it never answered, it starts on the defaults.
    ...(to === "claude" && !answered
      ? {
          options: {
            ...DEFAULT_SESSION_OPTIONS,
            ...(permissionMode && PERMISSION_MODES.has(permissionMode) ? { permissionMode: permissionMode } : {}),
          },
        }
      : to !== "claude" && permissionMode && PERMISSION_MODES.has(permissionMode)
        ? { options: { ...session.options, permissionMode: permissionMode } }
        : {}),
  });
  await emit(session.id, notice);
  acpAgents.for(session)?.ensureStarted().catch((error) => log(`starting ${to} failed: ${String(error)}`));
  return session;
}
