import * as acp from "@agentclientprotocol/sdk";
import {
  CHAT_META,
  HARNESS_NOTIFICATIONS,
  MANAGER_MCP_SERVER_NAME,
  REMOTE_DEVICE_NOTIFICATIONS,
  MANAGER_SYSTEM_PROMPT,
  QUICK_CHAT_SYSTEM_PROMPT,
  SESSION_REPLAY_META,
  PROMPT_ORIGIN_META,
  QUESTION_OPTION_IDS,
  MCP_TOOL_APPROVAL_META,
  type McpToolApproval,
  PROMPT_NOT_SENT_REPLY_META,
  promptNotSent,
  TURN_RECOVERY_META,
  TURN_RECOVERY_NOTIFICATIONS,
  WRAP_UP_HINT,
  MENTION_HINT,
  chatAgentLabel,
  normalizeWrapUp,
  isUntitledChat,
  type HarnessMethod,
  type HarnessRequests,
  type TurnEndMeta,
  type PromptOrigin,
  type SessionWakeUp,
  type TurnResumeKind,
  type ManagerToolName,
} from "@zomfy/protocol";
import type { WorkflowStepContext, WorkflowStepUsage } from "@zomfy/protocol";
import { releaseFinishedTurn, runClaudeTurn, type StepOptions } from "./claude-turn.ts";
import { WorktreeClaims } from "./worktree-claims.ts";
import { finishWorktree } from "./worktree-finish.ts";
import { hostingContext } from "./handlers/hosting-handlers.ts";
import { layoutAwareHooks, layoutHookTargets, runRepoSetup } from "./project-hooks.ts";
import { restoreFreedWorkspace } from "./worktree-cleanup.ts";
import { HELPER_RESULT_SCHEMA, helperResult, reportIn, splitWorkHint } from "./split-work.ts";
import { SplitStore } from "./split-store.ts";
import { SplitCoordinator } from "./split-coordinator.ts";
import { ChildReports } from "./child-reports.ts";
import { CliConversations } from "./cli-conversations.ts";
import { hostPath } from "./tui-agent-detection.ts";
import { TurnAutoResume } from "./turn-auto-resume.ts";
import { recoveryPrompt } from "./turn-recovery.ts";
import { detectUsageLimit } from "./usage-limit.ts";
import { explainClaudeFailure, isClaudeSignedOut, signedOutNotice } from "./claude-executable.ts";
import { registerTurnRecoveryHandlers } from "./handlers/turn-recovery-handlers.ts";
import { AcpAgentSessions } from "./acp-agent-sessions.ts";
import { chatAgentLaunch, claudeChromeOn } from "./chat-agent-launch-settings.ts";
import { adoptAgentTitle, promptTitle, refreshClaudeThreadTitle, summarizeThreadTitle } from "./thread-title.ts";
import { hostingAccounts } from "./hosting-account-service.ts";
import { noteSlashCommands } from "./claude-catalog.ts";
import { expandMcpMentionsInPrompt } from "./mcp-mentions.ts";
import { liveClaudeQueries } from "./live-claude-queries.ts";
import { BackgroundTaskMarks } from "./background-task-marks.ts";
import { HeldWakeUps } from "./held-wake-ups.ts";
import { PROCESS_GONE_META, stopsOpenToolCalls, stoppedToolCallUpdates } from "./stopped-tool-calls.ts";
import type { SessionRecord, SessionRegistry } from "./session-registry.ts";
import { SessionMover } from "./session-move.ts";
import type { TerminalManager } from "./terminal-manager.ts";
import type { StepToolUse, HandlerContext } from "./handlers/handler-context.ts";
import { registerAutomationHandlers } from "./handlers/automation-handlers.ts";
import { registerBotHandlers } from "./handlers/bot-handlers.ts";
import { registerChatAgentHandlers } from "./handlers/chat-agent-handlers.ts";
import { registerSecretHandlers } from "./handlers/secret-handlers.ts";
import { secrets } from "./secret-service.ts";
import { secretRedactor } from "./secret-redaction.ts";
import { registerFileHandlers } from "./handlers/file-handlers.ts";
import { registerLspHandlers } from "./handlers/lsp-handlers.ts";
import { registerGitHandlers } from "./handlers/git-handlers.ts";
import { registerHostingHandlers } from "./handlers/hosting-handlers.ts";
import { registerPortHandlers } from "./handlers/port-handlers.ts";
import { registerQuickOpenHandlers } from "./handlers/quick-open-handlers.ts";
import { registerSessionHandlers } from "./handlers/session-handlers.ts";
import { registerChatStatusHandlers } from "./handlers/chat-status-handlers.ts";
import { registerSessionNoteHandlers } from "./handlers/session-note-handlers.ts";
import { registerChatAttachmentHandlers } from "./handlers/chat-attachment-handlers.ts";
import { registerSettingsHandlers } from "./handlers/settings-handlers.ts";
import { registerProjectCatalogHandlers } from "./handlers/project-catalog-handlers.ts";
import { registerWorkflowHandlers } from "./handlers/workflow-handlers.ts";
import { registerSideChatHandlers } from "./handlers/side-chat-handlers.ts";
import { registerTerminalHandlers } from "./handlers/terminal-handlers.ts";
import { registerWorkspaceHandlers } from "./handlers/workspace-handlers.ts";
import type { WorkspaceManager } from "./workspace-manager.ts";
import { registerTodoHandlers } from "./handlers/todo-handlers.ts";
import { registerSkillHandlers } from "./handlers/skill-handlers.ts";
import { registerSshConnectionHandlers } from "./handlers/ssh-connection-handlers.ts";
import { createTerminalTools } from "./terminal-agent-tools.ts";
import { TerminalScreens } from "./terminal-screen.ts";
import { registerPluginHandlers } from "./handlers/plugin-handlers.ts";
import { registerVoiceHandlers } from "./handlers/voice-handlers.ts";
import { managerMcp, type ManagerRoute } from "./manager-mcp-server.ts";
import { presetMcpServers } from "./connector-presets.ts";
import { projectToolRefusal, projectToolsOffNote } from "./project-agent-tools.ts";
import { ManagerRouting, autoAllowedManagerTools } from "./manager-routing.ts";
import { log } from "./log.ts";
import { promptCacheTtlMs } from "./prompt-cache-ttl.ts";
import { expandThreadMentionsInPrompt, lastReply, mentionsSidebar, type MentionLookup } from "./thread-mentions.ts";
import { holdsMentionLinks, normalizeMentionLinks, skillsNamed, translateMentions, type MentionAgent } from "./mention-translation.ts";
import { discoverSkills } from "./skill-discovery.ts";
import { ConnectionClients } from "./connection-clients.ts";
import { AskEveryClient } from "./ask-every-client.ts";
import { DeviceStore } from "./device-store.ts";
import { envVar, HARNESS_HOME } from "./harness-home.ts";
import { RemoteGateway } from "./remote-gateway.ts";
import { PhoneRelay } from "./phone-relay.ts";
import { relayChannels } from "./relay-channels.ts";
import { readRelayConfig } from "./relay-pairing.ts";
import { registerRemoteDeviceHandlers } from "./handlers/remote-device-handlers.ts";
import { compactTranscript } from "./transcript-compaction.ts";
import { toolCallCommand, toolCallPaths } from "./conversation-messages.ts";

const SPLIT_TOOL = `mcp__${MANAGER_MCP_SERVER_NAME}__split_work`;

/** How a turn ended short, from the notice it left (a usage limit, an error), if it did. */
function turnEndOf(updates: acp.SessionUpdate[]): TurnEndMeta | null {
  for (const update of [...updates].reverse()) {
    const meta = (update as { _meta?: Record<string, unknown> })._meta?.[TURN_RECOVERY_META.turnEnd];
    if (meta && typeof meta === "object") return meta as TurnEndMeta;
  }
  return null;
}

