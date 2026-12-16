// Which windows are Zomfy's own (docs/specs/computer-use.md, "The whole screen"): an agent must never
// act in them, or it could press its own approval cards. Told by process and by owner, never by title.

import { dlopen, FFIType, ptr } from "bun:ffi";
import { readProcesses, type ProcessEntry } from "../../listening-ports.ts";

const APPS = new Set(["zomfy.exe", "zomfy-dev.exe"]);
/** The web view's own windows (developer tools, popups) belong to a process the app starts. */
const WEB_VIEW = "msedgewebview2.exe";

const GA_ROOTOWNER = 3;
const GW_HWNDPREV = 3;
const GWL_EXSTYLE = -20;
const WS_EX_TOPMOST = 0x8n;
const WS_EX_TRANSPARENT = 0x20n;
/** A z-order this deep means it changed while it was walked. */
const MAX_WALK = 5000;

const DWMWA_CLOAKED = 14;

function open() {
  const dwm = dlopen("dwmapi.dll", { DwmGetWindowAttribute: { args: [FFIType.i64, FFIType.u32, FFIType.ptr, FFIType.u32], returns: FFIType.i32 } });
  const user = dlopen("user32.dll", {
    GetAncestor: { args: [FFIType.i64, FFIType.u32], returns: FFIType.i64 },
    GetWindow: { args: [FFIType.i64, FFIType.u32], returns: FFIType.i64 },
    GetWindowThreadProcessId: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.u32 },
    GetWindowRect: { args: [FFIType.i64, FFIType.ptr], returns: FFIType.i32 },
    GetWindowLongPtrW: { args: [FFIType.i64, FFIType.i32], returns: FFIType.i64 },
    IsWindowVisible: { args: [FFIType.i64], returns: FFIType.i32 },
    IsIconic: { args: [FFIType.i64], returns: FFIType.i32 },
    GetClassNameW: { args: [FFIType.i64, FFIType.ptr, FFIType.i32], returns: FFIType.i32 },
  });
  return { ...user.symbols, ...dwm.symbols };
}

let loaded: ReturnType<typeof open> | null = null;
function api() {
  loaded ??= open();
  return loaded;
}

/** The app's processes, and its web view's, in a process table. */
export function zomfyPids(processes: ReadonlyMap<number, Pick<ProcessEntry, "ppid" | "name">>): Set<number> {
  const name = (pid: number | null) => (pid === null ? "" : (processes.get(pid)?.name ?? "").toLowerCase());
  const pids = new Set<number>();
  for (const [pid, entry] of processes) {
    if (APPS.has(name(pid)) || (name(pid) === WEB_VIEW && APPS.has(name(entry.ppid)))) pids.add(pid);
  }
  return pids;
}

function pidOf(window: bigint | number): number {
  const pid = new Uint32Array(1);
  api().GetWindowThreadProcessId(window, ptr(pid));
  return pid[0]!;
}

function ownedBy(pids: ReadonlySet<number>, window: bigint | number): boolean {
  if (pids.has(pidOf(window))) return true;
  const owner = api().GetAncestor(window, GA_ROOTOWNER);
  return !!owner && pids.has(pidOf(owner));
}

function rect(window: bigint | number): Int32Array | null {
  const r = new Int32Array(4);
  return api().GetWindowRect(window, ptr(r)) ? r : null;
}

/** On another virtual desktop, or hidden by the system: not on screen although "visible". */
function cloaked(window: bigint | number): boolean {
  const value = new Uint32Array(1);
  return api().DwmGetWindowAttribute(window, DWMWA_CLOAKED, ptr(value), 4) === 0 && value[0] !== 0;
}

export interface ZomfyWindows {
  /** The window is Zomfy's, or one of Zomfy's windows owns it. */
  owns: (windowId: number) => boolean;
  /**
   * One of Zomfy's windows lies over the window and would take the pointer. `raised` says the window
   * is brought to the front first, so that only windows always on top still lie over it.
   */
  covers: (windowId: number, raised: boolean) => boolean;
}

/** Reads the process table once; the answers are about the windows as they are when asked. */
export async function zomfyWindows(): Promise<ZomfyWindows> {
  const pids = zomfyPids(await readProcesses(new Set()));
  return {
    owns: (windowId) => ownedBy(pids, windowId),
    covers: (windowId, raised) => {
      const win = api();
      const under = rect(windowId);
      if (!under) return true;
      let window = win.GetWindow(windowId, GW_HWNDPREV);
      for (let walked = 0; window; walked++) {
        if (walked > MAX_WALK) return true;
        const style = BigInt(win.GetWindowLongPtrW(window, GWL_EXSTYLE));
        // The frame around what an agent operates lets the pointer through.
        const takesPointer = win.IsWindowVisible(window) && !win.IsIconic(window) && !cloaked(window) && (style & WS_EX_TRANSPARENT) === 0n;
        if (takesPointer && (!raised || (style & WS_EX_TOPMOST) !== 0n) && ownedBy(pids, window)) {
          const over = rect(window);
          if (!over || (over[0]! < under[2]! && over[2]! > under[0]! && over[1]! < under[3]! && over[3]! > under[1]!)) return true;
        }
        window = win.GetWindow(window, GW_HWNDPREV);
      }
      return false;
    },
  };
}

/** LibreOffice's windows, whose elements Cua Driver 0.73.7 clicks with the real pointer even in the background. */
export function clickedByPointer(windowId: number): boolean {
  const name = new Uint16Array(64);
  const length = api().GetClassNameW(windowId, ptr(name), name.length);
  return String.fromCharCode(...name.subarray(0, length)).startsWith("SAL");
}
