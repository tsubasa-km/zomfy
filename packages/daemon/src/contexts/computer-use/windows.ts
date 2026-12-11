// The windows a chat may pick, from Cua Driver's list_windows: elevated windows, Zomfy's own, the
// driver's cursor overlay and the shell's invisible helpers left out (docs/specs/computer-use.md,
// "Picking the target window").

import type { ComputerUseWindow } from "@zomfy/protocol";
import type { DriverResult } from "./driver-client.ts";

/** Programs whose windows are never offered. */
const LEFT_OUT_APPS = new Set(["zomfy.exe", "zomfy-dev.exe", "cua-driver.exe", "textinputhost.exe", "shellexperiencehost.exe", "searchhost.exe", "startmenuexperiencehost.exe", "lockapp.exe"]);
const LEFT_OUT_TITLES = new Set(["Program Manager", ""]);

interface ListedWindow {
  app_name?: unknown;
  pid?: unknown;
  window_id?: unknown;
  title?: unknown;
  minimized?: unknown;
  bounds?: { x?: unknown; y?: unknown; width?: unknown; height?: unknown };
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function pickableWindows(result: DriverResult, outOfReach: (pid: number) => boolean): ComputerUseWindow[] {
  const listed = Array.isArray(result.structuredContent?.windows) ? (result.structuredContent.windows as ListedWindow[]) : [];
  const windows: ComputerUseWindow[] = [];
  for (const w of listed) {
    const app = typeof w.app_name === "string" ? w.app_name : "";
    const title = typeof w.title === "string" ? w.title : "";
    const pid = num(w.pid);
    const windowId = num(w.window_id);
    const bounds = { x: num(w.bounds?.x), y: num(w.bounds?.y), width: num(w.bounds?.width), height: num(w.bounds?.height) };
    if (!pid || !windowId || LEFT_OUT_APPS.has(app.toLowerCase()) || LEFT_OUT_TITLES.has(title)) continue;
    // Tray and message-only helpers (`…-siw`, 16×16) are not windows a person works in.
    const minimized = w.minimized === true;
    if (!minimized && (bounds.width < 48 || bounds.height < 48)) continue;
    if (outOfReach(pid)) continue;
    windows.push({ pid, windowId, title, app, minimized, bounds });
  }
  return windows;
}

/** The list as the agent reads it. */
export function windowsText(windows: ComputerUseWindow[]): string {
  if (windows.length === 0) return "No windows can be used.";
  return windows
    .map((w) => `- ${w.app} (pid ${w.pid}) "${w.title}" [window_id: ${w.windowId}]${w.minimized ? " minimized" : ""}`)
    .join("\n");
}
