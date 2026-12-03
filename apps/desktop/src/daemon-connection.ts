import * as acp from "@agentclientprotocol/sdk";
import { createWebSocketStream } from "@agentclientprotocol/sdk/experimental/ws-client";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { t } from "@/i18n/i18n";
import {
  AUTOMATION_NOTIFICATIONS,
  CHAT_AGENT_NOTIFICATIONS,
  CHAT_META,
  type QuestionAnswers,
  HARNESS_METHODS,
  promptNotSent,
  HARNESS_NOTIFICATIONS,
  LSP_NOTIFICATIONS,
  type LspEvent,
  MANAGER_METHODS,
  MANAGER_ROUTING_CAPABILITY,
  type AutomationSnapshot,
  type ChatAgentInfo,
  SESSION_REPLAY_META,
  SETTINGS_NOTIFICATIONS,
  TODO_NOTIFICATIONS,
  PROJECT_CATALOG_NOTIFICATIONS,
  WORKFLOW_EXPERIMENT_NOTIFICATIONS,
  WORKFLOW_NOTIFICATIONS,
  type WorkflowExperiment,
  type WorkflowRun,
  type CatalogProject,
  TURN_RECOVERY_NOTIFICATIONS,
  type ChatAgentId,
  type ChatPermissionMode,
  type ChatConnectorPreset,
  type CreateTerminalParams,
  type HarnessMethod,
  type HarnessRequests,
  type HarnessState,
  type HostSettings,
  type ManagerCallParams,
  type Project,
  type SessionInfo,
  type SessionRole,
  type ShellOption,
  type TerminalInfo,
  type TerminalOutput,
  type TodoItem,
  PERMISSION_ASK_META,
  PERMISSION_ASK_NOTIFICATIONS,
  type PermissionAskResolved,
  REMOTE_DEVICE_NOTIFICATIONS,
  type RemoteDevicesSnapshot,
} from "@zomfy/protocol";
import { applyChatUpdate, latestTurnEnd } from "./chat-transcript";
import { WINDOW_ROLE } from "./lib/window-role";
import { EXPIRED_APPROVAL } from "./lib/expired-approval";
import { spliceReplay } from "./lib/replay-splice";
import { workspaceHost } from "./lib/host-lists";
import {
  LOCAL_HOST,
  addSession,
  allProjects,
  findWorkspace,
  batchUpdates,
  batchUntilFrame,
  beginSend,
  endSend,
  forgetHost,
  getState,
  whenState,
  hostLabel,
  markLoaded,
  mergeSessions,
  onSessionTransition,
  rememberHost,
  removeSession,
  selectTerminal,
  selectWorkspace,
  setHarnessState,
  setTerminals,
  updateThreadRecord,
  updateTranscript,
  upsertHost,
  type ChatImage,
  type DaemonVerdict,
  type HostId,
} from "./session-store";
import { applyHostSettings } from "./stores/host-settings-store";
import { getSetting } from "./stores/settings-store";
import { setTodos } from "./stores/inbox-store";
import { setProjectCatalog, startProjectCatalog } from "./stores/project-catalog-store";
import { noteRunChange, offerInterruptedRuns } from "./lib/run-interruptions";
import { upsertWorkflowExperiment } from "./stores/workflow-experiments-store";
import { setChatAgents } from "./lib/chat-agents";
import { runManagerTool } from "./manager/manager-tool-runner";
import { applyAutomationSnapshot } from "./stores/automation-store";
import { notifyAutoResumed } from "./agent-notifications";
import { dispatchLspEvent } from "./lib/lsp/lsp-events";
import { setDevicesSnapshot } from "./stores/devices-store";
import { applyBotsNotification, startBots } from "./stores/bots-store";
import { BOT_NOTIFICATIONS } from "@zomfy/protocol";

interface DaemonInfo {
  url: string;
  token: string;
  protocolPrefix: string;
  /** SSH: the remote's previous daemon had exited, so this connect started a new one. */
  previousExited?: boolean;
}

const connections = new Map<HostId, acp.ClientConnection>();
const connecting = new Map<HostId, Promise<void>>();
/** Approvals this window was asked, by request id; settled when answered or when the ask is gone. */
const pendingPermissions = new Map<string, { sessionId: string; hostId: HostId; askId?: string; settle: (optionId: string | null, answers?: Record<string, string>) => void }>();
/** Asks answered in another window or on a phone, by `${hostId} ${askId}`; one this window draws late closes at once. */
const resolvedAsks = new Set<string>();

