// The host's computer use (docs/specs/computer-use.md): whether this host can and may, the pinned
// Cua Driver, each chat's driver process and target window, the cards the person answers, and Stop.
// The `computer` MCP server (computer-mcp-server.ts) hands every call here.

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type * as acp from "@agentclientprotocol/sdk";
import {
  PERMISSION_ASK_META,
  computerUseOn,
  type ChatComputerUse,
  type ComputerUseActivity,
  type ComputerUseHostStatus,
  type ComputerUseWindow,
  type Project,
} from "@zomfy/protocol";
import type { DriverConnection, DriverResult, DriverStarter, DriverTool } from "./driver-client.ts";
import type { LocatedDriver } from "./driver-install.ts";
import { ChatGuard, OFFERED_TOOLS, type AskReason, type WindowRef } from "./guard.ts";
import { CUA_DRIVER_VERSION } from "./pin.ts";
import { pickableWindows, windowsText } from "./windows.ts";

/** A chat's driver goes after this long without a call; the next call starts another. */
const DRIVER_IDLE_MS = 10 * 60_000;

export interface ComputerUseDeps {
  home: string;
  /** null when this host can run computer use; otherwise why not. */
  unavailable: () => ComputerUseHostStatus["unavailable"];
  locate: () => Promise<LocatedDriver>;
  install: () => Promise<string>;
  startDriver: DriverStarter;
  /** Windows keeps this daemon from driving the process (an elevated or protected one). */
  outOfReach: (pid: number) => boolean;
  session: (sessionId: string) => { computerUse?: ChatComputerUse; status: string; title: string } | undefined;
  updateSession: (sessionId: string, patch: { computerUse?: ChatComputerUse; status?: "working" | "needs-you" }) => void;
  /** The chat's project; null for a chat of no project. */
  project: (sessionId: string) => Project | null;
  /** Asks every window; the first answer wins. */
  ask: (request: acp.RequestPermissionRequest, signal: AbortSignal) => Promise<acp.RequestPermissionResponse>;
  turnRunning: (sessionId: string) => boolean;
  abortTurn: (sessionId: string) => void;
  log: (line: string) => void;
}

interface ChatState {
  guard: ChatGuard;
  driver: Promise<DriverConnection> | null;
  idle: ReturnType<typeof setTimeout> | null;
  activity: ComputerUseActivity;
  /** Ends the chat's waiting cards on Stop. */
  asks: AbortController;
}

