// Finding and ending a preview slot's browser (scripts/preview.ts).
//
// On Windows, msedge.exe starts again as a new process right after it is launched (its command line
// then carries --edge-skip-compat-layer-relaunch) and the launched process exits. The PID preview.ts
// recorded is gone by then and the browser that stays is no child of anything it started, so killing
// the recorded process tree leaves the browser running. A slot's browser is found instead by its
// profile folder (--user-data-dir), which belongs to that slot alone: another slot's browser and the
// person's own Edge have other folders and are never touched.

import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

/** The --user-data-dir a command line names, or null. */
export function userDataDirOf(commandLine: string): string | null {
  const match = /--user-data-dir=(?:"([^"]*)"|(\S+))/.exec(commandLine);
  return match ? (match[1] ?? match[2] ?? null) : null;
}

/** Whether a process with this command line uses exactly this profile folder (case-insensitive on Windows). */
export function usesProfile(commandLine: string, profileDir: string, windows = process.platform === "win32"): boolean {
  const dir = userDataDirOf(commandLine);
  if (dir === null) return false;
  const a = resolve(dir).replace(/[\\/]+$/, "");
  const b = resolve(profileDir).replace(/[\\/]+$/, "");
  return windows ? a.toLowerCase() === b.toLowerCase() : a === b;
}

/** Windows: every msedge.exe with its PID and command line. */
function edgeProcesses(): { pid: number; commandLine: string }[] {
  const script =
    "Get-CimInstance Win32_Process -Filter \"Name='msedge.exe'\" | Select-Object ProcessId, CommandLine | ConvertTo-Json -Compress";
  const out = spawnSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true });
  const text = out.stdout?.trim();
  if (!text) return [];
  const parsed = JSON.parse(text) as { ProcessId: number; CommandLine: string | null } | { ProcessId: number; CommandLine: string | null }[];
  return (Array.isArray(parsed) ? parsed : [parsed]).map((p) => ({ pid: p.ProcessId, commandLine: p.CommandLine ?? "" }));
}

/** The PIDs of the browser processes that use this profile folder (Windows only; elsewhere none). */
export function slotBrowserPids(profileDir: string): number[] {
  if (process.platform !== "win32") return [];
  return edgeProcesses()
    .filter((p) => usesProfile(p.commandLine, profileDir, true))
    .map((p) => p.pid);
}

/** Ends every browser process that uses this profile folder; returns how many there were. */
export function stopSlotBrowser(profileDir: string): number {
  const pids = slotBrowserPids(profileDir);
  for (const pid of pids) spawnSync("taskkill", ["/T", "/F", "/PID", String(pid)], { stdio: "ignore", windowsHide: true });
  return pids.length;
}