/** Another client answered an ask (or the daemon withdrew it): this window's card for it closes. */
function closeResolvedAsk(hostId: HostId, resolved: PermissionAskResolved): void {
  resolvedAsks.add(`${hostId} ${resolved.askId}`);
  if (resolvedAsks.size > 200) resolvedAsks.delete(resolvedAsks.values().next().value!);
  for (const entry of [...pendingPermissions.values()]) {
    if (entry.hostId === hostId && entry.askId === resolved.askId) entry.settle(resolved.optionId, resolved.answers);
  }
}

/** The daemon no longer waits on these (the turn ended, or the link carrying them closed). */
function expirePermissions(match: (entry: { sessionId: string; hostId: HostId }) => boolean): void {
  for (const entry of [...pendingPermissions.values()]) if (match(entry)) entry.settle(null);
}

onSessionTransition(({ session, to }) => {
  if (to === "idle" || to === "error") expirePermissions((e) => e.sessionId === session.id);
});
const loading = new Map<string, Promise<void>>();
// Updates of a transcript being replayed, applied together once the load request returns.
const replayBuffers = new Map<string, acp.SessionNotification[]>();
const terminalOutputListeners = new Map<string, Set<(data: string) => void>>();
const reconnectAttempts = new Map<HostId, number>();
const reconnectTimers = new Map<HostId, ReturnType<typeof setTimeout>>();
/** Hosts the user disconnected while a connect was in flight; that connect must not revive them. */
const userDisconnected = new Set<HostId>();

/** A daemon restarting (an upgrade, a WSL distro waking up) comes back; keep trying with backoff. */
function scheduleReconnect(hostId: HostId): void {
  if (hostId !== LOCAL_HOST && !getState().rememberedHosts.includes(hostId)) return;
  if (reconnectTimers.has(hostId)) return;
  const attempt = (reconnectAttempts.get(hostId) ?? 0) + 1;
  reconnectAttempts.set(hostId, attempt);
  const delay = Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5));
  reconnectTimers.set(
    hostId,
    setTimeout(() => {
      reconnectTimers.delete(hostId);
      void connectHost(hostId);
    }, delay),
  );
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof Event !== "undefined" && error instanceof Event) return t("Could not reach the daemon");
  return String(error);
}

/** The SSH launcher rejects with `{verdict, reason}` JSON; everything else is a plain message. */
function hostFailure(error: unknown): { reason: string; daemon?: DaemonVerdict } {
  const text = describeError(error);
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === "object" && parsed !== null && "reason" in parsed && typeof parsed.reason === "string") {
      const verdict = "verdict" in parsed ? parsed.verdict : null;
      const daemon = verdict === "live" || verdict === "exited" || verdict === "unverifiable" ? verdict : undefined;
      return daemon ? { reason: parsed.reason, daemon } : { reason: parsed.reason };
    }
  } catch {
    // Not JSON: a plain message.
  }
  return { reason: text };
}

export const isSshHost = (hostId: HostId): boolean => hostId.startsWith("ssh:");

/** How to reach each kind of host: the local daemon's file, or a daemon the app starts in WSL. */
function daemonInfo(hostId: HostId): Promise<string> {
  if (!isTauri()) {
    // Browser preview (scripts/preview.ts): its own daemon, handed over at build time; no WSL.
    const preview = import.meta.env.VITE_HARNESS_DAEMON as string | undefined;
    if (hostId === LOCAL_HOST && preview) return Promise.resolve(preview);
    return Promise.reject(new Error(t("{host} needs the desktop app", { host: hostId })));
  }
  if (hostId === LOCAL_HOST) return invoke<string>("ensure_local_daemon");
  if (hostId.startsWith("wsl:")) return invoke<string>("start_wsl_daemon", { distro: hostId.slice(4) });
  if (isSshHost(hostId)) return invoke<string>("start_ssh_daemon", { target: hostId.slice(4) });
  return Promise.reject(new Error(`Unknown host kind: ${hostId}`));
}

/** Idempotent per host: StrictMode runs effects twice, and Retry may be clicked while connecting. */
export function connectHost(hostId: HostId): Promise<void> {
  userDisconnected.delete(hostId);
  if (connections.has(hostId)) return Promise.resolve();
  let pending = connecting.get(hostId);
  if (!pending) {
    pending = openConnection(hostId).finally(() => connecting.delete(hostId));
    connecting.set(hostId, pending);
  }
  return pending;
}

/** Connects this computer and every WSL distro and SSH host the user connected before. */
export function connectAllHosts(): void {
  void connectHost(LOCAL_HOST);
  for (const hostId of getState().rememberedHosts) void connectHost(hostId);
}