export interface ToolReply {
  content: { type: string; text?: string; data?: string; mimeType?: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

function textReply(text: string, isError = true): ToolReply {
  return { content: [{ type: "text", text }], ...(isError ? { isError: true } : {}) };
}

export class ComputerUse {
  private allowed = false;
  private located: LocatedDriver = { state: "missing", version: null, path: null };
  private installing: { running: boolean; error: string | null } | null = null;
  private readonly chats = new Map<string, ChatState>();
  private picker: Promise<DriverConnection> | null = null;
  private tools: DriverTool[] | null = null;
  private loaded: Promise<void> | null = null;

  constructor(private readonly deps: ComputerUseDeps) {}

  private settingsFile(): string {
    return join(this.deps.home, "computer-use.json");
  }

  /** Reads the saved switch and finds the driver, once. */
  load(): Promise<void> {
    this.loaded ??= (async () => {
      try {
        if (existsSync(this.settingsFile())) this.allowed = JSON.parse(await readFile(this.settingsFile(), "utf8")).allowed === true;
      } catch (error) {
        this.deps.log(`computer-use.json unreadable: ${String(error)}`);
      }
      if (this.deps.unavailable() === null) this.located = await this.deps.locate();
    })();
    return this.loaded;
  }

  status(): ComputerUseHostStatus {
    return {
      unavailable: this.deps.unavailable(),
      allowed: this.allowed,
      pinnedVersion: CUA_DRIVER_VERSION,
      driver: { state: this.located.state, version: this.located.version },
      install: this.installing,
    };
  }

  async setAllowed(allowed: boolean): Promise<ComputerUseHostStatus> {
    await this.load();
    this.allowed = allowed;
    await mkdir(this.deps.home, { recursive: true });
    await writeFile(this.settingsFile(), `${JSON.stringify({ allowed }, null, 2)}\n`);
    if (!allowed) this.stop();
    return this.status();
  }

  async refresh(): Promise<ComputerUseHostStatus> {
    await this.load();
    if (this.deps.unavailable() === null) this.located = await this.deps.locate();
    return this.status();
  }

  async install(): Promise<ComputerUseHostStatus> {
    await this.load();
    if (this.deps.unavailable() !== null) throw new Error("Computer use needs Windows and the person's own desktop.");
    if (this.installing?.running) return this.status();
    this.installing = { running: true, error: null };
    try {
      await this.deps.install();
      this.located = await this.deps.locate();
      this.installing = null;
    } catch (error) {
      this.installing = { running: false, error: error instanceof Error ? error.message : String(error) };
    }
    return this.status();
  }

  /** Whether a chat gets the `computer` server now. */
  enabledFor(sessionId: string): boolean {
    const session = this.deps.session(sessionId);
    if (!session) return false;
    const project = this.deps.project(sessionId);
    return computerUseOn(this.status(), project?.computerUse, session.computerUse, project !== null);
  }

  private chat(sessionId: string): ChatState {
    let state = this.chats.get(sessionId);
    if (!state) {
      state = { guard: new ChatGuard(), driver: null, idle: null, activity: "idle", asks: new AbortController() };
      this.chats.set(sessionId, state);
    }
    return state;
  }

  /** Kept on the session, so every window's thread marks, chip and frame follow it. */
  private setActivity(sessionId: string, activity: ComputerUseActivity): void {
    const state = this.chat(sessionId);
    if (state.activity === activity) return;
    state.activity = activity;
    const { activity: _was, ...rest } = this.deps.session(sessionId)?.computerUse ?? {};
    this.deps.updateSession(sessionId, { computerUse: activity === "idle" ? rest : { ...rest, activity } });
  }

  private async driverProgram(): Promise<string> {
    await this.load();
    if (!this.located.path) throw new Error("Cua Driver is not installed on this host. Install it in Settings › Computer use.");
    return this.located.path;
  }

  private pickerDriver(): Promise<DriverConnection> {
    if (!this.picker) {
      const started = this.driverProgram().then((program) => this.deps.startDriver(program));
      this.picker = started;
      started.then((d) => d, () => (this.picker = null));
    }
    return this.picker.then(async (driver) => {
      if (!driver.closed) return driver;
      this.picker = null;
      return this.pickerDriver();
    });
  }

  private chatDriver(sessionId: string): Promise<DriverConnection> {
    const state = this.chat(sessionId);
    if (state.idle) clearTimeout(state.idle);
    state.idle = setTimeout(() => this.closeDriver(sessionId), DRIVER_IDLE_MS);
    if (!state.driver) {
      const started = this.driverProgram().then((program) => this.deps.startDriver(program));
      state.driver = started;
      started.catch(() => (state.driver = null));
    }
    return state.driver.then(async (driver) => {
      if (!driver.closed) return driver;
      state.driver = null;
      return this.chatDriver(sessionId);
    });
  }

  private closeDriver(sessionId: string): void {
    const state = this.chats.get(sessionId);
    if (!state) return;
    if (state.idle) clearTimeout(state.idle);
    state.idle = null;
    void state.driver?.then((d) => d.close(), () => undefined);
    state.driver = null;
  }

  /** The windows a chat may pick. */
  async windows(): Promise<ComputerUseWindow[]> {
    const driver = await this.pickerDriver();
    return pickableWindows(await driver.call("list_windows", {}), this.deps.outOfReach);
  }

  async thumbnail(pid: number, windowId: number): Promise<string | null> {
    const driver = await this.pickerDriver();
    const result = await driver.call("get_window_state", {
      pid,
      window_id: windowId,
      include_accessibility_tree: false,
      display_only: true,
      max_image_dimension: 360,
    });
    if (result.isError) return null;
    return result.content?.find((c) => c.type === "image" && typeof c.data === "string")?.data ?? null;
  }

  async setChat(sessionId: string, on: boolean): Promise<ChatComputerUse> {
    const session = this.deps.session(sessionId);
    if (!session) throw new Error("Unknown chat.");
    const computerUse: ChatComputerUse = { ...session.computerUse, on };
    this.deps.updateSession(sessionId, { computerUse });
    if (!on) this.stop(sessionId);
    return computerUse;
  }

  async pick(sessionId: string, window: WindowRef | null): Promise<ChatComputerUse> {
    const session = this.deps.session(sessionId);
    if (!session) throw new Error("Unknown chat.");
    const target = window ? await this.window(window) : null;
    const computerUse: ChatComputerUse = { ...session.computerUse, target };
    this.deps.updateSession(sessionId, { computerUse });
    this.chat(sessionId).guard.reset();
    return computerUse;
  }

  /** The window as the picker shows it; refuses one Windows keeps out of reach. */
  private async window(ref: WindowRef): Promise<ComputerUseWindow> {
    // Looked up first: a process that is gone cannot be read either, and would read as elevated.
    const driver = await this.pickerDriver();
    const listed = pickableWindows(await driver.call("list_windows", {}), () => false);
    const found = listed.find((w) => w.windowId === ref.windowId && w.pid === ref.pid);
    if (!found) throw new Error("That window is gone or cannot be used.");
    if (this.deps.outOfReach(ref.pid)) throw new Error("That window runs as administrator; Zomfy never drives elevated windows.");
    return found;
  }

  /** Stops one chat's computer use (its call, its cards and its turn), or every chat's. */
  stop(sessionId?: string): string[] {
    const ids = sessionId ? [sessionId] : [...this.chats.keys()];
    const stopped: string[] = [];
    for (const id of ids) {
      const state = this.chats.get(id);
      if (!state) continue;
      const busy = state.activity !== "idle";
      state.asks.abort();
      state.asks = new AbortController();
      this.closeDriver(id);
      if (busy) {
        stopped.push(id);
        this.deps.abortTurn(id);
      }
      this.setActivity(id, "idle");
    }
    return stopped;
  }

  /** The driver's tools this host offers, fetched once. */
  async offeredTools(): Promise<DriverTool[]> {
    if (!this.tools) {
      const all = await (await this.pickerDriver()).listTools();
      this.tools = all.filter((t) => OFFERED_TOOLS.has(t.name));
    }
    return this.tools;
  }

  /** One call from a chat's agent: checked, asked when it must be, then run by the chat's driver. */
  async call(sessionId: string, tool: string, args: Record<string, unknown>): Promise<ToolReply> {
    if (!this.enabledFor(sessionId)) return textReply("Computer use is off for this chat.");
    const session = this.deps.session(sessionId)!;
    const target = session.computerUse?.target ?? null;
    const schema = (await this.offeredTools()).find((t) => t.name === tool);
    const properties = new Set(Object.keys(schema?.inputSchema?.properties ?? {}));
    const state = this.chat(sessionId);
    const verdict = state.guard.check(tool, args, {
      target,
      agentMayPick: this.deps.project(sessionId)?.computerUseAgentPick === true,
      properties,
    });
    if (verdict.kind === "refuse") return textReply(verdict.text);
    if (verdict.window && this.deps.outOfReach(verdict.window.pid))
      return textReply("That window runs as administrator; Zomfy never drives elevated windows.");

    if (verdict.asks.length > 0) {
      const picked = verdict.asks.includes("pick") && verdict.window ? await this.window(verdict.window).catch(() => null) : null;
      if (verdict.asks.includes("pick") && !picked) return textReply("That window is gone or cannot be used.");
      const allowed = await this.askPerson(sessionId, tool, verdict.args, verdict.asks, picked ?? target);
      if (!allowed) return textReply("The person did not allow this.");
      if (picked) {
        this.deps.updateSession(sessionId, { computerUse: { ...this.deps.session(sessionId)?.computerUse, target: picked } });
        state.guard.reset();
      }
      if (verdict.asks.includes("unreadable")) state.guard.unreadableApproved = true;
    }

    this.setActivity(sessionId, "acting");
    void this.followTarget(sessionId);
    try {
      const driver = await this.chatDriver(sessionId);
      const result: DriverResult = await driver.call(tool, verdict.args);
      if (tool === "list_windows") return this.listReply(result);
      state.guard.record(tool, result, verdict.window);
      return result as ToolReply;
    } catch (error) {
      return textReply(state.driver === null ? "Stopped by the person." : `Cua Driver failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.setActivity(sessionId, "idle");
    }
  }

  /** The target where it is now, so the window's frame is drawn around it (it may have moved, or been minimized). */
  private async followTarget(sessionId: string): Promise<void> {
    const target = this.deps.session(sessionId)?.computerUse?.target;
    if (!target) return;
    const now = (await this.windows().catch(() => [])).find((w) => w.windowId === target.windowId && w.pid === target.pid);
    const current = this.deps.session(sessionId)?.computerUse;
    if (!now || current?.target?.windowId !== now.windowId || JSON.stringify(current.target) === JSON.stringify(now)) return;
    this.deps.updateSession(sessionId, { computerUse: { ...current, target: now } });
  }

  private listReply(result: DriverResult): ToolReply {
    if (result.isError) return result as ToolReply;
    const windows = pickableWindows(result, this.deps.outOfReach);
    return { content: [{ type: "text", text: windowsText(windows) }], structuredContent: { windows } };
  }

  private async askPerson(sessionId: string, tool: string, args: Record<string, unknown>, reasons: AskReason[], window: ComputerUseWindow | null): Promise<boolean> {
    const state = this.chat(sessionId);
    this.setActivity(sessionId, "asking");
    this.deps.updateSession(sessionId, { status: "needs-you" });
    const where = window ? `${window.app} · ${window.title}` : "a window";
    const title = reasons.includes("password")
      ? `Type into a password field in ${where}`
      : reasons.includes("pick")
        ? `Use ${where}`
        : reasons.includes("foreground")
          ? `Bring ${where} to the front for ${tool}`
          : `Type into ${where}`;
    const deny: acp.PermissionOption = { optionId: "deny", name: "Deny", kind: "reject_once" };
    const allow: acp.PermissionOption = { optionId: "allow", name: "Allow", kind: "allow_once" };
    try {
      const response = await this.deps.ask(
        {
          sessionId,
          toolCall: {
            toolCallId: `computer-${crypto.randomUUID()}`,
            title,
            kind: "other",
            status: "pending",
            rawInput: { tool, ...args, ...(window ? { window } : {}), computerUse: reasons },
          },
          // A password card leads with Deny.
          options: reasons.includes("password") ? [deny, allow] : [allow, deny],
          ...(reasons.includes("password") ? { _meta: { [PERMISSION_ASK_META.rejectFirst]: true } } : {}),
        },
        state.asks.signal,
      );
      return response.outcome.outcome === "selected" && response.outcome.optionId === "allow";
    } finally {
      if (this.deps.turnRunning(sessionId) && this.deps.session(sessionId)?.status === "needs-you")
        this.deps.updateSession(sessionId, { status: "working" });
      this.setActivity(sessionId, "idle");
    }
  }

  /** A chat that is gone keeps nothing running. */
  forget(sessionId: string): void {
    this.stop(sessionId);
    this.chats.delete(sessionId);
  }
}
