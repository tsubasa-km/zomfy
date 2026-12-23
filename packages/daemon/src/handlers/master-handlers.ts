import type * as acp from "@agentclientprotocol/sdk";
import { MASTER_METHODS, TURN_RECOVERY_META, type Master, type TurnEndMeta } from "@zomfy/protocol";
import type { Failure } from "@zomfy/relay-contract";
import type { HandlerContext } from "./handler-context.ts";
import { MasterService, adoptableConversation, type MasterServiceChats } from "../master-service.ts";
import type { MasterTurnResult } from "../master-deliveries.ts";
import { toolAutomationInput } from "../master-automations.ts";
import { conversationRef, turnPrLinks } from "../master-turn-extras.ts";
import { git } from "../git-cli.ts";
import { DEFAULT_SESSION_OPTIONS } from "../session-registry.ts";
import { HARNESS_HOME } from "../harness-home.ts";
import { log } from "../log.ts";
import { relayChannels } from "../relay-channels.ts";
import { turnReply } from "../turn-transcript.ts";
import { liveClaudeQueries } from "../live-claude-queries.ts";
import { releaseFinishedTurn } from "../claude-turn.ts";
import { changeChatAgent } from "./chat-agent-change.ts";

/** Where a fresh start was: the agent has nothing above it in mind (docs/specs/master/overview.md#one-conversation). */
export const FRESH_START_NOTICE: acp.SessionUpdate = {
  sessionUpdate: "notice",
  severity: "info",
  title: "Fresh start",
};

/** The turn's last assistant message: what it said after its last tool call, else all it said. Its next steps are not posted. */
export function lastAgentMessage(updates: acp.SessionUpdate[]): string {
  const lastTool = updates.findLastIndex((u) => u.sessionUpdate === "tool_call" || u.sessionUpdate === "tool_call_update");
  return turnReply(updates.slice(lastTool + 1)).text.trim() || turnReply(updates).text.trim();
}

/** How a turn ended short, from the notice it left, as a typed failure. */
export function turnFailure(updates: acp.SessionUpdate[]): Failure | undefined {
  for (const update of [...updates].reverse()) {
    const meta = (update as { _meta?: Record<string, unknown> })._meta?.[TURN_RECOVERY_META.turnEnd] as TurnEndMeta | undefined;
    if (!meta || typeof meta !== "object") continue;
    if (meta.reason === "usage-limit") return { category: "usage_limit", ...(meta.resetsAt ? { resetsAt: meta.resetsAt } : {}) };
    if (meta.reason === "error") {
      const title = update.sessionUpdate === "notice" ? (update as { title?: string }).title : undefined;
      return { category: "agent_error", ...(title ? { message: title.slice(0, 1000) } : {}) };
    }
    return undefined;
  }
  return undefined;
}

/** How the turn after transcript index `before` went. */
async function turnResult(ctx: HandlerContext, sessionId: string, before: number, stopReason: string, thrown?: unknown): Promise<MasterTurnResult> {
  const updates = (await ctx.sessions.transcript(sessionId)).slice(before);
  const failure =
    stopReason === "cancelled"
      ? undefined
      : (turnFailure(updates) ??
        (thrown !== undefined
          ? { category: "agent_error" as const, message: String((thrown as Error)?.message ?? thrown).slice(0, 1000) }
          : stopReason === "refusal"
            ? { category: "agent_error" as const, message: "The chat could not take the message now" }
            : undefined));
  const text = lastAgentMessage(updates);
  const prLinks = turnPrLinks(updates, text);
  return { stopReason, text, ...(failure ? { failure } : {}), ...(prLinks.length ? { prLinks } : {}) };
}

/** Whether `headSha` is the workspace's HEAD or one of its ancestors (the worker went on since). */
async function atCommit(cwd: string, headSha: string): Promise<boolean> {
  try {
    const head = (await git(cwd, ["rev-parse", "HEAD"])).trim();
    if (head.startsWith(headSha)) return true;
    await git(cwd, ["merge-base", "--is-ancestor", headSha, "HEAD"]);
    return true;
  } catch {
    return false;
  }
}