/** Closes this window's link to a host; its daemon keeps running (stopped when the app quits). */
export function disconnectHost(hostId: HostId): void {
  if (hostId === LOCAL_HOST) return;
  userDisconnected.add(hostId);
  rememberHost(hostId, false);
  clearTimeout(reconnectTimers.get(hostId));
  reconnectTimers.delete(hostId);
  reconnectAttempts.delete(hostId);
  const conn = connections.get(hostId);
  // Removed first so its close handler does not mark the host offline again.
  connections.delete(hostId);
  conn?.close();
  expirePermissions((e) => e.hostId === hostId);
  if (isSshHost(hostId) && isTauri()) void invoke("disconnect_ssh_host", { target: hostId.slice(4) }).catch(() => undefined);
  forgetHost(hostId);
}

async function openConnection(hostId: HostId): Promise<void> {
  upsertHost(hostId, { connection: { kind: "connecting" } });
  let info: DaemonInfo;
  try {
    info = JSON.parse(await daemonInfo(hostId));
  } catch (error) {
    if (userDisconnected.has(hostId)) return;
    upsertHost(hostId, { connection: { kind: "offline", ...hostFailure(error) } });
    scheduleReconnect(hostId);
    return;
  }
  if (userDisconnected.has(hostId)) return;

  const stream = createWebSocketStream(info.url, { protocols: [info.protocolPrefix + info.token] });
  const opened = acp
    .client({ name: "zomfy-desktop" })
    .onRequest("session/request_permission", (ctx) =>
      // The dashboard pop-out cannot show an approval card; the daemon asks the main window instead.
      WINDOW_ROLE !== "dashboard" ? requestPermission(hostId, ctx.params) : Promise.reject(new Error("This window does not answer approvals")),
    )
    // A manager agent on this host reaching sessions on any host; this window carries the call.
    .onRequest(
      MANAGER_METHODS.managerCall,
      (raw: unknown) => raw as ManagerCallParams,
      (ctx) => runManagerTool(ctx.params),
    )
    .onNotification(
      WORKFLOW_NOTIFICATIONS.workflowRunChanged,
      (raw: unknown) => raw as WorkflowRun,
      (ctx) => noteRunChange(hostId, ctx.params),
    )
    .onNotification(
      WORKFLOW_EXPERIMENT_NOTIFICATIONS.workflowExperimentChanged,
      (raw: unknown) => raw as WorkflowExperiment,
      (ctx) => upsertWorkflowExperiment(hostId, ctx.params),
    )
    .onNotification(
      PROJECT_CATALOG_NOTIFICATIONS.projectCatalogChanged,
      (raw: unknown) => raw as CatalogProject[],
      (ctx) => {
        if (hostId === LOCAL_HOST) setProjectCatalog(ctx.params);
      },
    )
    .onNotification(
      TODO_NOTIFICATIONS.todosChanged,
      (raw: unknown) => raw as TodoItem[],
      (ctx) => {
        if (hostId === LOCAL_HOST) setTodos(ctx.params);
      },
    )
    .onNotification(
      REMOTE_DEVICE_NOTIFICATIONS.devicesChanged,
      (raw: unknown) => raw as RemoteDevicesSnapshot,
      (ctx) => {
        if (hostId === LOCAL_HOST) setDevicesSnapshot(ctx.params);
      },
    )
    .onNotification(
      BOT_NOTIFICATIONS.botsChanged,
      (raw: unknown) => raw,
      (ctx) => {
        if (hostId === LOCAL_HOST) applyBotsNotification(BOT_NOTIFICATIONS.botsChanged, ctx.params);
      },
    )
    .onNotification(
      BOT_NOTIFICATIONS.connectorStatusChanged,
      (raw: unknown) => raw,
      (ctx) => {
        if (hostId === LOCAL_HOST) applyBotsNotification(BOT_NOTIFICATIONS.connectorStatusChanged, ctx.params);
      },
    )
    .onNotification(
      BOT_NOTIFICATIONS.accessRequestsChanged,
      (raw: unknown) => raw,
      (ctx) => {
        if (hostId === LOCAL_HOST) applyBotsNotification(BOT_NOTIFICATIONS.accessRequestsChanged, ctx.params);
      },
    )
    .onNotification(
      BOT_NOTIFICATIONS.noticesChanged,
      (raw: unknown) => raw,
      (ctx) => {
        if (hostId === LOCAL_HOST) applyBotsNotification(BOT_NOTIFICATIONS.noticesChanged, ctx.params);
      },
    )
    .onNotification(
      PERMISSION_ASK_NOTIFICATIONS.resolved,
      (raw: unknown) => raw as PermissionAskResolved,
      (ctx) => closeResolvedAsk(hostId, ctx.params),
    )
    .onNotification("session/update", (ctx) => {
      const replay = replayBuffers.get(ctx.params.sessionId);
      if (replay) replay.push(ctx.params);
      // Streamed chunks are drawn once a frame, however many arrive in it.
      else batchUntilFrame(() => applyChatUpdate(ctx.params));
    })
    .onNotification(
      HARNESS_NOTIFICATIONS.stateChanged,
      (raw: unknown) => raw as HarnessState,
      (ctx) => setHarnessState(hostId, ctx.params),
    )
    .onNotification(
      HARNESS_NOTIFICATIONS.sessionsChanged,
      (raw: unknown) => raw as SessionInfo[],
      (ctx) => mergeSessions(hostId, ctx.params),
    )
    .onNotification(
      HARNESS_NOTIFICATIONS.terminalsChanged,
      (raw: unknown) => raw as TerminalInfo[],
      (ctx) => setTerminals(hostId, ctx.params),
    )
    .onNotification(
      HARNESS_NOTIFICATIONS.terminalOutput,
      (raw: unknown) => raw as TerminalOutput,
      (ctx) => {
        for (const listener of terminalOutputListeners.get(ctx.params.terminalId) ?? []) {
          listener(ctx.params.data);
        }
      },
    )
    .onNotification(
      SETTINGS_NOTIFICATIONS.settingsChanged,
      (raw: unknown) => raw as HostSettings,
      (ctx) => applyHostSettings(hostId, ctx.params),
    )
    .onNotification(
      AUTOMATION_NOTIFICATIONS.automationsChanged,
      (raw: unknown) => raw as AutomationSnapshot,
      (ctx) => applyAutomationSnapshot(hostId, ctx.params),
    )
    .onNotification(
      CHAT_AGENT_NOTIFICATIONS.chatAgentsChanged,
      (raw: unknown) => raw as ChatAgentInfo[],
      (ctx) => setChatAgents(hostId, ctx.params),
    )
    .onNotification(
      TURN_RECOVERY_NOTIFICATIONS.autoResumed,
      (raw: unknown) => raw as { sessionId: string },
      (ctx) => {
        if (WINDOW_ROLE === "main") notifyAutoResumed(ctx.params.sessionId);
      },
    )
    .onNotification(
      LSP_NOTIFICATIONS.lspEvent,
      (raw: unknown) => raw as LspEvent,
      (ctx) => dispatchLspEvent(hostId, ctx.params),
    )
    .connect(stream);
  opened.closed.finally(() => {
    // A stale connection closing late must not tear down its replacement.
    if (connections.get(hostId) !== opened) return;
    connections.delete(hostId);
    // Asks that came over this link died with it; the daemon asks again once a window is back.
    expirePermissions((e) => e.hostId === hostId);
    upsertHost(hostId, {
      connection: {
        kind: "offline",
        reason: t("Lost contact with the daemon; it may still be running there"),
        daemon: hostId === LOCAL_HOST ? undefined : "unverifiable",
      },
    });
    scheduleReconnect(hostId);
  });

  try {
    await opened.agent.request(acp.methods.agent.initialize, {
      protocolVersion: acp.PROTOCOL_VERSION,
      clientCapabilities: { _meta: { [MANAGER_ROUTING_CAPABILITY]: true } },
    });
    if (userDisconnected.has(hostId)) {
      opened.close();
      return;
    }
    connections.set(hostId, opened);
    upsertHost(hostId, {
      notice: info.previousExited
        ? t("The daemon there had exited (its terminals and agent turns ended); a new one was started.")
        : undefined,
    });
    // Asked together and applied in one render, so the window does not redraw (and re-lay out)
    // once per answer while it starts.
    const [harness, sessions, terminals, shells] = await Promise.all([
      opened.agent.request<HarnessState>(HARNESS_METHODS.stateGet, {}),
      opened.agent.request<SessionInfo[]>(HARNESS_METHODS.sessionsList, {}),
      opened.agent.request<TerminalInfo[]>(HARNESS_METHODS.terminalsList, {}),
      opened.agent.request<ShellOption[]>(HARNESS_METHODS.shellsList, {}),
    ]);
    batchUpdates(() => {
      setHarnessState(hostId, harness);
      mergeSessions(hostId, sessions);
      setTerminals(hostId, terminals);
      upsertHost(hostId, { shells, connection: { kind: "connected", url: info.url } });
    });
    resyncTranscripts(hostId);
    if (hostId !== LOCAL_HOST) rememberHost(hostId, true);
    // Runs interrupted while no window watched (the app was closed) are offered back.
    void offerInterruptedRuns(hostId);
    // The person's todos live on this computer's daemon; an older daemon has none.
    if (hostId === LOCAL_HOST) void opened.agent.request<TodoItem[]>(HARNESS_METHODS.todosList, {}).then(setTodos, () => undefined);
    // The project catalog lives on this computer's daemon too; an older daemon has none.
    if (hostId === LOCAL_HOST) void startProjectCatalog();
    // Bots live on this computer's daemon; an older daemon has none.
    if (hostId === LOCAL_HOST) void startBots();
    reconnectAttempts.delete(hostId);
  } catch (error) {
    opened.close();
    if (userDisconnected.has(hostId)) return;
    // The record was fresh, so the daemon was just seen running; only the link failed.
    upsertHost(hostId, {
      connection: { kind: "offline", reason: describeError(error), daemon: hostId === LOCAL_HOST ? undefined : "unverifiable" },
    });
    scheduleReconnect(hostId);
  }
}