/** One agent app shared by every transport, so sessions outlive the connection that made them. */
export function createHarnessAgent(
  workspaces: WorkspaceManager,
  sessions: SessionRegistry,
  terminals: TerminalManager,
  options: { remoteGateway?: boolean } = {},
): acp.AgentApp {
  const clients = new Set<acp.AgentContext>();
  /** Maps a request's `ctx.client` to its window's connection client (see connection-clients.ts). */
  const connectionClients = new ConnectionClients();
  const pendingTurns = new Map<string, AbortController>();
  // The TTL each Claude chat's last cache write had (prompt-cache-ttl.ts); the glow ends with it.
  const measuredCacheTtls = new Map<string, number>();
  /** What a project or thread chip names on this host (thread-mentions.ts). */
  const mentionLookup = async (sessionId: string): Promise<MentionLookup> => {
    const { projects, workspaces: trees } = await workspaces.snapshot();
    const projectId = projectOfSession(sessionId)?.id ?? null;
    const treeName = (w: (typeof trees)[number]) => w.displayName ?? w.name;
    return {
      projectPath: (name) =>
        (projects.find((p) => (p.displayName ?? p.name) === name) ?? projects.find((p) => p.name === name))?.path ?? null,
      threadLastReply: async (id) => (sessions.get(id) ? lastReply(await sessions.transcript(id)) : null),
      run: async (id) => {
        const run = await ctx.services.workflowRun?.(id);
        if (!run) return null;
        const step = run.workflow.nodes.find((n) => n.id === run.currentNodeId)?.label ?? null;
        return { status: run.status, step, waitingFor: run.waiting?.secret ? null : (run.waiting?.question ?? null) };
      },
      worktree: (id) => {
        const tree = trees.find((w) => w.id === id);
        return tree ? { name: treeName(tree), path: tree.path, branch: tree.branch } : null;
      },
      branchWorktree: (branch) => {
        const tree = trees.find((w) => w.branch === branch && (!projectId || w.projectId === projectId));
        return tree ? { name: treeName(tree), path: tree.path } : null;
      },
    };
  };
  /** The SKILL.md of each skill a prompt names, found with the host's skill discovery (mention-sigils.md). */
  const skillFilesFor = async (sessionId: string, prompt: acp.ContentBlock[]): Promise<Map<string, string>> => {
    const names = skillsNamed(prompt);
    if (names.length === 0) return new Map();
    const project = projectOfSession(sessionId);
    const found = await discoverSkills(project ? [project] : []).catch(() => null);
    const files = new Map<string, string>();
    for (const name of names) {
      const skill = found?.skills.find((s) => s.name === name);
      if (skill) files.set(name, skill.skillFilePath);
    }
    return files;
  };
  /** Until when the chat's prompt cache stays warm, counted from now (docs/specs/composer-waiting-glow.md). */
  const cacheWarmUntil = (session: SessionRecord, env: Record<string, string | undefined> = process.env): number =>
    Date.now() + promptCacheTtlMs(session.agent, measuredCacheTtls.get(session.id), { ...process.env, ...env });
  const managerRouting = new ManagerRouting();
  /** Tools the daemon serves itself (a workflow step's spawn_agents); the rest go to a window. */
  const localTools = new Map<ManagerToolName, { route: ManagerRoute; offeredTo: (sessionId: string) => boolean }>();
  managerMcp.setRoute(async (caller, tool, args) => {
    const at = Date.now();
    const done = await (localTools.get(tool)?.route ?? managerRouting.route)(caller, tool, args);
    // The chat this call prompted reports back to the caller when its turn stops (child-threads-report-home.md).
    if (!done.isError) {
      const prompted = tool === "send_prompt" ? args.sessionId : (tool === "create_session" || tool === "create_workspace") && typeof args.prompt === "string" && args.prompt ? (done.result as { sessionId?: unknown } | null)?.sessionId : undefined;
      if (typeof prompted === "string") childReports.launched(caller, prompted, at);
    }
    return done;
  });
  managerMcp.setStepToolOffers((sessionId, tool) => localTools.get(tool)?.offeredTo(sessionId) ?? false);
  /** Chats whose permission asks are answered "allow" for the person (a workflow's steps). */
  const autoApprove = new Set<string>();
  // Made before anything that uses it; what it is given is only called once turns and tools run.
  // A thread's folder of repositories runs each worktree repository's own hooks (docs/specs/multi-repo-projects.md).
  const { runSetupHook, runArchiveHook, hasSetup } = layoutAwareHooks((path) => workspaces.workspaceAt(path));
  const splits = new SplitCoordinator({
    sessions,
    workspaces,
    pendingTurns,
    isStepTurn: (sessionId) => stepTurns.has(sessionId),
    leaving: (sessionId) => finishing.has(sessionId) || mover.hasPending(sessionId),
    autoApprove,
    cliHasConversation: (sessionId) => cli.has(sessionId),
    notice: (sessionId, title) => void emit(sessionId, { sessionUpdate: "notice", severity: "info", title }).catch(() => undefined),
    // The window shows the plan (the goal, each part's task and files) from the request's input.
    confirm: async (sessionId, input) => {
      sessions.update(sessionId, { status: "needs-you" });
      try {
        const answer = await askAnyClient({
          sessionId,
          toolCall: { toolCallId: crypto.randomUUID(), title: "Split work", kind: "other", rawInput: input, _meta: { [CHAT_META.toolName]: SPLIT_TOOL } },
          options: [
            { kind: "allow_once", name: "Split it", optionId: "allow" },
            { kind: "reject_once", name: "Don't split", optionId: "reject" },
          ],
        });
        return answer.outcome.outcome === "selected" && answer.outcome.optionId === "allow";
      } finally {
        if (pendingTurns.has(sessionId)) sessions.update(sessionId, { status: "working" });
      }
    },
    // Never in place of a turn already running: prompt() would stop it.
    startTurn: async (sessionId, text, origin) => {
      if (pendingTurns.has(sessionId)) return "not-sent";
      const reply = await prompt({ sessionId, prompt: [{ type: "text", text }] }, askAnyClient, null, undefined, origin);
      return promptNotSent(reply._meta) ? "not-sent" : reply.stopReason;
    },
    runHelperTurn: async (sessionId, text, origin) => {
      const before = (await sessions.transcript(sessionId)).length;
      const turn = await ctx.runStepTurn(sessionId, text, { outputFormat: { type: "json_schema", schema: HELPER_RESULT_SCHEMA } }, origin);
      const result = helperResult(turn.structured);
      const said = result?.summary || turn.text.trim() || agentText((await sessions.transcript(sessionId)).slice(before));
      const ended = turnEndOf((await sessions.transcript(sessionId)).slice(before));
      return {
        text: said,
        stopReason: turn.stopReason,
        ...(result ? { done: result.done } : {}),
        ...(ended?.reason === "usage-limit" ? { why: "it hit the usage limit" } : {}),
      };
    },
    releaseFinishedTurn,
    closeTerminals: (workspaceId) => terminals.closeWorkspace(workspaceId),
    runSetupHook,
    runArchiveHook,
    store: new SplitStore(),
  });
  void splits.recover();
  /** The project a chat works in, for its settings; null for a quick chat or the floating workspace. */
  const projectOfSession = (sessionId: string) => {
    const workspaceId = sessions.get(sessionId)?.workspaceId;
    if (!workspaceId) return null;
    try {
      return workspaces.requireWorkspace(workspaceId).project;
    } catch {
      return null;
    }
  };
  managerMcp.setToolRefusal((sessionId, tool) => projectToolRefusal(projectOfSession(sessionId), tool));
  const claims = new WorktreeClaims({
    projectWorkspaces: () => workspaces.projectWorkspaces(),
    chatsIn: (workspaceId) =>
      sessions
        .list()
        .filter((s) => s.workspaceId === workspaceId)
        .map((s) => ({ id: s.id, busy: pendingTurns.has(s.id) || s.status === "needs-you" })),
    // Listing part worktrees would change the chat's instructions, and so its prompt cache, as they come and go.
    listed: (workspaceId) => !splits.isPartWorktree(workspaceId),
  });
  /** Chats whose worktree was merged this turn: they move to the main checkout and it goes when the turn ends. */
  const finishing = new Map<string, { workspaceId: string; primaryId: string }>();
  localTools.set("finish_worktree", {
    offeredTo: () => true,
    route: async (caller, _tool, args) => {
      const session = sessions.get(caller);
      if (!session) return { result: "Unknown chat.", isError: true };
      if (splits.isHelper(caller)) return { result: "A split_work helper commits on its own branch; the chat that split the work merges it.", isError: true };
      if (splits.running(caller)) return { result: "Parts you split off still run from this worktree; wait for their report first.", isError: true };
      try {
        const done = await finishWorktree(
          {
            requireWorkspace: (id) => workspaces.requireWorkspace(id),
            primaryOf: (projectId) => workspaces.projectWorkspaces().find((w) => w.project.id === projectId && w.workspace.isPrimary)?.workspace,
            hosting: async (cwd) => {
              const { availability, ctx, provider } = await hostingContext(cwd, projectOfSession(caller));
              if (!ctx || !provider) throw new Error(availability.message ?? "No GitHub or GitLab remote to open a pull request on.");
              return { ctx, provider };
            },
          },
          session.workspaceId,
          typeof args.title === "string" ? args.title : undefined,
        );
        if (done.kind === "merged") finishing.set(caller, { workspaceId: done.workspaceId, primaryId: done.primaryId });
        const kept = splits.keptParts(caller);
        const note = kept > 0 ? ` You still have ${kept} kept part${kept === 1 ? "" : "s"} from split_work: bring in what you need, then call manage_split with action "tidy".` : "";
        return { result: done.message + note };
      } catch (error) {
        return { result: error instanceof Error ? error.message : String(error), isError: true };
      }
    },
  });
  /** The terminal running a chat's conversation in the CLI ("Continue in Terminal"), by chat. */
  const cli = new CliConversations((terminalId) => {
    try {
      return terminals.get(terminalId).exitCode !== null;
    } catch {
      return true;
    }
  });
  const childReports = new ChildReports({
    sessions,
    busy: (sessionId) => pendingTurns.has(sessionId),
    blocked: (sessionId) => cli.has(sessionId),
    // Never in place of a turn already running: prompt() would stop it.
    startTurn: async (sessionId, text, origin) => {
      if (pendingTurns.has(sessionId)) return "not-sent";
      const reply = await prompt({ sessionId, prompt: [{ type: "text", text }] }, askAnyClient, null, undefined, origin);
      return promptNotSent(reply._meta) ? "not-sent" : reply.stopReason;
    },
    waitingOn: (sessionId) => asks.waiting().filter((r) => r.sessionId === sessionId).map((r) => r.toolCall.title ?? "a tool call"),
    log,
  });
  // On this host's chats it waits here, with no window needed; chats on other hosts go to a window.
  localTools.set("wait_for_session", {
    offeredTo: () => true,
    route: async (caller, tool, args) => {
      const ids = Array.isArray(args.sessionIds) ? args.sessionIds.filter((id): id is string => typeof id === "string" && !!id) : [];
      if (ids.length === 0 || !ids.every((id) => sessions.get(id))) return managerRouting.route(caller, tool, args);
      if (ids.includes(caller)) return { result: "You cannot wait on your own session.", isError: true };
      const seconds = typeof args.timeoutSeconds === "number" && Number.isFinite(args.timeoutSeconds) ? Math.min(1800, Math.max(1, args.timeoutSeconds)) : 300;
      return { result: await childReports.wait(caller, ids, { timeoutMs: seconds * 1000, all: args.all === true, active: () => pendingTurns.has(caller) }) };
    },
  });
  localTools.set("claim_worktree", {
    offeredTo: () => true,
    route: async (caller, _tool, args) => {
      const session = sessions.get(caller);
      const workspaceId = typeof args.workspaceId === "string" ? args.workspaceId : "";
      const repo = typeof args.repo === "string" ? args.repo.trim() : "";
      if (!session) return { result: "Unknown chat.", isError: true };
      if (splits.isHelper(caller)) return { result: "A split_work helper changes only its own worktree.", isError: true };
      // docs/specs/multi-repo-projects.md: a repository of this thread's own folder becomes a worktree on its branch.
      if (repo && (!workspaceId || workspaceId === session.workspaceId)) {
        if (!session.workspaceId) return { result: "This chat has no worktree of its own.", isError: true };
        try {
          const { workspace, project, repo: claimed } = await workspaces.claimRepo(session.workspaceId, repo);
          const target = layoutHookTargets(project, workspace).find((t) => t.repo.path === claimed.path);
          const failed = target ? await runRepoSetup(project, target.folder, target.repo) : null;
          return {
            result: `${claimed.folder} is now a git worktree of ${claimed.path} on branch ${claimed.branch}; change it there. finish_worktree brings it home with the rest.${failed ? ` Its setup failed: ${failed}` : ""}`,
          };
        } catch (error) {
          return { result: error instanceof Error ? error.message : String(error), isError: true };
        }
      }
      try {
        return { result: claims.claim(caller, session.workspaceId, workspaceId) };
      } catch (error) {
        return { result: error instanceof Error ? error.message : String(error), isError: true };
      }
    },
  });
  let knownSessionIds = new Set<string>();
  sessions.onChange((list) => {
    const ids = new Set(list.map((s) => s.id));
    for (const id of knownSessionIds) {
      if (ids.has(id)) continue;
      managerMcp.forgetSession(id);
      managerRouting.forgetSession(id);
      // A deleted chat's split has no one to report to: its helpers stop, their worktrees stay.
      splits.forget(id);
      cli.forget(id);
      mover.forget(id);
    }
    knownSessionIds = ids;
  });

  function broadcast(method: string, params: unknown): void {
    for (const client of clients) void client.notify(method, params).catch(() => undefined);
  }
  workspaces.onChange((state) => broadcast(HARNESS_NOTIFICATIONS.stateChanged, state));
  sessions.onChange((list) => broadcast(HARNESS_NOTIFICATIONS.sessionsChanged, list));
  terminals.onChange((list) => broadcast(HARNESS_NOTIFICATIONS.terminalsChanged, list));
  terminals.onOutput((terminalId, data) =>
    broadcast(HARNESS_NOTIFICATIONS.terminalOutput, { terminalId, data }),
  );
  // Agents read and type into the workspace's terminals (terminal_* tools), as the person watches.
  const screens = new TerminalScreens({ replay: (id) => terminals.replay(id), size: (id) => terminals.size(id) });
  terminals.onOutput((terminalId, data) => screens.feed(terminalId, data));
  terminals.onChange((list) => screens.retain(list.map((t) => t.id)));
  const terminalTools = createTerminalTools({
    terminals,
    screens,
    chat: (sessionId) => {
      const session = sessions.get(sessionId);
      return session?.workspaceId ? { workspaceId: session.workspaceId, title: session.title } : null;
    },
  });
  localTools.set("terminal_list", { offeredTo: () => true, route: async (caller) => terminalTools.list(caller) });
  localTools.set("terminal_read", { offeredTo: () => true, route: (caller, _tool, args) => terminalTools.read(caller, args) });
  localTools.set("terminal_send", { offeredTo: () => true, route: (caller, _tool, args) => terminalTools.send(caller, args) });
  localTools.set("terminal_wait", { offeredTo: () => true, route: (caller, _tool, args) => terminalTools.wait(caller, args) });
  // The call itself is the card: the window draws it from the call's input, so nothing waits here.
  localTools.set("wrap_up", {
    offeredTo: () => true,
    route: async (_caller, _tool, args) =>
      normalizeWrapUp(args)
        ? { result: "Shown to the person as a Next steps card under your reply. Now write your complete answer as the final reply text (not in your thinking, which the person does not see), then end the turn." }
        : { result: "Nothing to show: give personActions, what the person should do next (an empty list when nothing needs them).", isError: true },
  });

  /** Recorded for replay, then sent to every client so a reconnected window sees live turns. */
  const updateListeners = new Set<(sessionId: string, update: acp.SessionUpdate) => void>();
  async function emit(sessionId: string, raw: acp.SessionUpdate): Promise<void> {
    // Saved secrets' values never reach a transcript or a client (docs/specs/agent-secrets.md).
    const update = secretRedactor.deep(raw);
    // A turn or process that stopped leaves its open calls stopped, not running (stopped-tool-calls.md).
    if (stopsOpenToolCalls(update)) {
      for (const stopped of stoppedToolCallUpdates(await sessions.transcript(sessionId))) await emit(sessionId, stopped);
    }
    for (const listener of updateListeners) listener(sessionId, update);
    const seq = await sessions.record(sessionId, update);
    broadcast(acp.methods.client.session.update, { sessionId, update, _meta: { [SESSION_REPLAY_META.seq]: seq } });
  }
  const acpAgents = new AcpAgentSessions(
    sessions,
    emit,
    async (record) => ({
      ...(await hostingAccounts().projectEnv(projectOfSession(record.id))),
      ...(record.agent ? await secrets().envFor(record.agent, projectOfSession(record.id)?.id ?? null) : {}),
      ...chatIdEnv(record.id),
    }),
    (record) => agentInstructions(record.id),
  );
  // A Codex or ACP chat's process stops when it moves; its next turn reopens the conversation there.
  const mover = new SessionMover({ workspaces, sessions, pendingTurns, emit, releaseAgent: (sessionId) => acpAgents.release(sessionId) });
  /** Workflow step turns: their tool policy and result shape, picked up when the turn starts. */
  const stepTurns = new Map<
    string,
    { step: StepOptions; onResult: (r: { text: string; structured: unknown; usage: WorkflowStepUsage; context?: WorkflowStepContext }) => void }
  >();

  /**
   * Starts a recovery turn and returns once it is running; it goes on without any window, and
   * permission asks reach whichever window is open.
   */
  async function startRecovery(sessionId: string, kind: TurnResumeKind): Promise<"started" | "busy" | "gone"> {
    const session = sessions.get(sessionId);
    if (!session) return "gone";
    // A turn would be refused (the CLI has the conversation) or kept waiting (parts are merging).
    if (pendingTurns.has(sessionId) || cli.has(sessionId) || splits.hold(session.workspaceId)) return "busy";
    const blocks = recoveryPrompt(await sessions.transcript(sessionId));
    void prompt({ sessionId, prompt: blocks }, askAnyClient, null, kind).catch(() => undefined);
    return "started";
  }

  const autoResume = new TurnAutoResume(
    sessions,
    async (sessionId) => {
      const outcome = await startRecovery(sessionId, "auto");
      if (outcome === "started") broadcast(TURN_RECOVERY_NOTIFICATIONS.autoResumed, { sessionId });
      return outcome;
    },
    (sessionId) =>
      void emit(sessionId, {
        sessionUpdate: "notice",
        severity: "warning",
        title: "Stopped resuming automatically: the usage limit kept refusing. Resume when you're ready.",
      }).catch(() => undefined),
  );
  autoResume.start();
  // Background tasks die with the daemon whose Claude processes ran them: each chat that had some hears so.
  const backgroundMarks = new BackgroundTaskMarks();
  for (const [sessionId, tasks] of backgroundMarks.takeAll()) {
    if (!sessions.get(sessionId)) continue;
    void emit(sessionId, {
      sessionUpdate: "notice",
      severity: "warning",
      title: `Zomfy restarted, which stopped the background tasks this chat was running: ${tasks.join(", ")}`,
      _meta: { [PROCESS_GONE_META]: true },
    }).catch(() => undefined);
  }

  // What a chat has going after its turn (docs/specs/turn-taking-states.md): its process's live
  // tasks and wake-ups, and the wake-ups the daemon holds for a process that went.
  const liveTasks = new Map<string, string[]>();
  const liveWakeUps = new Map<string, SessionWakeUp[]>();
  const publishBackground = (sessionId: string): void => {
    if (!sessions.get(sessionId)) return;
    const tasks = liveTasks.get(sessionId) ?? [];
    const byId = new Map([...heldWakeUps.list(sessionId), ...(liveWakeUps.get(sessionId) ?? [])].map((w) => [w.id, w]));
    const wakeUps = [...byId.values()].sort((a, b) => (a.at ?? Infinity) - (b.at ?? Infinity));
    const background = tasks.length > 0 || wakeUps.length > 0 ? { tasks, wakeUps } : null;
    if (JSON.stringify(background) !== JSON.stringify(sessions.get(sessionId)?.background ?? null)) sessions.update(sessionId, { background });
  };
  const SCHEDULED_WAKE_UP: PromptOrigin = { kind: "harness-note", title: "Scheduled wake-up" };
  const heldWakeUps = new HeldWakeUps({
    fire: async (sessionId, wakeUp) => {
      const session = sessions.get(sessionId);
      if (!session) return "gone";
      if (pendingTurns.has(sessionId) || cli.has(sessionId) || splits.hold(session.workspaceId)) return "busy";
      void prompt({ sessionId, prompt: [{ type: "text", text: wakeUp.prompt || "Scheduled wake-up" }] }, askAnyClient, null, undefined, SCHEDULED_WAKE_UP).catch(
        (error) => log(`${sessionId} could not take its scheduled wake-up: ${String(error)}`),
      );
      return "started";
    },
    notice: (sessionId, title) => void emit(sessionId, { sessionUpdate: "notice", severity: "warning", title }).catch(() => undefined),
    changed: publishBackground,
  });
  // A restart ended every Claude process: the daemon fires the wake-ups they held, and no task runs.
  for (const record of sessions.all()) {
    if (!record.background) continue;
    const wakeUps = record.background.wakeUps;
    sessions.update(record.id, { background: null });
    if (wakeUps.length > 0) heldWakeUps.hold(record.id, wakeUps, "Zomfy restarted, which ended the Claude process that ran it");
  }

  type Ask =(request: acp.RequestPermissionRequest) => Promise<acp.RequestPermissionResponse>;

  /** The worktree rules, split hint, tools-off note and Next steps hint a chat's agent works by. */
  function worktreeInstructions(sessionId: string): string | null {
    const session = sessions.get(sessionId);
    if (!session) return null;
    const quickChat = workspaces.isScratch(session.workspaceId);
    return (
      [
        // A helper's own instructions say what it may touch; the sibling-worktree rules are for chats.
        quickChat || splits.isHelper(session.id) ? null : claims.prompt(session.workspaceId),
        // Fixed for the chat's life, so it never breaks the prompt cache; a running split's state goes in the turn's own text.
        splits.offered(session.id) && !projectToolRefusal(projectOfSession(session.id), "split_work") ? splitWorkHint(SPLIT_TOOL) : null,
        // Changes only when the person changes the project's settings.
        quickChat || splits.isHelper(session.id) ? null : projectToolsOffNote(projectOfSession(session.id)),
        // A chat's turns end with the person; a helper's and a step's end with whoever started them.
        splits.isHelper(session.id) || stepTurns.has(session.id) ? null : WRAP_UP_HINT,
        // Mentions the chat's replies may carry as chips (docs/specs/workflows-in-chat.md).
        splits.isHelper(session.id) || stepTurns.has(session.id) ? null : MENTION_HINT,
      ]
        .filter((p): p is string => !!p)
        .join("\n\n") || null
    );
  }

  /** What Claude's system prompt adds for the chat; other agents get the same (codex-and-acp-parity.md). */
  function agentInstructions(sessionId: string): string | null {
    const session = sessions.get(sessionId);
    if (!session) return null;
    if (session.role === "manager") return `${MANAGER_SYSTEM_PROMPT}

${MENTION_HINT}`;
    if (workspaces.isScratch(session.workspaceId)) return QUICK_CHAT_SYSTEM_PROMPT;
    return worktreeInstructions(sessionId);
  }

  /**
   * What the daemon answers itself for a Codex or ACP agent, on top of the agent's own mode: every
   * approval in bypassPermissions, and the harness's own tools Claude runs without asking.
   */
  function externalAllowed(session: SessionRecord, request: acp.RequestPermissionRequest): acp.RequestPermissionResponse | null {
    if (request.options.some((option) => option.optionId === QUESTION_OPTION_IDS.answer)) return null;
    const allow = request.options.find((o) => o.kind === "allow_once") ?? request.options.find((o) => o.kind === "allow_always");
    if (!allow) return null;
    const allowed = { outcome: { outcome: "selected" as const, optionId: allow.optionId } };
    if (sessions.get(session.id)?.options.permissionMode === "bypassPermissions") return allowed;
    const mcp = request._meta?.[MCP_TOOL_APPROVAL_META] as McpToolApproval | undefined;
    if (!mcp || mcp.server !== MANAGER_MCP_SERVER_NAME) return null;
    const managerBot = ctx.services.managerBotChat?.(session.id) === true;
    const names = autoAllowedManagerTools(managerBot ? "manager" : session.role, MANAGER_MCP_SERVER_NAME);
    return names.includes(`mcp__${MANAGER_MCP_SERVER_NAME}__${mcp.tool}`) ? allowed : null;
  }

  const ASK_WAIT_MS = 5 * 60_000;
  const BOT_ASK_WAIT_MS = 24 * 60 * 60_000;
  const clientClosed = new Map<acp.AgentContext, Promise<void>>();
  const asks = new AskEveryClient({
    clients: () => clients,
    closed: (client) => clientClosed.get(client) ?? Promise.resolve(),
    broadcast,
    waitMs: ASK_WAIT_MS,
    // A bot chat's ask waits as long as its turn may: its asker answers from the source (bots/daemon.md).
    waitMsFor: (request) => (sessions.get(request.sessionId)?.origin === "bot" ? BOT_ASK_WAIT_MS : null),
  });

  const autoApproved = (request: acp.RequestPermissionRequest): acp.RequestPermissionResponse | null => {
    if (!autoApprove.has(request.sessionId) || request.options.some((option) => option.optionId === QUESTION_OPTION_IDS.answer)) return null;
    const allow = request.options.find((o) => o.kind === "allow_once") ?? request.options.find((o) => o.kind === "allow_always");
    return allow ? { outcome: { outcome: "selected", optionId: allow.optionId } } : null;
  };
  /** Every window and paired phone is asked at once; the first answer wins and the others close their card. */
  const askAnyClient: Ask = async (request) => {
    const { response, unanswered } = await asks.ask(request, pendingTurns.get(request.sessionId)?.signal);
    if (unanswered) {
      await emit(request.sessionId, {
        sessionUpdate: "notice",
        severity: "warning",
        title: `No window was open to approve ${request.toolCall.title ?? "a tool call"}, so it was denied`,
      }).catch(() => undefined);
    }
    return response;
  };

  /**
   * `client` is the window that started the turn (null for automations); manager tool calls route
   * through it. `resumed` marks a recovery turn, whose prompt the transcript shows as a divider.
   * `woken` takes the turn the chat's Claude process started itself when a background task finished:
   * `params.prompt` is the task's notification, shown but not sent (background-task-wake.md).
   */
  async function prompt(
    params: acp.PromptRequest,
    ask: Ask,
    client: acp.AgentContext | null,
    resumed?: TurnResumeKind,
    origin?: PromptOrigin,
    woken = false,
  ): Promise<acp.PromptResponse> {
    // The process already runs that turn: it cannot wait, nor take the place of one already running.
    if (woken && pendingTurns.has(params.sessionId)) return { stopReason: "cancelled" };
    // split_work merging into this chat's folder: the turn starts once that is done.
    const folder = sessions.get(params.sessionId)?.workspaceId ?? null;
    if (!woken && splits.hold(folder)) {
      // Registered while it waits (unless a turn already is), so Stop reaches it.
      const waiting = pendingTurns.has(params.sessionId) ? null : new AbortController();
      if (waiting) pendingTurns.set(params.sessionId, waiting);
      await emit(params.sessionId, { sessionUpdate: "notice", severity: "info", title: "Waiting for the split-off parts to be merged before going on" }).catch(() => undefined);
      // Every prompt waits out every hold, however many arrive meanwhile; a Stop ends the wait.
      const stopped = new Promise<void>((resolve) => waiting?.signal.addEventListener("abort", () => resolve(), { once: true }));
      for (let hold = splits.hold(folder); hold && !waiting?.signal.aborted; hold = splits.hold(folder)) await Promise.race([hold, stopped]);
      if (waiting && pendingTurns.get(params.sessionId) === waiting) pendingTurns.delete(params.sessionId);
      if (waiting?.signal.aborted && !pendingTurns.has(params.sessionId)) {
        sessions.update(params.sessionId, { status: "idle", turnStartedAt: null });
        // Never sent: the window puts the message back in the box.
        return { stopReason: "cancelled", _meta: { ...PROMPT_NOT_SENT_REPLY_META } };
      }
    }
    const session = sessions.get(params.sessionId);
    if (!session) throw new Error(`Unknown session ${params.sessionId}`);
    if (woken && (acpAgents.for(session) || cli.has(session.id))) return { stopReason: "cancelled" };
    // A helper at work on its part: a message now would cut its turn short and keep the part out.
    if (splits.isHelper(session.id) && stepTurns.has(session.id) && pendingTurns.has(session.id)) {
      await emit(session.id, {
        sessionUpdate: "notice",
        severity: "error",
        title: "This chat is working on its part of a split. Talk to the thread it works for; this chat takes messages once its part is done.",
      }).catch(() => undefined);
      return { stopReason: "refusal", _meta: { ...PROMPT_NOT_SENT_REPLY_META } };
    }
    // "Continue in Terminal": while the CLI has the conversation, a second writer would split it.
    if (cli.has(session.id)) {
      await emit(session.id, {
        sessionUpdate: "notice",
        severity: "error",
        title: "This conversation is open in a Claude terminal. Exit claude there (or close that terminal) to continue here.",
      }).catch(() => undefined);
      // The window marked the chat working when it sent the prompt: no turn runs, and the window
      // puts the message back in the box (PROMPT_NOT_SENT_META).
      sessions.update(session.id, { status: "idle", turnStartedAt: null });
      return { stopReason: "refusal", _meta: { ...PROMPT_NOT_SENT_REPLY_META } };
    }

    pendingTurns.get(session.id)?.abort();
    const abort = new AbortController();
    pendingTurns.set(session.id, abort);
    childReports.turnStarted(session.id);
    if (client) managerRouting.noteTurn(session.id, client);

    const text = params.prompt.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n");
    const external = acpAgents.for(session);
    // Send now: the interrupted turn ends (and its last updates land) before this prompt shows.
    await external?.settled();
    // A thread still named New thread takes its name from what is said to it, whatever its agent;
    // harness notes, resumed and woken turns never name it (codex-and-acp-parity.md).
    const autoTitle =
      isUntitledChat(session.title) && !resumed && !woken && origin?.kind !== "harness-note" ? promptTitle(text) : null;
    // Only a thread the person starts gets title work (thread-title-summaries.md), whatever its
    // agent: not a bot's, a workflow's, a split helper's or a side chat's.
    const personStarted = Boolean(
      autoTitle && client && !origin && !session.parentId && !session.sideOf && !session.origin && !session.botId,
    );
    let claudeTranscript: string | undefined;
    sessions.update(session.id, {
      status: "working",
      turnStartedAt: Date.now(),
      promptSuggestion: null,
      // Whatever started it, the turn is the agent's until it ends.
      yourTurnSince: null,
      cacheWarmUntil: null,
      // Orca renames a fresh agent tab after its first message; the agent's own title may replace it.
      ...(autoTitle ? { title: autoTitle, autoTitle, autoTitleSource: "prompt" as const } : {}),
    });
    // A split's report this turn takes from the saved context (the person spoke first) is shown too.
    const report = origin?.kind === "harness-note" || woken ? null : reportIn(session.seedContext);
    if (report) {
      await emit(session.id, {
        sessionUpdate: "user_message_chunk",
        messageId: crypto.randomUUID(),
        content: { type: "text", text: report },
        _meta: { [PROMPT_ORIGIN_META]: { kind: "harness-note", title: "Split work: every part has finished" } },
      });
    }
    const messageId = crypto.randomUUID();
    for (const block of params.prompt) {
      await emit(session.id, {
        sessionUpdate: "user_message_chunk",
        messageId,
        content: block,
        ...(resumed || origin
          ? {
              _meta: {
                ...(resumed ? { [TURN_RECOVERY_META.resumed]: resumed } : {}),
                ...(origin ? { [PROMPT_ORIGIN_META]: origin } : {}),
              },
            }
          : {}),
      });
    }

    const askPermission = async (request: acp.RequestPermissionRequest) => {
      // Answered before the chat is marked as waiting: no window flags it or notifies the person.
      const allowed = autoApproved({ ...request, sessionId: session.id }) ?? (external ? externalAllowed(session, request) : null);
      if (allowed) return allowed;
      sessions.update(session.id, { status: "needs-you", cacheWarmUntil: cacheWarmUntil(session, claudeLaunch.env) });
      try {
        return await ask({ ...request, sessionId: session.id });
      } finally {
        // A Stop answered the ask: the turn is ending, and must not read as working again.
        if (pendingTurns.get(session.id) === abort && !abort.signal.aborted) sessions.update(session.id, { status: "working" });
      }
    };

    // Free space took this worktree's dependencies: its setup script puts them back first, or the agent is told.
    const freedNote = woken
      ? null
      : await restoreFreedWorkspace(
          workspaces,
          session.workspaceId,
          runSetupHook,
          hasSetup,
          (title) => emit(session.id, { sessionUpdate: "notice", severity: "info", title }).catch(() => undefined),
        ).catch((error) => {
          log(`putting back ${session.workspaceId} failed: ${String(error)}`);
          return null;
        });
    // A side chat's seed rides on its first turn only; the transcript shows just what was typed.
    // So does the conversation so far, for an agent that just took the chat over.
    // Read when the prompt goes to the agent: one whose conversation would not reopen is handed it only then.
    let handoff: string | null | undefined;
    // Chips dropped from the sidebar name a project or another thread; the agent reads where and which
    // (docs/specs/thread-and-project-mentions.md). The transcript keeps them as typed.
    // Canonical links (mention-sigils.md): `#` things and connectors become the tokens expanded below.
    const normalized = woken || !holdsMentionLinks(params.prompt)
      ? params.prompt
      : params.prompt.map((b) => (b.type === "text" ? { ...b, text: normalizeMentionLinks(b.text) } : b));
    const mentioned = woken || !mentionsSidebar(normalized) ? normalized : await expandThreadMentionsInPrompt(normalized, await mentionLookup(session.id));
    // Skills and files go to each agent in its own form.
    const skillFiles = woken ? new Map<string, string>() : await skillFilesFor(session.id, mentioned);
    const translate = (blocks: acp.ContentBlock[], agent: MentionAgent) => translateMentions(blocks, { agent, cwd: session.cwd, skillFiles });
    const promptWithSeed = (): acp.ContentBlock[] => {
      // Not sent: the seed waits for the next prompt the agent reads.
      if (woken) return params.prompt;
      handoff = session.handoffContext;
      // `@mcp:` chips reach the agent as an instruction; the transcript keeps them as typed.
      const typed = expandMcpMentionsInPrompt(external ? mentioned : translate(mentioned, "claude"), external ? "other" : "claude");
      // A running split's note goes with every turn while its parts run; it is never stored.
      const seed = [handoff, session.seedContext, splits.turnNote(session.id), freedNote].filter((part) => !!part).join("\n\n");
      if (!seed) return typed;
      sessions.update(session.id, { seedContext: null, handoffContext: null });
      return [{ type: "text", text: seed }, ...typed];
    };
    /** A turn that ended before the agent answered may never have reached it: the handoff goes with the next one. */
    const keepUnansweredHandoff = async (): Promise<void> => {
      // A newer prompt that took this turn's place has already started without it.
      if (!handoff || pendingTurns.get(session.id) !== abort || sessions.get(session.id) !== session || session.handoffContext) return;
      const transcript = await sessions.transcript(session.id);
      const sent = transcript.findLastIndex((u) => u.sessionUpdate === "user_message_chunk" && u.messageId === messageId);
      const answered = transcript.slice(sent + 1).some((u) => u.sessionUpdate === "agent_message_chunk" || u.sessionUpdate === "tool_call");
      if (!answered && sessions.get(session.id) === session && !session.handoffContext) sessions.update(session.id, { handoffContext: handoff });
    };

    // Set by the turn when it ends short (a usage limit, an error); a holder, as a callback writes it.
    const outcome: { end: TurnEndMeta | null } = { end: null };
    // A Stop (not a newer prompt taking over, nor the chat closing) leaves a row that offers Continue.
    const interrupted = async (): Promise<acp.PromptResponse> => {
      await keepUnansweredHandoff();
      if (pendingTurns.get(session.id) !== abort || !sessions.get(session.id)) return { stopReason: "cancelled" };
      const stopped: TurnEndMeta = { reason: "interrupted" };
      await emit(session.id, {
        sessionUpdate: "notice",
        severity: "info",
        title: "Stopped",
        _meta: { [TURN_RECOVERY_META.turnEnd]: stopped },
      }).catch(() => undefined);
      sessions.update(session.id, { status: "idle", turnStartedAt: null, claudeSessionId: session.claudeSessionId, yourTurnSince: Date.now(), cacheWarmUntil: cacheWarmUntil(session, claudeLaunch.env) });
      autoResume.turnEnded(session.id, stopped);
      return { stopReason: "cancelled" };
    };

    const quickChat = workspaces.isScratch(session.workspaceId);
    const managerBot = ctx.services.managerBotChat?.(session.id) === true;
    const worktreePrompt = worktreeInstructions(session.id);
    const claudeLaunch = await chatAgentLaunch("claude");
    try {
      const stopReason = external
        ? await external.prompt(promptWithSeed, abort, askPermission, translate)
        : await runClaudeTurn({
        acpSessionId: session.id,
        state: session,
        prompt: promptWithSeed(),
        messageId,
        abort,
        emit: (update) => emit(session.id, update),
        onQuery: (query) => {
          if (query) liveClaudeQueries.set(session.id, query);
          else liveClaudeQueries.delete(session.id);
        },
        onPermissionMode: (permissionMode) =>
          sessions.update(session.id, { options: { ...session.options, permissionMode } }),
        onSlashCommands: (names, skills) => noteSlashCommands(session.cwd, names, skills),
        // The project's GitHub/GitLab account, over the host's agent variables (docs/specs/project-hosting-accounts.md).
        env: {
          ...claudeLaunch.env,
          ...(await hostingAccounts().projectEnv(projectOfSession(session.id))),
          // The secrets that apply to this chat, as plain variables (docs/specs/agent-secrets.md).
          ...(await secrets().envFor("claude", projectOfSession(session.id)?.id ?? null)),
          ...chatIdEnv(session.id),
        },
        onTranscript: (path) => { claudeTranscript = path; },
        chrome: claudeChromeOn(claudeLaunch, projectOfSession(session.id)),
        askPermission,
        // A quick chat sees its harness tools up front, so it can move itself into a project.
        // Workflow steps see them up front too, for ask_requester.
        // Then the servers the chat was started with (docs/specs/relay-settings.md).
        mcpServers: {
          ...presetMcpServers(session.connectors),
          ...managerMcp.claudeServers(
            session.id,
            session.role === "manager" || session.role === "lead" || quickChat || stepTurns.has(session.id) || managerBot,
          ),
        },
        // A manager bot's chat runs the Manager's own tools without asking, as the Manager chat does.
        allowedTools: autoAllowedManagerTools(managerBot ? "manager" : session.role, MANAGER_MCP_SERVER_NAME),
        ...(session.role === "manager"
          ? { appendSystemPrompt: `${MANAGER_SYSTEM_PROMPT}

${MENTION_HINT}` }
          : quickChat
            ? { appendSystemPrompt: QUICK_CHAT_SYSTEM_PROMPT }
            : worktreePrompt
              ? { appendSystemPrompt: worktreePrompt }
              : {}),
        ...(quickChat ? {} : { worktreeGuards: () => claims.guards(session.id, session.workspaceId) }),
        onTurnEnd: (turnEnd) => (outcome.end = turnEnd),
        onPromptSuggestion: (promptSuggestion) => sessions.update(session.id, { promptSuggestion }),
        attach: woken,
        onWake: (notification, wakeUp) => wakeChat(session.id, notification, wakeUp),
        onBackgroundTasks: (tasks) => {
          backgroundMarks.set(session.id, tasks);
          liveTasks.set(session.id, tasks);
          publishBackground(session.id);
        },
        onWakeUps: (wakeUps) => {
          liveWakeUps.set(session.id, wakeUps);
          publishBackground(session.id);
        },
        onWakeUpsOrphaned: (wakeUps) => {
          liveWakeUps.delete(session.id);
          heldWakeUps.hold(session.id, wakeUps, "its Claude process ended");
        },
        onPromptCacheTtl: (ttl) => measuredCacheTtls.set(session.id, ttl),
        onDefaultEffort: (defaultEffort) => {
          const known = sessions.get(session.id)?.defaultEffort;
          if (known?.model !== defaultEffort.model || known.effort !== defaultEffort.effort) sessions.update(session.id, { defaultEffort });
        },
        ...(stepTurns.get(session.id) ?? {}),
      });
      if (stopReason === "cancelled" || abort.signal.aborted) return await interrupted();
      sessions.update(session.id, {
        status: outcome.end ? "error" : "idle",
        turnStartedAt: null,
        claudeSessionId: session.claudeSessionId,
        yourTurnSince: Date.now(),
        cacheWarmUntil: cacheWarmUntil(session, claudeLaunch.env),
      });
      autoResume.turnEnded(session.id, outcome.end);
      if (!outcome.end && stopReason === "end_turn") {
        if (personStarted) {
          // The agent's own name, where it keeps one to read; then, with the host's switch on, one summary.
          if (external) void external.readTitle().then((name) => { if (name) adoptAgentTitle(sessions, session.id, name); }, () => undefined);
          void summarizeThreadTitle(sessions, session.id, {
            message: text,
            reply: async () => lastReply(await sessions.transcript(session.id)) ?? "",
          });
        }
        const after = sessions.get(session.id);
        if (!external && after?.claudeSessionId && after.autoTitleSource === "prompt") {
          void refreshClaudeThreadTitle(sessions, session.id, {
            id: after.claudeSessionId, cwd: after.cwd, transcriptPath: claudeTranscript, firstTurn: personStarted,
          });
        }
      }
      if (!outcome.end) void continueAfterMove(session.id, ask, client);
      return { stopReason };
    } catch (error) {
      if (abort.signal.aborted) return await interrupted();
      log(`turn failed: ${error instanceof Error ? error.stack : String(error)}`);
      await keepUnansweredHandoff();
      // The failure stays in the transcript, not just this reply, and can offer Retry or Resume.
      const raw = error instanceof Error ? error.message : String(error);
      const limit = external ? undefined : detectUsageLimit({ text: raw });
      const signedOut = !external && !limit && isClaudeSignedOut(raw);
      const title = signedOut ? signedOutNotice(raw) : ((external ? null : explainClaudeFailure(raw)) ?? raw);
      const failed: TurnEndMeta = limit
        ? { reason: "usage-limit", resetsAt: limit.resetsAt }
        : signedOut
          ? { reason: "error", signIn: "claude" }
          : { reason: "error" };
      await emit(session.id, {
        sessionUpdate: "notice",
        severity: "error",
        title,
        _meta: { [TURN_RECOVERY_META.turnEnd]: failed },
      }).catch(() => undefined);
      sessions.update(session.id, { status: "error", turnStartedAt: null, claudeSessionId: session.claudeSessionId, yourTurnSince: Date.now(), cacheWarmUntil: cacheWarmUntil(session, claudeLaunch.env) });
      autoResume.turnEnded(session.id, failed);
      throw error;
    } finally {
      if (pendingTurns.get(session.id) === abort) {
        pendingTurns.delete(session.id);
        asks.withdraw(session.id);
        childReports.turnEnded(session.id);
      }
      claims.release(session.id);
      if (finishing.has(session.id)) void finishAfterTurn(session.id);
      void mover.followAfterTurn(session.id).catch((error) => log(`${session.id} could not follow its project: ${String(error)}`));
    }
  }

  /** A background task finished after the chat's turn: the chat takes the turn its process started. */
  function wakeChat(sessionId: string, notification: string, wakeUp?: SessionWakeUp): void {
    // A scheduled wake-up shows its prompt as a note; a task's notification shows as itself.
    const shown = notification || wakeUp?.prompt || "";
    const text: acp.ContentBlock[] = shown ? [{ type: "text", text: shown }] : [];
    const origin = !notification && wakeUp ? SCHEDULED_WAKE_UP : undefined;
    void prompt({ sessionId, prompt: text }, askAnyClient, null, undefined, origin, true).catch((error) =>
      log(`${sessionId} could not take its woken turn: ${String(error)}`),
    );
  }

  const app = acp
    .agent({ name: "zomfy" })
    .onConnect((connection) => {
      clients.add(connection.client);
      connectionClients.add(connection.client);
      clientClosed.set(connection.client, connection.closed.then(() => undefined, () => undefined));
      asks.connected(connection.client);
      void connection.closed.finally(() => {
        clients.delete(connection.client);
        connectionClients.delete(connection.client);
        clientClosed.delete(connection.client);
        managerRouting.forgetClient(connection.client);
      });
    })
    .onRequest("initialize", (ctx) => {
      managerRouting.noteInitialize(connectionClients.canonical(ctx.client), ctx.params);
      return {
      protocolVersion: acp.PROTOCOL_VERSION,
      agentCapabilities: {
        loadSession: true,
        promptCapabilities: { embeddedContext: true, image: true },
      },
      agentInfo: { name: "zomfy", title: "Zomfy", version: "0.0.1" },
      };
    })
    .onRequest("authenticate", () => ({}))
    .onRequest("session/new", (ctx) => {
      // Outside ACP clients know only a cwd; harness UIs use `_harness/sessions/create`.
      const record = sessions.create({ workspaceId: null, cwd: ctx.params.cwd });
      log(`session ${record.id} in ${ctx.params.cwd}`);
      return { sessionId: record.id };
    })
    .onRequest("session/load", async (ctx) => {
      if (!sessions.get(ctx.params.sessionId)) throw new Error(`Unknown session ${ctx.params.sessionId}`);
      // A harness window takes the replay in the response, one message however long the chat.
      if (ctx.params._meta?.[SESSION_REPLAY_META.inResponse] === true) {
        const { updates, through } = await sessions.snapshot(ctx.params.sessionId, (updates, through) => ({
          updates: compactTranscript(updates),
          through,
        }));
        return { _meta: { [SESSION_REPLAY_META.replayedThrough]: through, [SESSION_REPLAY_META.updates]: updates } };
      }
      // Replay goes only to the client that asked; live updates already reach everyone. Queued
      // whole inside the snapshot, so no live update recorded after it lands in its middle.
      const { sent, through } = await sessions.snapshot(ctx.params.sessionId, (updates, through) => ({
        through,
        sent: compactTranscript(updates).map((update) =>
          ctx.client.notify(acp.methods.client.session.update, {
            sessionId: ctx.params.sessionId,
            update,
            _meta: { [SESSION_REPLAY_META.replay]: true },
          }),
        ),
      }));
      await Promise.all(sent);
      return { _meta: { [SESSION_REPLAY_META.replayedThrough]: through } };
    })
    .onRequest("session/prompt", (ctx) =>
      prompt(ctx.params, askAnyClient, connectionClients.canonical(ctx.client)),
    )
    .onNotification("session/cancel", (ctx) => {
      pendingTurns.get(ctx.params.sessionId)?.abort();
    });

  function handle<M extends HarnessMethod>(
    method: M,
    run: (params: HarnessRequests[M]["params"]) => Promise<HarnessRequests[M]["result"]>,
  ): void {
    // Params come from our own UI over an authenticated socket; the handler validates what it uses.
    app.onRequest(method, (raw: unknown) => (raw ?? {}) as HarnessRequests[M]["params"], async (ctx) => {
      try {
        return await run(ctx.params);
      } catch (error) {
        if (error instanceof acp.RequestError) throw error;
        // Unwrapped errors reach the client as a bare "Internal error"; keep the reason.
        throw new acp.RequestError(-32000, error instanceof Error ? error.message : String(error));
      }
    });
  }

  /** finish_worktree merged this chat's worktree: the chat moves to the main checkout and the worktree goes. */
  async function finishAfterTurn(sessionId: string): Promise<void> {
    const plan = finishing.get(sessionId);
    finishing.delete(sessionId);
    if (!plan) return;
    try {
      await mover.move({ sessionId, workspaceId: plan.primaryId });
      if (sessions.all().some((s) => s.workspaceId === plan.workspaceId)) {
        await emit(sessionId, { sessionUpdate: "notice", severity: "info", title: "Kept the worktree: other chats still work there" });
        return;
      }
      const { workspace, project } = workspaces.requireWorkspace(plan.workspaceId);
      // Its terminals hold the folder open on Windows; they go first.
      terminals.closeWorkspace(plan.workspaceId);
      await runArchiveHook(project, workspace.path);
      await workspaces.removeWorkspace({ workspaceId: plan.workspaceId, deleteBranch: true });
      await emit(sessionId, { sessionUpdate: "notice", severity: "info", title: `Removed the worktree ${workspace.branch ?? workspace.name}` });
    } catch (error) {
      log(`finishing ${sessionId} failed: ${String(error)}`);
      await emit(sessionId, {
        sessionUpdate: "notice",
        severity: "error",
        title: `The work is merged, but the worktree could not be removed: ${error instanceof Error ? error.message : String(error)}`,
      }).catch(() => undefined);
    }
  }

  /** A move the agent asked for mid-turn happens once the turn ends; the chat then carries on there. */
  async function continueAfterMove(sessionId: string, ask: Ask, client: acp.AgentContext | null): Promise<void> {
    try {
      const text = await mover.turnEnded(sessionId);
      if (text) await prompt({ sessionId, prompt: [{ type: "text", text }] }, ask, client, "moved");
    } catch (error) {
      log(`moving ${sessionId} failed: ${String(error)}`);
      await emit(sessionId, {
        sessionUpdate: "notice",
        severity: "error",
        title: `Could not move this chat: ${error instanceof Error ? error.message : String(error)}`,
      }).catch(() => undefined);
    }
  }

  const ctx: HandlerContext = {
    handle,
    workspaces,
    sessions,
    terminals,
    pendingTurns,
    startRecovery,
    autoResume,
    acpAgents,
    broadcast,
    emit,
    asks,
    services: {},
    onSessionUpdate(listener) {
      updateListeners.add(listener);
      return () => updateListeners.delete(listener);
    },
    async runTurn(sessionId, text) {
      const { stopReason } = await prompt({ sessionId, prompt: [{ type: "text", text }] }, askAnyClient, null);
      return stopReason;
    },
    // A chat whose parts are still running stays in the folder they merge into.
    moveSession: (params) => {
      const busy = splits.busy(params.sessionId);
      return busy ? Promise.reject(new Error(`${busy} Move the chat once they are done.`)) : mover.move(params);
    },
    followFolder: (sessionId, cwd) => mover.follow(sessionId, cwd),
    serveTool: (tool, route, offeredTo) => localTools.set(tool, { route, offeredTo }),
    autoApprove,
    cli,
    splitBusy: (sessionId) => splits.busy(sessionId),
    async runStepTurn(sessionId, text, step, origin) {
      let result: { text: string; structured: unknown; usage?: WorkflowStepUsage; context?: WorkflowStepContext } = { text: "", structured: undefined };
      stepTurns.set(sessionId, { step, onResult: (r) => (result = r) });
      // Other agents have no result hook: their reply is what they said this turn.
      const record = sessions.get(sessionId);
      const external = !!record?.agent && record.agent !== "claude";
      // The step's MCP servers (a browser, say) reach other agents too, as servers of their session.
      if (external) acpAgents.setStepServers(sessionId, acpStdioServers(step.mcpServers, await hostPath()));
      const before = (await sessions.transcript(sessionId)).length;
      try {
        const { stopReason } = await prompt({ sessionId, prompt: [{ type: "text", text }] }, askAnyClient, null, undefined, origin);
        const turn = (await sessions.transcript(sessionId)).slice(before);
        if (external) {
          const used = record ? acpAgents.for(record)?.lastUsage : null;
          result = {
            text: agentText(turn),
            structured: undefined,
            ...(used ? { usage: used } : {}),
          };
        }
        return { stopReason, ...result, tools: stepToolUse(turn) };
      } finally {
        stepTurns.delete(sessionId);
      }
    },
    workspaceRoot(workspaceId) {
      const root = workspaces.workspacePath(workspaceId);
      if (!root) throw new Error(`Unknown workspace ${workspaceId}`);
      return root;
    },
  };
  localTools.set("split_work", { offeredTo: (sessionId) => splits.offered(sessionId), route: (caller, _tool, args) => splits.call(caller, args) });
  // A chat whose parts are still running stays in the folder they merge into.
  localTools.set("move_chat", {
    offeredTo: () => true,
    route: (caller, tool, args) =>
      splits.isHelper(caller)
        ? Promise.resolve({ result: "A split_work helper stays in its own worktree.", isError: true })
        : splits.running(caller)
          ? Promise.resolve({ result: "Parts you split off still merge into this folder; move once their report is in (or stop them with manage_split).", isError: true })
          : managerRouting.route(caller, tool, args),
  });
  localTools.set("manage_split", { offeredTo: (sessionId) => splits.manageOffered(sessionId), route: (caller, _tool, args) => splits.manage(caller, args) });

  // One register function per area, so each area's handlers live (and change) in their own file.
  for (const register of [
    registerWorkspaceHandlers,
    registerSessionHandlers,
    registerSessionNoteHandlers,
    registerChatAttachmentHandlers,
    registerTerminalHandlers,
    registerFileHandlers,
    registerGitHandlers,
    registerHostingHandlers,
    registerPortHandlers,
    registerSettingsHandlers,
    registerQuickOpenHandlers,
    registerChatAgentHandlers,
    registerSecretHandlers,
    registerTodoHandlers,
    registerSideChatHandlers,
    registerAutomationHandlers,
    registerBotHandlers,
    registerSkillHandlers,
    registerPluginHandlers,
    registerVoiceHandlers,
    registerTurnRecoveryHandlers,
    registerProjectCatalogHandlers,
    registerWorkflowHandlers,
    registerLspHandlers,
    registerSshConnectionHandlers,
    registerChatStatusHandlers,
  ]) {
    register(ctx);
  }

  // Phones on the LAN or a tailnet (docs/specs/mobile/pairing.md): ACP clients of this same agent.
  // Through Zomfy Relay too (docs/specs/mobile/relay.md), on the link the bots connector keeps.
  const deviceStore = new DeviceStore();
  let phoneRelay: PhoneRelay | null = null;
  const gateway = new RemoteGateway({
    store: deviceStore,
    connect: (stream) => app.connect(stream),
    onChange: (snapshot) => {
      broadcast(REMOTE_DEVICE_NOTIFICATIONS.devicesChanged, snapshot);
      phoneRelay?.devicesChanged();
    },
    relayRoute: () => phoneRelay?.route() ?? null,
    // ZOMFY_REMOTE_BIND=127.0.0.1 keeps it on this computer (previews, the Android Emulator).
    ...(envVar("REMOTE_BIND") ? { bindHostname: envVar("REMOTE_BIND") } : {}),
  });
  phoneRelay = new PhoneRelay({ gateway, store: deviceStore, relayConfig: () => readRelayConfig(HARNESS_HOME), log });
  phoneRelay.attach(relayChannels);
  registerRemoteDeviceHandlers(handle, gateway, options.remoteGateway === true);

  return app;
}