/** Master chats on the real session registry: turns run like an automation's, with no window needed. */
export function masterChats(ctx: HandlerContext): MasterServiceChats {
  const { sessions, folders, pendingTurns, runTurn } = ctx;
  return {
    create(master: Master, init) {
      const cwd = folders.folderPath(master.homeFolderId);
      if (!cwd) throw new Error(`${master.name}'s home workspace is gone`);
      return sessions.create({
        folderId: master.homeFolderId,
        cwd,
        title: init.title,
        origin: "master",
        ...(init.from ? { masterFrom: init.from } : {}),
        options: { ...DEFAULT_SESSION_OPTIONS, permissionMode: init.permissionMode ?? master.permissionMode, model: master.model },
        ...(master.agent !== "claude" ? { agent: master.agent } : {}),
      }).id;
    },
    exists: (sessionId) => sessions.get(sessionId) !== undefined,
    busy: (sessionId) => pendingTurns.has(sessionId),
    async waitIdle(sessionId) {
      while (pendingTurns.has(sessionId)) await Bun.sleep(250);
    },
    async run(sessionId, text): Promise<MasterTurnResult> {
      const before = (await sessions.transcript(sessionId)).length;
      let stopReason: string;
      let thrown: unknown;
      try {
        stopReason = await runTurn(sessionId, text);
      } catch (error) {
        stopReason = "error";
        thrown = error;
      }
      return turnResult(ctx, sessionId, before, stopReason, thrown);
    },
    stop: (sessionId) => pendingTurns.get(sessionId)?.abort(),
    adoptable: () => adoptableConversation(sessions.list()),
    async follow(sessionId, master) {
      const session = sessions.get(sessionId);
      if (!session) return;
      if (session.agent !== master.agent) await changeChatAgent(ctx, sessionId, master.agent);
      if (session.options.model !== master.model) {
        await liveClaudeQueries.get(sessionId)?.setModel(master.model ?? undefined);
        sessions.update(sessionId, { options: { ...session.options, model: master.model } });
      }
    },
    inHome: (sessionId, master) => sessions.get(sessionId)?.folderId === master.homeFolderId,
    async moveHome(sessionId, master) {
      // The same move as finish_worktree's: once no turn runs, the chat, its Claude conversation and its folder go home.
      while (pendingTurns.has(sessionId)) await Bun.sleep(250);
      await ctx.moveSession({ sessionId, folderId: master.homeFolderId });
    },
    async fresh(sessionId) {
      // Claude's process may outlive the finished turn (a prompt suggestion, background tasks, a
      // wake-up): it would start a turn in the old context, or write its suggestion back after the clear.
      await releaseFinishedTurn(sessionId);
      if (pendingTurns.has(sessionId)) throw new Error("Wait for the turn to end before a fresh start");
      ctx.acpAgents.release(sessionId);
      ctx.autoResume.disable(sessionId);
      sessions.update(sessionId, {
        claudeSessionId: null,
        agentSessionIds: {},
        codexThreadConnection: undefined,
        handoffContext: null,
        seedContext: null,
        promptSuggestion: null,
      });
      await ctx.emit(sessionId, FRESH_START_NOTICE);
    },
    mark: async (sessionId) => (await sessions.transcript(sessionId)).length,
    resultSince: (sessionId, at) => turnResult(ctx, sessionId, at, "end_turn"),
    async prWorker(branch, headSha) {
      const state = await folders.snapshot();
      for (const folder of state.folders.filter((w) => w.branch === branch)) {
        const cwd = folders.folderPath(folder.id);
        if (!cwd || !(await atCommit(cwd, headSha))) continue;
        // The newest chat in that worktree, a helper (or the Master's own chat) before any other.
        const chats = sessions
          .list()
          .filter((s) => s.folderId === folder.id && !s.sideOf)
          .sort((a, b) => Number(b.origin === "master" || !!b.parentId) - Number(a.origin === "master" || !!a.parentId) || (b.lastActivityAt ?? b.createdAt) - (a.lastActivityAt ?? a.createdAt));
        if (chats[0]) return chats[0].id;
      }
      return null;
    },
  };
}