async function requireConnection(hostId: HostId): Promise<acp.ClientConnection> {
  await connectHost(hostId);
  // A WSL daemon that was still starting fails the first attempt; one retry covers that window.
  if (!connections.has(hostId)) await connectHost(hostId);
  const conn = connections.get(hostId);
  if (!conn) throw new Error(t("Not connected to {host}", { host: hostLabel(hostId) }));
  return conn;
}

/** The host that owns whatever a request's params point at. */
function hostOf(params: unknown): HostId {
  if (typeof params !== "object" || params === null) return LOCAL_HOST;
  const p = params as Record<string, unknown>;
  const state = getState();
  if (typeof p.workspaceId === "string") return findWorkspace(p.workspaceId)?.hostId ?? LOCAL_HOST;
  if (typeof p.sessionId === "string") return state.sessions.find((s) => s.id === p.sessionId)?.hostId ?? LOCAL_HOST;
  if (typeof p.terminalId === "string") return state.terminals.find((t) => t.id === p.terminalId)?.hostId ?? LOCAL_HOST;
  if (typeof p.projectId === "string") return allProjects().find((x) => x.id === p.projectId)?.hostId ?? LOCAL_HOST;
  return LOCAL_HOST;
}

/** How long a request for a workspace no host has listed yet waits for the hosts still connecting. */
const UNLISTED_WORKSPACE_WAIT_MS = 20_000;

