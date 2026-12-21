import type * as acp from "@agentclientprotocol/sdk";
import type {
  HarnessMethod,
  HarnessRequests,
  ManagerToolName,
  MoveSessionParams,
  MoveSessionResult,
  TodoLink,
  TurnEndMeta,
  TurnResumeKind,
  WorkflowRun,
  WorkflowStepContext,
  WorkflowStepUsage,
} from "@zomfy/protocol";
import type { PromptOrigin } from "@zomfy/protocol";
import type { TurnAutoResume } from "../turn-auto-resume.ts";
import type { StepOptions } from "../claude-turn.ts";
import type { AcpAgentSessions } from "../acp-agent-sessions.ts";
import type { SessionRecord, SessionRegistry } from "../session-registry.ts";
import type { TerminalManager } from "../terminal-manager.ts";
import type { ProjectRegistry } from "../project-registry";
import type { ManagerRoute } from "../manager-mcp-server.ts";
import type { AskEveryClient } from "../ask-every-client.ts";
import type { ThreadNote } from "../child-reports.ts";
import type { AutomationService } from "../automation-service.ts";
import type { ProjectCatalogStore } from "../project-catalog.ts";
import type { TodoStore } from "../todo-store.ts";

/** Files a step turn read and edited, and the commands it ran. */
export interface StepToolUse {
  reads: string[];
  edits: string[];
  commands: string[];
  /** One entry per call: skills invoked, MCP servers whose tools were called, subagent types launched. */
  skills: string[];
  mcp: string[];
  agents: string[];
}

export type Handle = <M extends HarnessMethod>(
  method: M,
  run: (params: HarnessRequests[M]["params"]) => Promise<HarnessRequests[M]["result"]>,
) => void;

/** What every area's `_harness/*` handlers get; each area registers from its own file. */
export interface HandlerContext {
  handle: Handle;
  folders: ProjectRegistry;
  /** The project catalog (kept by the desktop's own daemon) and the Inbox's To do list. */
  catalog: ProjectCatalogStore;
  todos: TodoStore;
  sessions: SessionRegistry;
  terminals: TerminalManager;
  /** Running agent turns by session id. */
  pendingTurns: Map<string, AbortController>;
  /** Starts a Continue/Retry/Resume turn without waiting for it; "busy" while a turn runs. */
  startRecovery(sessionId: string, kind: TurnResumeKind): Promise<"started" | "busy" | "gone">;
  /** The daemon-owned resume after a usage limit. */
  autoResume: TurnAutoResume;
  /** External agents' ACP servers, by session. */
  acpAgents: AcpAgentSessions;
  /** Notifies every connected client. */
  broadcast(method: string, params: unknown): void;
  /** Records an update in a session's transcript and sends it to every client. */
  emit(sessionId: string, update: acp.SessionUpdate): Promise<void>;
  /** Every permission ask, sent to every client at once; observed and answered from a bot's source too. */
  asks: AskEveryClient;
  /** Services one area makes and another uses (the bots run their schedules as automations). */
  services: {
    automations?: AutomationService;
    /** Whether a chat belongs to a manager bot, which gets the Manager chat's tools (docs/specs/bots/master-bot.md). */
    managerBotChat?: (sessionId: string) => boolean;
    /** A workflow run on this host, for a chat's `@run:` mention (docs/specs/workflows-in-chat.md). */
    workflowRun?: (runId: string) => Promise<WorkflowRun | null>;
    /** Every workflow run kept on this host. */
    workflowRuns?: () => Promise<WorkflowRun[]>;
    /** Puts something in the person's Inbox, linked to a chat or folder of this host. */
    addTodo?: (text: string, link: Omit<TodoLink, "hostId">) => Promise<void>;
  };
  /** Hears each update `emit` records, before it is sent; returns how to stop. */
  onSessionUpdate(listener: (sessionId: string, update: acp.SessionUpdate) => void): () => void;
  /** Runs one turn no client asked for (automations); permission asks go to an open window. */
  runTurn(sessionId: string, text: string): Promise<acp.StopReason>;
  /** The workspace's directory on this host; throws for unknown ids. */
  folderRoot(folderId: string): string;
  /** Sessions whose permission asks are answered "allow" without a window (a comparison's runs). */
  autoApprove: Set<string>;
  /** Why parts split off (split_work) keep the chat's folder busy, or null. */
  splitBusy(sessionId: string): string | null;
  /** Starts a turn in a thread with news it must act on, once it is idle; `missed` when none can be started there. */
  tellThread(sessionId: string, note: ThreadNote): void;
  /** Whether the thread that launched this one has still to be told how its work went. */
  reportPending(session: SessionRecord): boolean;
  /** One workflow step's turn: the step's tools for this turn only, and its final text and structured result. */
  runStepTurn(
    sessionId: string,
    text: string,
    step: StepOptions,
    /** Who the prompt is from, so the chat draws it apart from the person's messages. */
    origin?: PromptOrigin,
  ): Promise<{
    stopReason: acp.StopReason;
    text: string;
    structured: unknown;
    usage?: WorkflowStepUsage;
    context?: WorkflowStepContext;
    tools: StepToolUse;
    /** The agent ended the turn short, on a usage limit or an error, and said why. */
    ended?: { end: TurnEndMeta; why: string };
  }>;
  /** Moves a chat to another workspace, or when its running turn ends. */
  moveSession(params: MoveSessionParams): Promise<MoveSessionResult>;
  /** A chat follows its workspace to a new folder (a relocated project); true when it waits for its turn to end. */
  followFolder(sessionId: string, cwd: string): Promise<boolean>;
  /** Serves a step-only harness tool here instead of routing it to a window, to the sessions it is offered to. */
  serveTool(tool: ManagerToolName, route: ManagerRoute, offeredTo: (sessionId: string) => boolean): void;
  /** A WSL or SSH host the desktop app started (`--remote-host`), not the desktop computer itself: it seeds no master bot. */
  remoteHost: boolean;
}
