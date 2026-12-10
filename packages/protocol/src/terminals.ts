import type { TuiAgentId } from './tui-agents'

/** The command grammar a terminal's shell reads, for quoting typed or dropped text. */
export type TerminalShellKind = 'posix' | 'powershell' | 'cmd'

/** A chat code block a terminal runs under, instead of being a tab. */
export interface InlineTerminalAnchor {
  sessionId: string
  /** Identifies the block within the chat (row and source line). */
  blockKey: string
}

export interface TerminalInfo {
  id: string
  folderId: string
  /** The title to show: the user's own title, else the latest OSC title, else the shell's label. */
  title: string
  /** Shell program the terminal was started with. */
  shell: string
  shellId: string
  shellKind?: TerminalShellKind
  /** Follows OSC 7 when the shell reports directory changes. */
  cwd: string
  createdAt: number
  /** Bumped by a restart, so views know to drop the old screen. */
  startedAt?: number
  /** null while the shell runs. */
  exitCode: number | null
  /** Agent CLI the tab was launched with. */
  agent?: TuiAgentId | null
  /** Title set with "Set Title…"; wins over OSC titles. */
  customTitle?: string | null
  /** Set while the terminal shows under a chat code block; null or absent for a tab. */
  inline?: InlineTerminalAnchor | null
  /** Its host stopped while it ran (an app restart); the output is what it printed before. */
  endedWithHost?: boolean
  /** The saved SSH connection the tab logs in to (ssh-connections.ts); absent for a local shell. */
  connection?: import('./ssh-connections').TerminalConnection | null
  /** An agent typing into the terminal (terminal_send), or held back by the person; absent when none is. */
  agentControl?: TerminalAgentControl | null
}

/**
 * `driving`: a chat's agent typed into the terminal lately. `held`: the person took it back (typed in
 * it, or pressed Stop), and agents may not type until they hand it back.
 */
export interface TerminalAgentControl {
  state: 'driving' | 'held'
  /** The chat whose agent typed last. */
  sessionId: string
  chatTitle: string
  since: number
}

export interface ShellOption {
  id: string
  label: string
}

export interface TerminalOutput {
  terminalId: string
  data: string
}

export interface DetectedAgents {
  agents: TuiAgentId[]
  /** The daemon host's platform; the probe ran there, not on the client. */
  platform: string
}

export type QuickCommandScope = { type: 'global' } | { type: 'project'; projectId: string }

interface QuickCommandBase {
  id: string
  label: string
  scope: QuickCommandScope
}

export type QuickCommand =
  | (QuickCommandBase & { action: 'terminal-command'; command: string; appendEnter: boolean })
  /**
   * Starts a chat thread with `agent` and sends `prompt` (docs/specs/agents-only-as-chats.md). `agent` is
   * kept as saved: only one of CHAT_AGENT_IDS runs; the window greys any other.
   */
  | (QuickCommandBase & { action: 'agent-prompt'; agent: string; prompt: string })

type WithoutScope<T> = T extends unknown ? Omit<T, 'scope'> : never

/**
 * A command of a repository's `.zomfy/quick-commands.yaml` (docs/specs/repo-zomfy-folder.md). It has no
 * scope: it belongs to the folder it was read from. `file` is the file's absolute path on the host.
 */
export type RepoQuickCommand = WithoutScope<QuickCommand> & { source: 'repo'; file: string }

/** A listed command: the person's own (`quick-commands.json`) or the tools' folder's repository's. */
export type ListedQuickCommand = (QuickCommand & { source: 'own' }) | RepoQuickCommand

export interface QuickCommandList {
  /** The person's own commands, then the repository's in the file's order. */
  commands: ListedQuickCommand[]
  /** The repository's file exists but cannot be read: its path and the parser's message. */
  repoError?: { file: string; message: string }
  /**
   * The tools' folder is inside a git repository, so its `.zomfy/quick-commands.yaml` can be saved to
   * (docs/specs/quick-command-destinations.md); absent when no folder was asked for.
   */
  inRepository?: boolean
}

type WithoutScopeAndId<T> = T extends unknown ? Omit<T, 'scope' | 'id'> & { id?: string } : never

/**
 * A repository's quick command as the dialog saves it (docs/specs/quick-command-destinations.md).
 * Without `id` it is a new one, and the daemon picks an id no other entry of the file has.
 */
export type RepoQuickCommandEntry = WithoutScopeAndId<QuickCommand>

/** Saves to the person's own list (`quick-commands.json`) or to the tools' folder's `.zomfy/quick-commands.yaml`. */
export type QuickCommandSaveParams =
  | { place: 'own'; command: QuickCommand }
  | { place: 'repo'; folderId: string; command: RepoQuickCommandEntry }