/**
 * The host of a request that names a workspace no host has listed yet. A remote host's workspaces
 * are known only once it has connected and sent its state; until then such a request (a file tab
 * restored at startup, a link clicked while a host reconnects) waits for it rather than going to
 * this computer, which answers "Unknown workspace".
 */
async function hostOfUnlisted(workspaceId: string): Promise<HostId> {
  await whenState((s) => workspaceHost(s.hosts, workspaceId, LOCAL_HOST) !== "pending", UNLISTED_WORKSPACE_WAIT_MS);
  const host = workspaceHost(getState().hosts, workspaceId, LOCAL_HOST);
  return host && host !== "pending" ? host : LOCAL_HOST;
}

export async function harnessRequest<M extends HarnessMethod>(
  method: M,
  params: HarnessRequests[M]["params"],
  explicitHost?: HostId,
): Promise<HarnessRequests[M]["result"]> {
  const workspaceId = (params as { workspaceId?: unknown } | null)?.workspaceId;
  const hostId =
    explicitHost ??
    (typeof workspaceId === "string" && workspaceHost(getState().hosts, workspaceId, LOCAL_HOST) === "pending"
      ? await hostOfUnlisted(workspaceId)
      : hostOf(params));
  const conn = await requireConnection(hostId);
  return conn.agent.request<HarnessRequests[M]["result"]>(method, params);
}

/**
 * WSL folders picked through Windows (`\\wsl.localhost\<distro>\...` or `\\wsl$\...`) belong to that
 * distro's daemon, under their Linux path; `ssh://<alias or user@host[:port]>/<path>` to that SSH host;
 * everything else belongs to this computer.
 */
export function hostForPath(path: string): { hostId: HostId; path: string } {
  const ssh = /^ssh:\/\/([^/]+)(\/.*)?$/i.exec(path.trim());
  if (ssh) return { hostId: `ssh:${ssh[1]}`, path: ssh[2] ?? "/" };
  const match = /^\\\\wsl(?:\.localhost|\$)\\([^\\]+)(\\.*)?$/i.exec(path);
  if (!match) return { hostId: LOCAL_HOST, path };
  return { hostId: `wsl:${match[1]}`, path: (match[2] ?? "\\").replaceAll("\\", "/") };
}

/** Adds a project on whichever host the path lives on, starting that host's daemon if needed. */
export async function addProject(pickedPath: string): Promise<Project> {
  const { hostId, path } = hostForPath(pickedPath);
  return harnessRequest(HARNESS_METHODS.projectAdd, { path }, hostId);
}

