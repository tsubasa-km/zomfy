// Computer use (docs/specs/computer-use.md): agents read and act in one desktop window through Cua
// Driver, behind the daemon's own `computer` MCP server. The host allows it, the project sets a
// mode, and a chat in a project set to ask turns it on; the person (or, where the project lets it,
// the agent) picks the chat's target window. The person, never the agent, can give a chat the whole
// screen instead.

/** The MCP server name agents see the tools under (`mcp__computer__click`…). */
export const COMPUTER_MCP_SERVER_NAME = 'computer'

/** A project's choice: no chat uses the computer, each chat turns it on, or every chat has it. */
export type ComputerUseProjectMode = 'off' | 'ask' | 'on'

/** Why a host cannot run computer use: not Windows, or a daemon with no interactive desktop (Session 0, SSH, a service). */
export type ComputerUseUnavailable = 'not-windows' | 'no-desktop'

/**
 * Where the host's Cua Driver is: none usable, the one Zomfy installed, one on PATH at the pinned
 * version, or one on PATH at another version (never run).
 */
export type ComputerUseDriverState = 'missing' | 'installed' | 'path' | 'path-other-version'

export interface ComputerUseHostStatus {
  /** null when this host can run computer use. */
  unavailable: ComputerUseUnavailable | null
  /** The person allowed computer use on this host (off by default). */
  allowed: boolean
  /** The Cua Driver version this Zomfy release is built and tested against. */
  pinnedVersion: string
  driver: {
    state: ComputerUseDriverState
    /** The version found; for `path-other-version`, the one that is not run. */
    version: string | null
  }
  /** Set while an install runs or after one failed; null otherwise. */
  install: { running: boolean; error: string | null } | null
}

/** A top-level window of the host's desktop, as the picker and the target show it. */
export interface ComputerUseWindow {
  pid: number
  /** The window's HWND. */
  windowId: number
  title: string
  /** The program's file name (`notepad.exe`). */
  app: string
  minimized: boolean
  bounds: { x: number; y: number; width: number; height: number }
}

/** A chat's own computer-use state, kept on its session. */
export interface ChatComputerUse {
  /** Turned on in this chat; used when its project is set to ask (or it has no project). */
  on?: boolean
  /** The window the chat may act in; null or absent when none is picked. */
  target?: ComputerUseWindow | null
  /**
   * The person gave this chat the whole screen: it reads the desktop and acts in any window but
   * Zomfy's own and elevated ones. Absent when off; `target` is null while it is on.
   */
  wholeScreen?: true
  /**
   * What it is doing now, set by the daemon: a driver call running, or a card waiting for the person.
   * Thread state like `status`, so it reaches every window with the thread list; absent when idle.
   */
  activity?: ComputerUseActivity
}

/** What the person gives a chat to act in: one window, every window, or nothing. */
export type ComputerUsePick = { pid: number; windowId: number } | 'whole-screen' | null

/** What a chat's computer use is doing: nothing, a driver call running, or a card waiting for the person. */
export type ComputerUseActivity = 'idle' | 'acting' | 'asking'

/** Whether a chat gets the `computer` server: the host can and allows it, and the project (or the chat) turns it on. */
export function computerUseOn(
  host: Pick<ComputerUseHostStatus, 'unavailable' | 'allowed' | 'driver'> | null,
  projectMode: ComputerUseProjectMode | undefined | null,
  chat: ChatComputerUse | undefined | null,
  hasProject: boolean
): boolean {
  if (!host || host.unavailable !== null || !host.allowed) return false
  if (host.driver.state !== 'installed' && host.driver.state !== 'path') return false
  const mode = hasProject ? (projectMode ?? 'off') : 'ask'
  return mode === 'on' || (mode === 'ask' && chat?.on === true)
}

export const COMPUTER_USE_METHODS = {
  computerUseStatus: '_harness/computerUse/status',
  computerUseInstall: '_harness/computerUse/install',
  computerUseSetAllowed: '_harness/computerUse/setAllowed',
  computerUseWindows: '_harness/computerUse/windows',
  computerUseThumbnail: '_harness/computerUse/thumbnail',
  computerUseSetChat: '_harness/computerUse/setChat',
  computerUsePick: '_harness/computerUse/pick',
  computerUseStop: '_harness/computerUse/stop'
} as const

export interface ComputerUseRequests {
  [COMPUTER_USE_METHODS.computerUseStatus]: { params: Record<string, never>; result: ComputerUseHostStatus }
  /** Downloads the pinned Cua Driver, checks its SHA-256 and puts it under the Zomfy home. */
  [COMPUTER_USE_METHODS.computerUseInstall]: { params: Record<string, never>; result: ComputerUseHostStatus }
  [COMPUTER_USE_METHODS.computerUseSetAllowed]: { params: { allowed: boolean }; result: ComputerUseHostStatus }
  /** The windows a chat may pick: elevated windows, Zomfy's own and the driver's overlay left out. */
  [COMPUTER_USE_METHODS.computerUseWindows]: { params: Record<string, never>; result: ComputerUseWindow[] }
  /** A small PNG (base64) of the window; null when it has no pixels (minimized) or cannot be read. */
  [COMPUTER_USE_METHODS.computerUseThumbnail]: { params: { pid: number; windowId: number }; result: { png: string | null } }
  /** Turns computer use on or off in one chat (a project set to ask, or no project). */
  [COMPUTER_USE_METHODS.computerUseSetChat]: { params: { sessionId: string; on: boolean }; result: ChatComputerUse }
  /** Gives the chat a window (an elevated one is refused) or the whole screen, in place of what it had; null takes it away. */
  [COMPUTER_USE_METHODS.computerUsePick]: {
    params: { sessionId: string; pick: ComputerUsePick }
    result: ChatComputerUse
  }
  /** Stops one chat's computer use (its running call and its turn), or every chat's when no id is given. */
  [COMPUTER_USE_METHODS.computerUseStop]: { params: { sessionId?: string }; result: { stopped: string[] } }
}
