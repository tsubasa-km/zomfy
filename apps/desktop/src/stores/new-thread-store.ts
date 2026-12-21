import { type ChatAgentId, type ChatEffort, type ChatPermissionMode, type SessionOptions, type ThreadModelOptions } from '@zomfy/protocol'
import { defaultChatAgent } from '@/lib/default-chat-agent'
import { getSetting, useSetting } from './settings-store'
import { createExternalStore } from './external-store'

// What the "New thread" tab's composer was last set to: for Claude the permission mode, model and
// effort (other agents' models are remembered apart from Claude's, below), and Codex's Fast chip. The
// next new thread starts from them. Its agent is not remembered: every New thread starts on the
// Settings default, and a pick lasts for its tab only (docs/specs/project-panes.md, "The New thread
// tab"). A permission mode picked here stands until the Settings default is changed there.

/** A New thread tab's draft entry in the chat store (its text and images), beside the sessions' own. */
export const newThreadDraftId = (tabId: string): string => `draft:${tabId}`

/** A pick, and the Settings default it was made over: a different default since then wins. */
interface Remembered<T> {
  value: T
  over: T
}

interface NewThreadChoices {
  permissionMode: Remembered<ChatPermissionMode> | null
  /** Claude's model and effort; null leaves each to Claude's own settings. */
  model: string | null
  effort: ChatEffort | null
  /** Per-agent draft models (Command Code, Codex, OpenCode), remembered apart from Claude's. */
  agentModels: Partial<Record<ChatAgentId, string>>
  /** Codex's Fast-mode chip (docs/specs/codex-fast-mode.md); off unless picked here. */
  codexFastMode: boolean
}

const STORAGE_KEY = 'zomfy.new-thread.v1'
const EMPTY: NewThreadChoices = { permissionMode: null, model: null, effort: null, agentModels: {}, codexFastMode: false }

/**
 * The saved choices, and whether the save holds fields that are gone (the agent remembered before
 * 2026-12-21, Command Code's single model), which are then written back without them once.
 */
export function readChoices(raw: string | null): { choices: NewThreadChoices; stale: boolean } {
  try {
    const saved: unknown = JSON.parse(raw ?? '{}')
    if (!saved || typeof saved !== 'object') return { choices: EMPTY, stale: false }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a JSON object; the fields that are gone are dropped here.
    const { agent, commandCodeModel, ...kept } = saved as Partial<NewThreadChoices> & { agent?: unknown; commandCodeModel?: unknown }
    const choices: NewThreadChoices = { ...EMPTY, ...kept }
    // The earlier single-agent field becomes Command Code's entry in the per-agent map.
    if (typeof commandCodeModel === 'string' && !choices.agentModels?.['command-code']) {
      choices.agentModels = { ...choices.agentModels, 'command-code': commandCodeModel }
    }
    return { choices, stale: agent !== undefined || commandCodeModel !== undefined }
  } catch {
    return { choices: EMPTY, stale: false }
  }
}

function save(state: NewThreadChoices): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Private mode or a full disk: the pick lasts for this window.
  }
}

function load(): NewThreadChoices {
  let raw: string | null = null
  try {
    raw = localStorage.getItem(STORAGE_KEY)
  } catch {
    // Storage can be unavailable; the choices then start empty.
  }
  const { choices, stale } = readChoices(raw)
  // Once: a remembered agent no longer counts, so it leaves the save.
  if (stale) save(choices)
  return choices
}

const store = createExternalStore<NewThreadChoices>(load(), save)

function picked<T>(pick: Remembered<T> | null, fallback: T): T {
  return pick && pick.over === fallback ? pick.value : fallback
}

/** What a thread started from the "New thread" tab begins with. */
export interface NewThreadStart {
  agent: ChatAgentId
  /** Claude's options; an ACP agent brings its own once its session opens. */
  options: SessionOptions
  /** Remembered draft models per agent (Command Code, Codex, OpenCode); absent follows the Settings/agent default. */
  agentModels: Partial<Record<ChatAgentId, string>>
  /** The model and effort displayed for a draft using project defaults, including an explicit clear. */
  threadOptions?: ThreadModelOptions
  /** Codex's Fast chip; a project-defaults pick (threadOptions) stands over it. */
  codexFast?: boolean
}

function resolve(choices: NewThreadChoices): NewThreadStart {
  return {
    agent: defaultChatAgent(),
    options: {
      permissionMode: picked(choices.permissionMode, getSetting('defaultPermissionMode')),
      model: choices.model,
      effort: choices.effort
    },
    agentModels: choices.agentModels ?? {},
    codexFast: choices.codexFastMode ?? false
  }
}

export function newThreadStart(): NewThreadStart {
  return resolve(store.get())
}

export function useNewThreadStart(): NewThreadStart {
  // The defaults are part of the answer: a change in Settings shows here at once.
  useSetting('defaultChatAgent')
  useSetting('defaultPermissionMode')
  return resolve(store.use((s) => s))
}

/** The New thread tab's Codex Fast chip (docs/specs/codex-fast-mode.md). */
export function setNewThreadCodexFast(on: boolean): void {
  store.update((s) => ({ ...s, codexFastMode: on }))
}

/**
 * The agent a thread from a New thread tab starts with, from the one it should (`wanted`): an agent the
 * host cannot run gives way to the Settings default, and that to Claude, which runs everywhere.
 */
export function startingAgent(wanted: ChatAgentId, runs: (agent: ChatAgentId) => boolean): ChatAgentId {
  if (wanted === 'claude' || runs(wanted)) return wanted
  const fallback = defaultChatAgent()
  return fallback !== 'claude' && runs(fallback) ? fallback : 'claude'
}

/** The New thread tab's model pick for an agent with a draft model list, kept apart from Claude's. */
export function setNewThreadAgentModel(agent: ChatAgentId, model: string | null): void {
  store.update((s) => {
    const agentModels = { ...s.agentModels }
    if (model) agentModels[agent] = model
    else delete agentModels[agent]
    return { ...s, agentModels }
  })
}

export function setNewThreadOptions(patch: Partial<SessionOptions>): void {
  store.update((s) => ({
    ...s,
    ...('model' in patch ? { model: patch.model ?? null } : {}),
    ...('effort' in patch ? { effort: patch.effort ?? null } : {}),
    ...(patch.permissionMode ? { permissionMode: { value: patch.permissionMode, over: getSetting('defaultPermissionMode') } } : {})
  }))
}