/**
 * Opens a new chat tab (Claude unless `agent` says otherwise) and makes it the workspace's active tab.
 * `hostId` is for a workspace this window may not have heard about yet; `focus: false` leaves the
 * visible tab alone (a manager starting agents in the background). `permissionMode` is the mode a
 * Claude chat starts in when the person picked one for it; otherwise their default.
 */
export async function createSession(
  workspaceId: string,
  agent?: ChatAgentId,
  /** `parentId`: the chat that started this one, which the sidebar folds it under. */
  /** `connectors`: MCP servers for this chat alone (docs/specs/relay-settings.md); Claude only. */
  extra: { hostId?: HostId; role?: SessionRole; focus?: boolean; permissionMode?: ChatPermissionMode; parentId?: string; connectors?: ChatConnectorPreset[] } = {},
): Promise<string> {
  const hostId = extra.hostId ?? hostOf({ workspaceId });
  const params = {
    workspaceId,
    ...(extra.connectors?.length && (!agent || agent === "claude") ? { connectors: extra.connectors } : {}),
    ...(agent && agent !== "claude" ? { agent } : {}),
    ...(extra.role ? { role: extra.role } : {}),
    ...(extra.parentId ? { parentId: extra.parentId } : {}),
    // Every agent starts in the person's mode (codex-and-acp-parity.md).
    permissionMode: extra.permissionMode ?? getSetting("defaultPermissionMode"),
  };
  const info = await harnessRequest(HARNESS_METHODS.sessionCreate, params, hostId);
  addSession({ ...info, hostId, workspaceId, items: [], loaded: true }, extra.focus ?? true);
  return info.id;
}

/** Replays a restored session's transcript the first time its tab is shown. */
export function ensureSessionLoaded(sessionId: string): Promise<void> {
  const session = getState().sessions.find((s) => s.id === sessionId);
  if (!session || session.loaded) return Promise.resolve();
  return loading.get(sessionId) ?? loadTranscript(sessionId);
}

/** Replays the transcript again (a rewind, a reconnect), swapping it in once it has all arrived. */
export function reloadSessionTranscript(sessionId: string): Promise<void> {
  const pending = loading.get(sessionId);
  // A replay already under way may predate the change; a fresh one follows it.
  return pending ? pending.catch(() => undefined).then(() => loadTranscript(sessionId)) : loadTranscript(sessionId);
}

/** Sessions whose replay failed (the link dropped); a reconnect replays them again. */
const staleTranscripts = new Set<string>();

function loadTranscript(sessionId: string): Promise<void> {
  const session = getState().sessions.find((s) => s.id === sessionId);
  if (!session) return Promise.resolve();
  // The replay arrives as one notification per update, racing live ones; rendering each one made a
  // long chat visibly build up. Collect them all and swap the transcript in at once.
  replayBuffers.set(sessionId, []);
  const pending = requireConnection(session.hostId)
    .then((conn) =>
      conn.agent.request(acp.methods.agent.session.load, {
        sessionId,
        cwd: session.cwd,
        mcpServers: [],
        _meta: { [SESSION_REPLAY_META.inResponse]: true },
      }),
    )
    .then(
      (response) => {
        staleTranscripts.delete(sessionId);
        applyReplay(
          sessionId,
          [...replayFromResponse(sessionId, response._meta), ...(replayBuffers.get(sessionId) ?? [])],
          response._meta?.[SESSION_REPLAY_META.replayedThrough],
        );
      },
      (error: unknown) => {
        // A partial replay would show a transcript with holes; keep what was shown until a full one.
        staleTranscripts.add(sessionId);
        throw error;
      },
    )
    .finally(() => {
      replayBuffers.delete(sessionId);
      if (loading.get(sessionId) === pending) loading.delete(sessionId);
    });
  loading.set(sessionId, pending);
  return pending;
}

/** The replay a daemon put in its response; none from one that notified it update by update. */
function replayFromResponse(sessionId: string, meta: Record<string, unknown> | null | undefined): acp.SessionNotification[] {
  const updates = meta?.[SESSION_REPLAY_META.updates];
  if (!Array.isArray(updates)) return [];
  return updates.map((update) => ({
    sessionId,
    update: update as acp.SessionUpdate,
    _meta: { [SESSION_REPLAY_META.replay]: true },
  }));
}

/** Replaces the transcript with a replay and the live updates that raced it. */
function applyReplay(sessionId: string, buffered: acp.SessionNotification[], through: unknown): void {
  const spliced = spliceReplay(buffered, through);
  batchUpdates(() => {
    markLoaded(sessionId);
    for (const notification of spliced) applyChatUpdate(notification);
    // Approvals still waiting go back under the replayed history, where the live turn is.
    updateTranscript(sessionId, (items) => {
      const open = (i: (typeof items)[number]) => i.kind === "permission" && i.chosen === null;
      return [...items.filter((i) => !open(i)), ...items.filter(open)];
    });
  });
}

