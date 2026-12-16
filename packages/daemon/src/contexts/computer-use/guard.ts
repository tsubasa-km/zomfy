// The check every call to the `computer` server passes before Cua Driver sees it
// (docs/specs/computer-use.md, "The computer-use server", "The whole screen" and "Asked every time"):
// only the tools Zomfy offers, only the chat's target window (or, with the whole screen, a window it
// may use), never input in desktop scope, and a card for foreground input, a window the agent picks,
// typing into a password field, and typing into a window whose tree cannot be read.

import type { DriverResult } from "./driver-client.ts";

/** Cua Driver's tools a chat gets; everything else (launching, clipboard, scripts, config…) is withheld. */
export const OFFERED_TOOLS: ReadonlySet<string> = new Set([
  "list_windows",
  "get_window_state",
  "get_desktop_state",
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
const UNTARGETED: ReadonlySet<string> = new Set(["list_windows", "get_guide", "get_desktop_state"]);

/** Tools that only look: not asked about while the person has given the chat the whole screen. */
export const READ_TOOLS: ReadonlySet<string> = new Set([...UNTARGETED, "get_window_state", "zoom", "verify_state"]);

/** Tools that send keystrokes or a value into the window. */
const TYPING: ReadonlySet<string> = new Set(["type_text", "set_value", "press_key", "hotkey"]);

export type AskReason = "foreground" | "pick" | "password" | "unreadable";

export type Verdict =
  | { kind: "refuse"; text: string }
  | {
      kind: "forward";
      args: Record<string, unknown>;
      asks: AskReason[];
      window: WindowRef | null;
      /** The call uses the person's own pointer or keyboard: `reach` is checked right before it is sent. */
      foreground: boolean;
    };

export interface WindowRef {
  pid: number;
  windowId: number;
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Snapshot extends WindowRef {
  /** Rows the tree marks as password fields. */
  passwords: Set<number>;
  /** The walk found actionable elements. */
  readable: boolean;
  /** The walk was not cut short: no password row means the window shows none. */
  whole: boolean;
}

/** A picture the agent takes coordinates from, and where its window was then. */
interface Picture {
  width: number;
  height: number;
  bounds: Bounds | null;
}

export interface GuardContext {
  target: WindowRef | null;
  /** The windows the chat may use now, while the person gave it the whole screen; null otherwise. */
  wholeScreen: readonly WindowRef[] | null;
  /** The project lets the agent pick its window (with a card). */
  agentMayPick: boolean;
  /** Properties the tool's input schema takes, to fill in the target's pid and window_id. */
  properties: ReadonlySet<string>;
  /** Cua Driver clicks this window's elements with the real pointer even in the background (LibreOffice). */
  pointerClicks: (windowId: number) => boolean;
}

/** How deep Cua Driver walks a tree by default; a shallower walk is not flagged as cut short. */
const WHOLE_DEPTH = 25;

const TOKEN = /^(s[0-9a-f]{8}):(\d+)$/;

export const NO_WHOLE_SCREEN = "This chat does not have the whole screen. Only the person can give it: ask them to pick Whole screen in the chat's computer use.";
const UNUSABLE = "That window cannot be used: it is gone, runs as administrator, or is Zomfy's own. list_windows shows the ones this chat may use.";
const READ_AGAIN = "Read the window again with get_window_state before using the pointer in it.";

function int(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) ? value : null;
}

function given(value: unknown): boolean {
  return value !== undefined && value !== null;
}

function boundsOf(value: unknown): Bounds | null {
  const b = value as Partial<Record<keyof Bounds, unknown>> | undefined;
  const [x, y, width, height] = [int(b?.x), int(b?.y), int(b?.width), int(b?.height)];
  return x === null || y === null || width === null || height === null ? null : { x, y, width, height };
}

/** One chat's view of what its agent read: snapshots of its windows, and its once-per-chat approvals. */
export class ChatGuard {
  private readonly snapshots = new Map<string, Snapshot>();
  /** The latest snapshot of each window read as a whole (no query, no shallow walk), by window id. */
  private readonly latest = new Map<number, string>();
  private readonly pictures = new Map<number, Picture>();
  /** The last zoom, per process as Cua Driver keeps it. */
  private readonly zooms = new Map<number, Picture & { windowId: number }>();
  /** Windows the person let the agent type into although their tree cannot be read (decision 4). */
  private readonly unreadableApproved = new Set<number>();

  /** Forgets what was read: a new target starts over. */
  reset(): void {
    this.snapshots.clear();
    this.latest.clear();
    this.pictures.clear();
    this.zooms.clear();
    this.unreadableApproved.clear();
  }

  approveUnreadable(windowId: number): void {
    this.unreadableApproved.add(windowId);
  }

  check(tool: string, args: Record<string, unknown>, ctx: GuardContext): Verdict {
    const refuse = (text: string): Verdict => ({ kind: "refuse", text });
    if (!OFFERED_TOOLS.has(tool)) return refuse(`${tool} is not offered by Zomfy's computer server.`);
    const target = args.target as { kind?: unknown } | null | undefined;
    if ((given(args.scope) && args.scope !== "window") || (given(target) && target?.kind !== "window"))
      return refuse("This chat acts in windows only, never by screen coordinates. Name the window and use the coordinates of its own picture.");
    // Cua Driver reads the mode without regard to case: only the spellings checked here get through.
    if (given(args.delivery_mode) && args.delivery_mode !== "background" && args.delivery_mode !== "foreground")
      return refuse('delivery_mode is "background" or "foreground".');
    // It would write a file wherever the agent says, with no approval.
    if (given(args.screenshot_out_file) && (ctx.wholeScreen || tool === "get_desktop_state"))
      return refuse("screenshot_out_file is not offered: the picture comes back in the reply.");
    if (tool === "get_desktop_state" && !ctx.wholeScreen) return refuse(NO_WHOLE_SCREEN);
    if (UNTARGETED.has(tool)) return { kind: "forward", args, asks: [], window: null, foreground: false };

    const named = this.addressed(args);
    if ("refuse" in named) return refuse(named.refuse);
    const found = ctx.wholeScreen ? anyWindow(named, ctx.wholeScreen) : targetWindow(named, ctx);
    if ("refuse" in found) return refuse(found.refuse);
    const { window } = found;
    const asks: AskReason[] = found.picked ? ["pick"] : [];

    const filled = { ...args };
    if (typeof args.element_token !== "string" && !given(target)) {
      if (ctx.properties.has("pid")) filled.pid = window.pid;
      if (ctx.properties.has("window_id")) filled.window_id = window.windowId;
    }
    const foreground = args.delivery_mode === "foreground" || (tool === "click" && typeof args.element_token === "string" && ctx.pointerClicks(window.windowId));
    if (foreground) asks.push("foreground");
    if (TYPING.has(tool)) {
      const typing = this.typingAsk(args, window);
      if ("refuse" in typing) return refuse(typing.refuse);
      if (typing.ask) asks.push(typing.ask);
    }
    return { kind: "forward", args: filled, asks, window, foreground };
  }

  /**
   * Why a foreground call's pointer could land outside its window, as the window is now; null when it
   * cannot. Cua Driver sends the pointer to the point it is given without looking at what is there.
   */
  reach(args: Record<string, unknown>, window: WindowRef, now: Bounds): string | null {
    const points = [
      [args.x, args.y],
      [args.from_x, args.from_y],
      [args.to_x, args.to_y],
    ].filter(([x, y]) => given(x) || given(y));
    const read = this.pictures.get(window.windowId);
    if (points.length === 0) {
      // An element clicked at the place it was read at: the window must not have moved since.
      const still = typeof args.element_token !== "string" || args.delivery_mode === "foreground" || (!!read?.bounds && JSON.stringify(read.bounds) === JSON.stringify(now));
      return still ? null : `The window moved since it was read. ${READ_AGAIN}`;
    }
    const zoom = this.zooms.get(window.pid);
    const picture = args.from_zoom === true ? (zoom?.windowId === window.windowId ? zoom : undefined) : read;
    if (!picture?.bounds) return READ_AGAIN;
    if (picture.bounds.width !== now.width || picture.bounds.height !== now.height) return `The window changed size since it was read. ${READ_AGAIN}`;
    const inside = (value: unknown, size: number) => typeof value === "number" && value >= 0 && value < size;
    return points.every(([x, y]) => inside(x, picture.width) && inside(y, picture.height)) ? null : "Those coordinates are outside the window's picture.";
  }

  /** The window a call names, from its element token, its `target`, and its pid and window_id; all must agree. */
  private addressed(args: Record<string, unknown>): { pid: number | null; windowId: number | null } | { refuse: string } {
    const names: { pid: unknown; windowId: unknown }[] = [{ pid: args.pid, windowId: args.window_id }];
    if (given(args.element_token)) {
      const match = TOKEN.exec(String(args.element_token));
      const snapshot = match ? this.snapshots.get(match[1]!) : undefined;
      if (!snapshot) return { refuse: "That element token is not from a read of a window this chat may use. Read it with get_window_state first." };
      names.push(snapshot);
    }
    const target = args.target as { pid?: unknown; window_id?: unknown } | null | undefined;
    if (target) {
      if (!given(target.pid) || !given(target.window_id)) return { refuse: "A window target names its pid and window_id." };
      names.push({ pid: target.pid, windowId: target.window_id });
    }
    const one = (values: unknown[]): number | null | undefined => {
      const said = new Set(values.filter(given));
      if (said.size === 0) return null;
      return said.size === 1 ? (int([...said][0]) ?? undefined) : undefined;
    };
    const pid = one(names.map((n) => n.pid));
    const windowId = one(names.map((n) => n.windowId));
    if (pid === undefined || windowId === undefined) return { refuse: "The call names its window in two ways that do not agree, or not by number." };
    return { pid, windowId };
  }

  private typingAsk(args: Record<string, unknown>, window: WindowRef): { ask: AskReason | null } | { refuse: string } {
    const token = typeof args.element_token === "string" ? TOKEN.exec(args.element_token) : null;
    if (token) {
      const snapshot = this.snapshots.get(token[1]!)!;
      return { ask: snapshot.passwords.has(Number(token[2])) ? "password" : null };
    }
    const latest = this.latest.get(window.windowId);
    const snapshot = latest ? this.snapshots.get(latest) : undefined;
    if (!snapshot) return { refuse: "Read the window with get_window_state (without query or max_depth) before typing into it." };
    // Without an element the focused field is unknown (the driver does not report focus on Windows):
    // a window that shows a password field asks.
    if (snapshot.passwords.size > 0) return { ask: "password" };
    // A read that ran out of time proves nothing about the tree, so the approval does not cover it.
    if (!snapshot.readable) return { ask: snapshot.whole && this.unreadableApproved.has(window.windowId) ? null : "unreadable" };
    if (!snapshot.whole)
      return { refuse: "The last read of the window was cut short, so a password field may be missing from it. Name the field with element_token, or read again with a larger max_elements and timeout_ms." };
    return { ask: null };
  }

  /** Learns what a read showed: the picture its coordinates come from, its snapshot, password rows and whether the tree was readable. */
  record(tool: string, args: Record<string, unknown>, result: DriverResult, window: WindowRef | null): void {
    if (!window || result.isError) return;
    const s = result.structuredContent ?? {};
    if (tool === "zoom") {
      const [width, height] = [int(s.width), int(s.height)];
      const bounds = this.pictures.get(window.windowId)?.bounds ?? null;
      if (width !== null && height !== null) this.zooms.set(window.pid, { width, height, bounds, windowId: window.windowId });
      return;
    }
    if (tool !== "get_window_state") return;
    const [width, height] = [int(s.screenshot_width), int(s.screenshot_height)];
    if (width !== null && height !== null && args.display_only !== true) this.pictures.set(window.windowId, { width, height, bounds: boundsOf(s.window_bounds) });
    const id = typeof s.snapshot_id === "string" ? s.snapshot_id : null;
    // A picture alone says nothing about the tree: what the last walk found stays.
    if (!id || args.include_accessibility_tree === false) return;
    const passwords = passwordRows(s);
    const count = typeof s.element_count === "number" ? s.element_count : 0;
    const previous = this.latest.get(window.windowId);
    const prior = previous ? this.snapshots.get(previous) : undefined;
    // A diff read (`since`) lists only what changed: keep what the earlier read knew.
    const diff = typeof s.since_status === "string" && s.since_status.startsWith("diff");
    for (const row of diff ? (prior?.passwords ?? []) : []) passwords.add(row);
    this.snapshots.set(id, { ...window, passwords, readable: count > 0 || (diff && !!prior?.readable), whole: s.truncated !== true });
    // A query or a shallow walk leaves rows out: it cannot say the window has no password field.
    const shallow = given(args.max_depth) && !(Number(args.max_depth) >= WHOLE_DEPTH);
    if ((!given(args.query) || args.query === "") && !shallow) this.latest.set(window.windowId, id);
  }
}

type Found = { window: WindowRef; picked: boolean } | { refuse: string };

/** With the whole screen: any window in the list, named exactly (the driver would pick one of a process's itself). */
function anyWindow(named: { pid: number | null; windowId: number | null }, windows: readonly WindowRef[]): Found {
  if (named.windowId === null) return { refuse: "Name the window with window_id; list_windows shows them." };
  const window = windows.find((w) => w.windowId === named.windowId && (named.pid === null || w.pid === named.pid));
  return window ? { window: { pid: window.pid, windowId: window.windowId }, picked: false } : { refuse: UNUSABLE };
}

/** With one window: the target, or the one the agent picks over it where the project lets it. */
function targetWindow(named: { pid: number | null; windowId: number | null }, ctx: GuardContext): Found {
  const window = ctx.target;
  if (named.windowId !== null && named.windowId !== window?.windowId) {
    if (ctx.agentMayPick && named.pid !== null) return { window: { pid: named.pid, windowId: named.windowId }, picked: true };
    return {
      refuse: window
        ? "That window is not the one this chat may use. Use the picked window, or ask the person to pick another."
        : "No window is picked for this chat. Ask the person to pick one.",
    };
  }
  if (!window) return { refuse: "No window is picked for this chat. Ask the person to pick one." };
  if (named.pid !== null && named.pid !== window.pid) return { refuse: "That process is not the picked window's. Use the picked window." };
  return { window, picked: false };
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