export type QuickCommandRemoveParams = { place: 'own'; id: string } | { place: 'repo'; folderId: string; id: string }

export interface CreateTerminalParams {
  folderId: string
  shellId?: string
  cols: number
  rows: number
  /** Launches this agent CLI in the new shell. */
  agent?: TuiAgentId
  /** Initial prompt for `agent`. */
  prompt?: string
  /** Typed verbatim into the shell once it is ready; end it with a carriage return to run it (quick commands). */
  command?: string
  /**
   * Lines run once the shell is ready, as if pasted and Enter pressed (a chat code block's Run): one
   * bracketed paste when the shell turned bracketed paste on, else each line typed with its Enter.
   */
  pastedLines?: string[]
  /** Starts the terminal under a chat code block rather than as a tab. */
  inline?: InlineTerminalAnchor
}

export const TERMINAL_METHODS = {
  shellsList: '_harness/terminals/shells',
  terminalsList: '_harness/terminals/list',
  terminalCreate: '_harness/terminals/create',
  terminalAttach: '_harness/terminals/attach',
  terminalInput: '_harness/terminals/input',
  terminalResize: '_harness/terminals/resize',
  terminalClose: '_harness/terminals/close',
  terminalRestart: '_harness/terminals/restart',
  terminalRename: '_harness/terminals/rename',
  terminalSetInline: '_harness/terminals/setInline',
  terminalResolvePaths: '_harness/terminals/resolvePaths',
  terminalAgentControl: '_harness/terminals/agentControl',
  agentsDetect: '_harness/terminals/agents',
  quickCommandsList: '_harness/quickCommands/list',
  quickCommandSave: '_harness/quickCommands/save',
  quickCommandRemove: '_harness/quickCommands/remove'
} as const

export interface TerminalRequests {
  [TERMINAL_METHODS.shellsList]: { params: Record<string, never>; result: ShellOption[] }
  [TERMINAL_METHODS.terminalsList]: { params: Record<string, never>; result: TerminalInfo[] }
  [TERMINAL_METHODS.terminalCreate]: { params: CreateTerminalParams; result: TerminalInfo }
  /** Recent output, so a reloaded window repaints the screen before live output resumes. */
  [TERMINAL_METHODS.terminalAttach]: { params: { terminalId: string }; result: { buffer: string } }
  [TERMINAL_METHODS.terminalInput]: { params: { terminalId: string; data: string }; result: Record<string, never> }
  [TERMINAL_METHODS.terminalResize]: {
    params: { terminalId: string; cols: number; rows: number }
    result: Record<string, never>
  }
  [TERMINAL_METHODS.terminalClose]: { params: { terminalId: string }; result: Record<string, never> }
  /** Starts the tab's shell (and agent, without its prompt) again in place. */
  [TERMINAL_METHODS.terminalRestart]: { params: { terminalId: string }; result: TerminalInfo }
  /** null clears the custom title. */
  [TERMINAL_METHODS.terminalRename]: { params: { terminalId: string; title: string | null }; result: TerminalInfo }
  /** null turns an inline terminal into an ordinary tab. */
  [TERMINAL_METHODS.terminalSetInline]: {
    params: { terminalId: string; inline: InlineTerminalAnchor | null }
    result: TerminalInfo
  }
  /**
   * Resolves path text printed in a terminal against its cwd on the daemon host. Each entry is the
   * workspace-relative path of an existing file inside the terminal's workspace, else null.
   */
  [TERMINAL_METHODS.terminalResolvePaths]: {
    params: { terminalId: string; paths: string[] }
    result: (string | null)[]
  }
  /** `hold` stops agents typing into the terminal; `release` lets them again. */
  [TERMINAL_METHODS.terminalAgentControl]: { params: { terminalId: string; action: 'hold' | 'release' }; result: TerminalInfo }
  [TERMINAL_METHODS.agentsDetect]: { params: { refresh?: boolean }; result: DetectedAgents }
  /** The person's own commands with those of `folderId`'s `.zomfy/quick-commands.yaml`; null lists only the own. */
  [TERMINAL_METHODS.quickCommandsList]: { params: { folderId: string | null }; result: QuickCommandList }
  /**
   * Adds the command, or replaces the one with the same id. The result lists the person's own commands,
   * with the folder's repository's when the place is the repository. A repository's file that cannot be
   * read is never written: the request fails.
   */
  [TERMINAL_METHODS.quickCommandSave]: { params: QuickCommandSaveParams; result: QuickCommandList }
  [TERMINAL_METHODS.quickCommandRemove]: { params: QuickCommandRemoveParams; result: QuickCommandList }
}