/** After a reconnect: whatever happened while the link was down reached no window, so replay again. */
function resyncTranscripts(hostId: HostId): void {
  for (const s of getState().sessions) {
    if (s.hostId === hostId && (s.loaded || staleTranscripts.has(s.id))) void reloadSessionTranscript(s.id).catch(() => undefined);
  }
}

/** Starts a shell in a workspace and makes it the active tab. */
export async function createTerminal(
  workspaceId: string,
  shellId?: string,
  launch?: Pick<CreateTerminalParams, "agent" | "prompt" | "command" | "inline">,
  /** `select: false` leaves focus where it is (a new split pane focuses itself instead). */
  options: { select?: boolean } = {},
): Promise<string> {
  const hostId = hostOf({ workspaceId });
  const info = await harnessRequest(
    HARNESS_METHODS.terminalCreate,
    { workspaceId, ...(shellId ? { shellId } : {}), ...launch, cols: 120, rows: 30 },
    hostId,
  );
  const others = getState().terminals.filter((t) => t.hostId === hostId && t.id !== info.id);
  setTerminals(hostId, [...others, info]);
  if (options.select !== false) selectTerminal(info.id);
  return info.id;
}

/** Opens a terminal running the `claude` CLI on a chat's conversation, as the active tab. */
export async function continueChatInTerminal(sessionId: string, hostId: HostId): Promise<string> {
  const info = await harnessRequest(HARNESS_METHODS.sessionContinueInTerminal, { sessionId }, hostId);
  const others = getState().terminals.filter((t) => t.hostId === hostId && t.id !== info.id);
  setTerminals(hostId, [...others, info]);
  selectTerminal(info.id);
  return info.id;
}

/** A terminal tab in the chat's folder running `claude auth login` on its host (docs/specs/claude-sign-in.md). */
export async function openClaudeSignIn(sessionId: string, hostId: HostId): Promise<string> {
  const info = await harnessRequest(HARNESS_METHODS.sessionClaudeSignIn, { sessionId }, hostId);
  const others = getState().terminals.filter((t) => t.hostId === hostId && t.id !== info.id);
  setTerminals(hostId, [...others, info]);
  selectTerminal(info.id);
  return info.id;
}

/** Live output for one terminal; returns the unsubscribe function. */
export function subscribeTerminalOutput(terminalId: string, listener: (data: string) => void): () => void {
  const set = terminalOutputListeners.get(terminalId) ?? new Set();
  set.add(listener);
  terminalOutputListeners.set(terminalId, set);
  return () => set.delete(listener);
}

export function closeTerminal(terminalId: string): void {
  const terminal = getState().terminals.find((t) => t.id === terminalId);
  if (!terminal) return;
  setTerminals(
    terminal.hostId,
    getState().terminals.filter((t) => t.hostId === terminal.hostId && t.id !== terminalId),
  );
  void harnessRequest(HARNESS_METHODS.terminalClose, { terminalId }, terminal.hostId).catch(() => undefined);
}

export function closeSession(sessionId: string): void {
  const session = getState().sessions.find((s) => s.id === sessionId);
  if (!session) return;
  for (const t of getState().terminals) if (t.inline?.sessionId === sessionId) closeTerminal(t.id);
  removeSession(sessionId);
  void harnessRequest(HARNESS_METHODS.sessionClose, { sessionId }, session.hostId).catch(() => undefined);
}

// Dev-only hook so scripts/cdp.ts can drive what a native folder dialog would otherwise block.
if (import.meta.env.DEV) {
  Object.assign(window, {
    __harness: { addProject, createSession, createTerminal, connectHost, harnessRequest, selectWorkspace, state: getState, runManagerTool },
  });
}

// Vite HMR re-runs this module with `connections` reset; close the old sockets instead of leaking them.
import.meta.hot?.dispose(() => {
  for (const conn of connections.values()) conn.close();
  connections.clear();
});