export function registerMasterHandlers(ctx: HandlerContext): void {
  const { handle, folders, broadcast, sessions } = ctx;
  const service = new MasterService({
    home: HARNESS_HOME,
    folders: {
      folderPath: (id) => folders.folderPath(id),
      homeAtPath: (path) => folders.folderAtPath(path, false),
      async leaveProject(id) {
        if (!(await folders.snapshot()).folders.some((w) => w.id === id && w.projectId)) return false;
        await folders.leaveProject(id);
        return true;
      },
    },
    remoteHost: ctx.remoteHost,
    chats: masterChats(ctx),
    broadcast,
    log,
    asks: ctx.asks,
    channels: relayChannels,
  });
  if (ctx.services.automations) service.setAutomations(ctx.services.automations);
  // A Master turn's activity, and the person's words in a Slack-linked chat.
  ctx.onSessionUpdate((sessionId, update) => {
    if (sessions.get(sessionId)?.origin === "master") service.sessionUpdate(sessionId, update);
  });
  // Turns a Master chat runs on its own, and the workers a linked chat started.
  const lastStatus = new Map<string, string>();
  sessions.onChange((list) => {
    const children = new Map<string, { sessionId: string; title: string; status: string }[]>();
    for (const session of list) {
      if (session.origin === "master" && lastStatus.get(session.id) !== session.status) {
        lastStatus.set(session.id, session.status);
        service.deliveries.status(session.id, session.status);
      }
      if (session.parentId) {
        const running = session.status === "working" || session.status === "needs-you";
        const entry = children.get(session.parentId) ?? [];
        if (running) entry.push({ sessionId: session.id, title: session.title, status: session.status });
        children.set(session.parentId, entry);
      }
    }
    for (const [parentId, workers] of children) service.deliveries.workers(parentId, workers);
  });
  // The Master saves its own schedules and triggers from its chats.
  ctx.serveTool(
    "create_master_automation",
    async (caller, _tool, args) => {
      const automations = ctx.services.automations;
      const master = sessions.get(caller)?.origin === "master" ? service.get() : null;
      if (!master || !automations) return { result: "Only a chat with the Master can save a Master automation.", isError: true };
      try {
        const conversation = service.deliveries.conversationOf(caller);
        const input = toolAutomationInput(master, args, { threadRef: conversation ? conversationRef(conversation) : null });
        const saved = automations.create(input);
        const when = saved.nextRunAt ? ` Next run: ${new Date(saved.nextRunAt).toString()}.` : "";
        return { result: `Saved "${saved.name}" (${saved.id}).${when}` };
      } catch (error) {
        return { result: (error as Error).message, isError: true };
      }
    },
    (sessionId) => sessions.get(sessionId)?.origin === "master",
  );
  // The Master's chats get the Manager chat's tools, loaded up front and run without asking.
  ctx.services.masterChat = (sessionId) => sessions.get(sessionId)?.origin === "master";
  // Former bot homes stop being projects; then the desktop computer, and only it, has its Master's home
  // registered and written (docs/specs/master/overview.md).
  void service.prepare().then(
    (master) => master && log(`master: home ready at ${folders.folderPath(master.homeFolderId) ?? master.homeFolderId}`),
    (error: unknown) => log(`master: could not prepare the Master: ${error instanceof Error ? error.message : String(error)}`),
  );
  // Started with the daemon, not a window: a paired host answers while no window is open.
  try {
    service.start();
  } catch (error) {
    log(`master: the connector failed to start: ${String(error)}`);
  }

  handle(MASTER_METHODS.masterGet, async () => ({ master: service.get() }));
  handle(MASTER_METHODS.masterUpdate, (p) => service.update(p.patch));
  handle(MASTER_METHODS.masterPause, async (p) => service.pause(p.paused));
  handle(MASTER_METHODS.masterAskers, async (p) => service.setAskers(p.source, p.askers));
  handle(MASTER_METHODS.masterAccessRequests, async () => ({ requests: service.accessRequests() }));
  handle(MASTER_METHODS.masterAnswerAccessRequest, async (p) => {
    service.answerAccessRequest(p.id, p.allow);
    return {};
  });
  handle(MASTER_METHODS.relayStatus, async () => service.relayStatus());
  handle(MASTER_METHODS.relayPair, async (p) => service.relayPair(p));
  handle(MASTER_METHODS.relayUnpair, async () => service.relayUnpair());
  handle(MASTER_METHODS.masterConversation, async (p) => service.conversation(p.text, p.fromSessionId));
  handle(MASTER_METHODS.masterFresh, async () => {
    await service.fresh();
    return {};
  });
  handle(MASTER_METHODS.masterNotices, async () => ({ notices: service.notices() }));
  handle(MASTER_METHODS.masterDismissNotice, async (p) => {
    service.dismissNotice(p.id);
    return {};
  });
  handle(MASTER_METHODS.masterAction, async (p) => ({ result: await service.windowAction(p.verb, p.ref, p.args ?? {}) }));
}