/**
 * A step's stdio MCP servers in ACP's shape. On Windows anything but a program (npx is npx.cmd) only
 * starts through cmd; `PATH` is the host's full one, which the daemon's own may lack.
 */
/**
 * The chat's own id, for what its agent runs: a preview it starts reports the person's UI feedback
 * back to this chat (docs/specs/dev-feedback-overlay.md).
 */
export function chatIdEnv(sessionId: string): Record<string, string> {
  return { ZOMFY_SESSION_ID: sessionId };
}

function acpStdioServers(servers: StepOptions["mcpServers"], PATH: string): acp.McpServer[] {
  return Object.entries(servers ?? {}).flatMap(([name, server]): acp.McpServer[] => {
    if (!("command" in server) || (server.type && server.type !== "stdio")) return [];
    const args = server.args ?? [];
    const env = Object.entries(server.env ?? {}).map(([key, value]) => ({ name: key, value }));
    const program = process.platform === "win32" && /\.exe$/i.test(Bun.which(server.command, { PATH }) ?? server.command);
    return [process.platform === "win32" && !program ? { name, command: "cmd.exe", args: ["/d", "/c", server.command, ...args], env } : { name, command: server.command, args, env }];
  });
}

/** Files a stretch of transcript read and edited, and the commands it ran. */
function stepToolUse(updates: acp.SessionUpdate[]): StepToolUse {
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

/** The agent's own words in a stretch of transcript, as one text. */
function agentText(updates: acp.SessionUpdate[]): string {
  return updates
    .flatMap((u) => (u.sessionUpdate === "agent_message_chunk" && u.content.type === "text" ? [u.content.text] : []))
    .join("");
}