/** False when the host could not be reached, so nothing was sent; the caller gives the text back. */
export async function sendPrompt(sessionId: string, text: string, images: ChatImage[] = []): Promise<boolean> {
  const session = getState().sessions.find((s) => s.id === sessionId);
  if (!session) return false;
  const before = session.status;
  // The daemon echoes the prompt back as a user_message_chunk and owns the status once it reports the turn.
  const send = beginSend(sessionId);
  let conn: acp.ClientConnection;
  try {
    conn = await requireConnection(session.hostId);
  } catch (error) {
    endSend(sessionId, send, false);
    const text = t("{error}: not sent. Your message is back in the box.", { error: describeError(error) });
    batchUpdates(() => {
      updateThreadRecord(sessionId, { status: before, turnStartedAt: null });
      updateTranscript(sessionId, (items) => [...items, { kind: "notice", text, severity: "error" }]);
    });
    return false;
  }
  try {
    // A Stop is recorded by the daemon (a "Stopped" row that offers Continue).
    const reply = await conn.agent.request(acp.methods.agent.session.prompt, {
      sessionId,
      prompt: [
        ...images.map((image): acp.ContentBlock => ({ type: "image", data: image.data, mimeType: image.mimeType })),
        ...(text ? [{ type: "text" as const, text }] : []),
      ],
    });
    // No turn ran for it (its conversation is open in a Claude terminal, the chat is a split's helper
    // at work, or it was stopped while waiting on a merge): the message goes back into the box.
    if (promptNotSent(reply._meta)) {
      endSend(sessionId, send, false);
      updateThreadRecord(sessionId, { status: before, turnStartedAt: null });
      return false;
    }
    endSend(sessionId, send, true);
  } catch (error) {
    endSend(sessionId, send, true);
    // The link dropped, not the turn: it goes on there, and the reconnect replays what it did.
    if (conn.signal.aborted) return true;
    // The daemon records a failed turn's error before replying; only a failure to reach it is new.
    batchUpdates(() => {
      updateThreadRecord(sessionId, { turnStartedAt: null });
      updateTranscript(sessionId, (items) =>
        latestTurnEnd(items) ? items : [...items, { kind: "notice", text: describeError(error), severity: "error" }],
      );
    });
  }
  return true;
}

export function cancelTurn(sessionId: string): void {
  const session = getState().sessions.find((s) => s.id === sessionId);
  if (!session) return;
  void connections.get(session.hostId)?.agent.notify(acp.methods.agent.session.cancel, { sessionId });
}

/**
 * False when the request is not held by this window (another window ran the turn). `answers` are
 * the person's replies to an agent's questions (AskUserQuestion), keyed by question.
 */
export function answerPermission(requestId: string, optionId: string | null, answers?: Record<string, string>): boolean {
  const entry = pendingPermissions.get(requestId);
  if (entry) {
    entry.settle(optionId, answers);
    return true;
  }
  // A card this window drew whose ask is gone (a reloaded module): nobody waits on it any more.
  for (const s of getState().sessions) {
    if (!s.items.some((i) => i.kind === "permission" && i.requestId === requestId && i.chosen === null)) continue;
    updateTranscript(s.id, (items) => items.map((i) => (i.kind === "permission" && i.requestId === requestId ? { ...i, chosen: EXPIRED_APPROVAL } : i)));
  }
  return false;
}

async function requestPermission(
  hostId: HostId,
  params: acp.RequestPermissionRequest,
): Promise<acp.RequestPermissionResponse> {
  // A window that just (re)connected may be asked before its session list has arrived.
  await whenState((s) => s.sessions.some((x) => x.id === params.sessionId), 30_000);
  const askId = typeof params._meta?.[PERMISSION_ASK_META.askId] === "string" ? (params._meta[PERMISSION_ASK_META.askId] as string) : undefined;
  // Answered elsewhere while this window was still catching up: nothing to draw.
  if (askId && resolvedAsks.has(`${hostId} ${askId}`)) return { outcome: { outcome: "cancelled" } };
  const requestId = crypto.randomUUID();
  batchUpdates(() => {
    updateThreadRecord(params.sessionId, { status: "needs-you" });
    updateTranscript(params.sessionId, (items) => [
      ...items,
      {
        kind: "permission",
        requestId,
        title: params.toolCall.title ?? t("Tool call"),
        input: params.toolCall.rawInput ?? null,
        ...(typeof params.toolCall._meta?.[CHAT_META.toolName] === "string" ? { toolName: params.toolCall._meta[CHAT_META.toolName] as string } : {}),
        options: params.options,
        chosen: null,
      },
    ]);
  });
  return new Promise((resolve) => {
    pendingPermissions.set(requestId, { sessionId: params.sessionId, hostId, ...(askId ? { askId } : {}), settle: (optionId, answers) => {
      if (!pendingPermissions.delete(requestId)) return;
      updateTranscript(params.sessionId, (items) => items.map((item) =>
        item.kind === "permission" && item.requestId === requestId
          ? { ...item, chosen: optionId ?? EXPIRED_APPROVAL, ...(optionId && answers ? { answers } : {}) }
          : item,
      ));
      resolve({
        outcome: optionId ? { outcome: "selected", optionId } : { outcome: "cancelled" },
        ...(optionId && answers ? { _meta: { [CHAT_META.answers]: { answers } satisfies QuestionAnswers } } : {}),
      });
    } });
  });
}
