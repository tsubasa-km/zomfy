// What Windows says about this daemon's desktop and about another process's integrity level
// (docs/specs/computer-use.md, "Where it runs" and the refusal of elevated windows). Through bun:ffi,
// as listening-ports.ts reads the process list.

import { dlopen, FFIType, ptr } from "bun:ffi";

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const TOKEN_QUERY = 0x0008;
const TOKEN_INTEGRITY_LEVEL = 25;
const UOI_FLAGS = 1;
const WSF_VISIBLE = 1;

function libs() {
  const kernel32 = dlopen("kernel32.dll", {
    GetCurrentProcessId: { args: [], returns: FFIType.u32 },
    ProcessIdToSessionId: { args: [FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
    OpenProcess: { args: [FFIType.u32, FFIType.i32, FFIType.u32], returns: FFIType.i64 },
    CloseHandle: { args: [FFIType.i64], returns: FFIType.i32 },
  });
  const advapi32 = dlopen("advapi32.dll", {
    OpenProcessToken: { args: [FFIType.i64, FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
    GetTokenInformation: { args: [FFIType.i64, FFIType.u32, FFIType.ptr, FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
  });
  const user32 = dlopen("user32.dll", {
    GetProcessWindowStation: { args: [], returns: FFIType.i64 },
    GetUserObjectInformationW: { args: [FFIType.i64, FFIType.i32, FFIType.ptr, FFIType.u32, FFIType.ptr], returns: FFIType.i32 },
  });
  return { kernel32: kernel32.symbols, advapi32: advapi32.symbols, user32: user32.symbols };
}

let loaded: ReturnType<typeof libs> | null = null;
function win() {
  loaded ??= libs();
  return loaded;
}

/**
 * Whether this process runs on a desktop a person sees: not Session 0 (services, SSH), and on a
 * visible window station (WinSta0). False off Windows.
 */
export function hasInteractiveDesktop(platform: string = process.platform): boolean {
  if (platform !== "win32") return false;
  const { kernel32, user32 } = win();
  const session = new Uint32Array(1);
  if (!kernel32.ProcessIdToSessionId(kernel32.GetCurrentProcessId(), ptr(session)) || session[0] === 0) return false;
  const station = user32.GetProcessWindowStation();
  if (!station) return false;
  const flags = new Uint32Array(3);
  const needed = new Uint32Array(1);
  if (!user32.GetUserObjectInformationW(station, UOI_FLAGS, ptr(flags), flags.byteLength, ptr(needed))) return false;
  return (flags[2]! & WSF_VISIBLE) !== 0;
}

/** A process's mandatory integrity level (0x2000 Medium, 0x3000 High…); null when it cannot be read. */
export function integrityLevel(pid: number): number | null {
  const { kernel32, advapi32 } = win();
  const process = kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
  if (!process) return null;
  try {
    const tokenOut = new BigInt64Array(1);
    if (!advapi32.OpenProcessToken(process, TOKEN_QUERY, ptr(tokenOut))) return null;
    const token = tokenOut[0]!;
    try {
      const buf = new Uint8Array(128);
      const needed = new Uint32Array(1);
      if (!advapi32.GetTokenInformation(token, TOKEN_INTEGRITY_LEVEL, ptr(buf), buf.byteLength, ptr(needed))) return null;
      // TOKEN_MANDATORY_LABEL: a pointer to the SID, which the call wrote into the same buffer. Read
      // byte by byte: taking `buf.buffer` may move a small array's storage away from ptr(buf).
      const offset = Number(u64(buf, 0) - BigInt(ptr(buf)));
      if (offset < 8 || offset + 8 > buf.byteLength) return null;
      const count = buf[offset + 1]!;
      if (count === 0 || offset + 8 + 4 * count > buf.byteLength) return null;
      return Number(u64(buf, offset + 8 + 4 * (count - 1)) & 0xffffffffn);
    } finally {
      kernel32.CloseHandle(token);
    }
  } finally {
    kernel32.CloseHandle(process);
  }
}

/** Little-endian bytes from `at`, up to eight (fewer at the buffer's end). */
function u64(buf: Uint8Array, at: number): bigint {
  let value = 0n;
  for (let i = Math.min(7, buf.byteLength - at - 1); i >= 0; i--) value = (value << 8n) | BigInt(buf[at + i]!);
  return value;
}

/**
 * Whether Windows keeps this process from driving `pid` (UIPI): its integrity level is above ours,
 * or it cannot even be read, which a Medium process meets on elevated and protected processes.
 */
export function outOfReach(pid: number): boolean {
  const own = integrityLevel(win().kernel32.GetCurrentProcessId());
  const theirs = integrityLevel(pid);
  return own === null || theirs === null || theirs > own;
}
