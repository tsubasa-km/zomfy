import { isChatAgentId, type ChatAgentId, type ChatEffort, type ChatPermissionMode, type SessionOptions, type ThreadModelOptions } from '@zomfy/protocol'
import { defaultChatAgent } from '@/lib/default-chat-agent'
import { getSetting, useSetting } from './settings-store'
import { createExternalStore } from './external-store'

// What the "New thread" tab's composer was last set to: the agent, and for Claude the permission
// mode, model and effort (Command Code's model is remembered apart from Claude's, below). The
// next new thread starts from them. Settings keep the defaults every other way of starting a
// chat uses; a pick here stands until that default is changed there.

/** A New thread tab's draft entry in the chat store (its text and images), beside the sessions' own. */
export const newThreadDraftId = (tabId: string): string => `draft:${tabId}`

/** A pick, and the Settings default it was made over: a different default since then wins. */
interface Remembered<T> {
  value: T
  over: T
}

interface NewThreadChoices {
  agent: Remembered<string> | null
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
const EMPTY: NewThreadChoices = { agent: null, permissionMode: null, model: null, effort: null, agentModels: {}, codexFastMode: false }

function load(): NewThreadChoices {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    if (!saved || typeof saved !== 'object') return EMPTY
    const merged: NewThreadChoices = { ...EMPTY, ...(saved as NewThreadChoices) }
    // The earlier single-agent field becomes Command Code's entry in the per-agent map.
    const legacy = (saved as { commandCodeModel?: unknown }).commandCodeModel
    if (typeof legacy === 'string' && !merged.agentModels?.['command-code']) {
      merged.agentModels = { ...merged.agentModels, 'command-code': legacy }
    }
    return merged
  } catch {
    return EMPTY
  }
}

const store = createExternalStore<NewThreadChoices>(load(), (state) => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Private mode or a full disk: the pick lasts for this window.
  }
})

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
  const agent = picked(choices.agent, defaultChatAgent())
  return {
    agent: isChatAgentId(agent) ? agent : 'claude',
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

export function setNewThreadAgent(agent: ChatAgentId): void {
  store.update((s) => ({ ...s, agent: { value: agent, over: defaultChatAgent() } }))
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
