import type * as acp from "@agentclientprotocol/sdk";
import {
  MANAGER_METHODS,
  MANAGER_ROUTING_CAPABILITY,
  MANAGER_TOOLS,
  type ManagerCallParams,
  type ManagerCallResult,
  type SessionRole,
} from "@zomfy/protocol";
import type { ManagerRoute } from "./manager-mcp-server.ts";
import { linkOpen } from "./connection-clients.ts";
import { log } from "./log.ts";

// Manager calls run in a desktop window, not here: the window is the one party linked to every
// host (it holds each daemon's token and the SSH tunnels), so a manager on this computer reaches
// WSL and SSH sessions without daemons knowing about each other.

/** A failed call's text in the log is cut to this many characters. */
const LOGGED_ERROR_CHARS = 300;

const describe = (value: unknown): string => {
  if (typeof value === "string") return value;
  // A window's JSON-RPC error says "Internal error"; what went wrong there is in its data.
  if (value instanceof Error) return "data" in value && value.data !== undefined ? `${value.message} ${describe(value.data)}` : value.message;
  return JSON.stringify(value) ?? String(value);
};

const clip = (value: unknown): string => {
  const text = describe(value);
  return text.length > LOGGED_ERROR_CHARS ? `${text.slice(0, LOGGED_ERROR_CHARS)}…` : text;
};

export class ManagerRouting {
  /** Windows that said they run manager calls, oldest first. */
  private readonly capable = new Set<acp.AgentContext>();
  /** The window that started each session's current turn; it is the one the person is watching. */
  private readonly turnClients = new Map<string, acp.AgentContext>();
  /** How a failed call names each window in the log: its number in order of connection, and when. */
  private readonly windowNames = new WeakMap<acp.AgentContext, string>();
  private windowsSeen = 0;

  /** `note` takes a line for each failed call (docs/specs/daemon-log-file.md). */
  constructor(private readonly note: (line: string) => void = log) {}

  noteInitialize(client: acp.AgentContext, params: acp.InitializeRequest): void {
    if (params.clientCapabilities?._meta?.[MANAGER_ROUTING_CAPABILITY] !== true) return;
    this.capable.add(client);
    this.windowNames.set(client, `window ${++this.windowsSeen} (connected ${new Date().toISOString()})`);
  }

  forgetClient(client: acp.AgentContext): void {
    this.capable.delete(client);
    for (const [sessionId, c] of this.turnClients) if (c === client) this.turnClients.delete(sessionId);
  }

  noteTurn(sessionId: string, client: acp.AgentContext): void {
    this.turnClients.set(sessionId, client);
  }

  forgetSession(sessionId: string): void {
    this.turnClients.delete(sessionId);
  }

  /**
   * The window to carry a call: the one that started the caller's turn, else the newest. A window
   * whose link has closed is dropped here, even before its close is reported (or when it never is:
   * a link that closes while the server answers `initialize` never reaches onConnect).
   */
  private carrier(callerSessionId: string): { client: acp.AgentContext; why: string } | undefined {
    for (const client of this.capable) if (!linkOpen(client)) this.forgetClient(client);
    const preferred = this.turnClients.get(callerSessionId);
    if (preferred && this.capable.has(preferred)) return { client: preferred, why: "started the caller's turn" };
    const newest = [...this.capable].at(-1);
    return newest && { client: newest, why: "the newest" };
  }

  readonly route: ManagerRoute = async (callerSessionId, tool, args) => {
    const carrier = this.carrier(callerSessionId);
    const call = `manager call ${tool} from ${callerSessionId}`;
    if (!carrier) {
      this.note(`${call} failed: no window is open`);
      return { result: "No Zomfy window is open to carry this call to the other hosts. Ask the person to open the app.", isError: true };
    }
    const window = `${this.windowNames.get(carrier.client) ?? "window ?"}, ${carrier.why}`;
    const params: ManagerCallParams = { callerSessionId, tool, args };
    try {
      const done = await carrier.client.request<ManagerCallResult, ManagerCallParams>(MANAGER_METHODS.managerCall, params);
      if (done.isError) this.note(`${call} on ${window} answered with an error: ${clip(done.result)}`);
      return done;
    } catch (error) {
      this.note(`${call} on ${window} failed: ${clip(error)}`);
      throw error;
    }
  };
}

/** Claude tools that run without asking: reads and the chat's own moves always, the manager's job in a Manager chat. */
export function autoAllowedManagerTools(role: SessionRole | undefined, serverName: string): string[] {
  return MANAGER_TOOLS.filter(
    (t) =>
      t.readOnly ||
      ("selfOnly" in t && t.selfOnly) ||
      ((role === "manager" || role === "lead") && "managerAllowed" in t && t.managerAllowed),
  ).map(
    (t) => `mcp__${serverName}__${t.name}`,
  );
}
