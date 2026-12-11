// The check every call to the `computer` server passes before Cua Driver sees it
// (docs/specs/computer-use.md, "The computer-use server" and "Asked every time"): only the tools
// Zomfy offers, only the chat's target window, and a card for foreground input, a window the agent
// picks, typing into a password field, and typing into a window whose tree cannot be read.

import type { DriverResult } from "./driver-client.ts";

/** Cua Driver's tools a chat gets; everything else (desktop scope, launching, clipboard, scripts, config…) is withheld. */
export const OFFERED_TOOLS: ReadonlySet<string> = new Set([
  "list_windows",
  "get_window_state",
  "click",
  "double_click",
  "right_click",
  "drag",
  "scroll",
  "press_key",
  "hotkey",
  "type_text",
  "set_value",
  "zoom",
  "verify_state",
  "invoke_menu",
  "get_guide",
]);

/** Tools that need no window. */
const UNTARGETED: ReadonlySet<string> = new Set(["list_windows", "get_guide"]);

/** Tools that send keystrokes or a value into the window. */
const TYPING: ReadonlySet<string> = new Set(["type_text", "set_value", "press_key", "hotkey"]);

export type AskReason = "foreground" | "pick" | "password" | "unreadable";

export type Verdict =
  | { kind: "refuse"; text: string }
  | { kind: "forward"; args: Record<string, unknown>; asks: AskReason[]; window: WindowRef | null };

export interface WindowRef {
  pid: number;
  windowId: number;
}

interface Snapshot extends WindowRef {
  /** Rows the tree marks as password fields. */
  passwords: Set<number>;
  /** The walk found actionable elements. */
  readable: boolean;
}

export interface GuardContext {
  target: WindowRef | null;
  /** The project lets the agent pick its window (with a card). */
  agentMayPick: boolean;
  /** Properties the tool's input schema takes, to fill in the target's pid and window_id. */
  properties: ReadonlySet<string>;
}

const TOKEN = /^(s[0-9a-f]{8}):(\d+)$/;

function int(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

/** One chat's view of what its agent read: snapshots of the target, and its once-per-chat approvals. */
export class ChatGuard {
  private readonly snapshots = new Map<string, Snapshot>();
  /** The latest snapshot of each window, by window id. */
  private readonly latest = new Map<number, string>();
  /** The person let the agent type into the target although its tree cannot be read (decision 4). */
  unreadableApproved = false;

  /** Forgets what was read: a new target starts over. */
  reset(): void {
    this.snapshots.clear();
    this.latest.clear();
    this.unreadableApproved = false;
  }

  check(tool: string, args: Record<string, unknown>, ctx: GuardContext): Verdict {
    if (!OFFERED_TOOLS.has(tool)) return { kind: "refuse", text: `${tool} is not offered by Zomfy's computer server.` };
    const target = args.target as { kind?: unknown; pid?: unknown; window_id?: unknown } | undefined;
    if (args.scope === "desktop" || target?.kind === "desktop")
      return { kind: "refuse", text: "This chat acts in its picked window only, not on the whole desktop." };
    if (UNTARGETED.has(tool)) return { kind: "forward", args, asks: [], window: null };

    const named = this.addressed(args);
    if ("refuse" in named) return { kind: "refuse", text: named.refuse };
    const asks: AskReason[] = [];
    let window = ctx.target;
    if (named.windowId !== null && (window === null || named.windowId !== window.windowId)) {
      if (!ctx.agentMayPick || named.pid === null)
        return {
          kind: "refuse",
          text: window
            ? "That window is not the one this chat may use. Use the picked window, or ask the person to pick another."
            : "No window is picked for this chat. Ask the person to pick one.",
        };
      window = { pid: named.pid, windowId: named.windowId };
      asks.push("pick");
    } else if (window === null) {
      return { kind: "refuse", text: "No window is picked for this chat. Ask the person to pick one." };
    } else if (named.pid !== null && named.pid !== window.pid) {
      return { kind: "refuse", text: "That process is not the picked window's. Use the picked window." };
    }

    const filled = { ...args };
    if (typeof args.element_token !== "string" && !target) {
      if (ctx.properties.has("pid")) filled.pid = window.pid;
      if (ctx.properties.has("window_id")) filled.window_id = window.windowId;
    }
    if (args.delivery_mode === "foreground") asks.push("foreground");
    if (TYPING.has(tool)) {
      const typing = this.typingAsk(args, window);
      if ("refuse" in typing) return { kind: "refuse", text: typing.refuse };
      if (typing.ask) asks.push(typing.ask);
    }
    return { kind: "forward", args: filled, asks, window };
  }

  /** The window a call names, from its element token, its `target`, or its pid and window_id. */
  private addressed(args: Record<string, unknown>): { pid: number | null; windowId: number | null } | { refuse: string } {
    if (typeof args.element_token === "string") {
      const match = TOKEN.exec(args.element_token);
      const snapshot = match ? this.snapshots.get(match[1]!) : undefined;
      if (!snapshot) return { refuse: "That element token is not from a read of the picked window. Read it with get_window_state first." };
      return { pid: snapshot.pid, windowId: snapshot.windowId };
    }
    const target = args.target as { kind?: unknown; pid?: unknown; window_id?: unknown } | undefined;
    if (target?.kind === "window") return { pid: int(target.pid), windowId: int(target.window_id) };
    return { pid: int(args.pid), windowId: int(args.window_id) };
  }

  private typingAsk(args: Record<string, unknown>, window: WindowRef): { ask: AskReason | null } | { refuse: string } {
    const token = typeof args.element_token === "string" ? TOKEN.exec(args.element_token) : null;
    if (token) {
      const snapshot = this.snapshots.get(token[1]!)!;
      return { ask: snapshot.passwords.has(Number(token[2])) ? "password" : null };
    }
    const latest = this.latest.get(window.windowId);
    const snapshot = latest ? this.snapshots.get(latest) : undefined;
    if (!snapshot) return { refuse: "Read the window with get_window_state before typing into it." };
    // Without an element the focused field is unknown (the driver does not report focus on Windows):
    // a window that shows a password field asks.
    if (snapshot.passwords.size > 0) return { ask: "password" };
    if (!snapshot.readable && !this.unreadableApproved) return { ask: "unreadable" };
    return { ask: null };
  }

  /** Learns a get_window_state result of the target: its snapshot id, password rows and whether the tree was readable. */
  record(tool: string, result: DriverResult, window: WindowRef | null): void {
    if (tool !== "get_window_state" || !window || result.isError) return;
    const s = result.structuredContent ?? {};
    const id = typeof s.snapshot_id === "string" ? s.snapshot_id : null;
    if (!id) return;
    const passwords = passwordRows(s);
    const count = typeof s.element_count === "number" ? s.element_count : 0;
    const previous = this.latest.get(window.windowId);
    const prior = previous ? this.snapshots.get(previous) : undefined;
    // A diff read (`since`) lists only what changed: keep what the earlier read knew.
    const diff = typeof s.since_status === "string" && s.since_status.startsWith("diff");
    for (const row of diff ? (prior?.passwords ?? []) : []) passwords.add(row);
    this.snapshots.set(id, { ...window, passwords, readable: count > 0 || (diff && !!prior?.readable) });
    this.latest.set(window.windowId, id);
  }
}

/**
 * Password rows from the structured elements (`is_password`) and from the Markdown, whose row marks a
 * password field with the word `password` outside its quoted label (`- [3] Edit "PIN" [password …]`).
 */
export function passwordRows(structured: Record<string, unknown>): Set<number> {
  const rows = new Set<number>();
  const elements = Array.isArray(structured.elements) ? structured.elements : [];
  for (const element of elements as Record<string, unknown>[]) {
    const token = typeof element.element_token === "string" ? TOKEN.exec(element.element_token) : null;
    const index = int(element.element_index ?? element.index) ?? (token ? Number(token[2]) : null);
    if (element.is_password === true && index !== null) rows.add(index);
  }
  const markdown = typeof structured.tree_markdown === "string" ? structured.tree_markdown : "";
  for (const line of markdown.split("\n")) {
    const row = /^[\s\-+~]*\[(\d+)\]\s(.*)$/.exec(line);
    if (row && /\bpassword\b/i.test(row[2]!.replace(/"(?:[^"\\]|\\.)*"/g, ""))) rows.add(Number(row[1]));
  }
  return rows;
}
