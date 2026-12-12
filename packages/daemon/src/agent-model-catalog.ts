import { homedir } from 'node:os'
import type { ChatAgentInfo, ChatAgentModelChoice } from '@zomfy/protocol'
import { AcpAgentSession, emptyAgentState } from './acp-agent-session.ts'
import { agentModelOption } from './agent-session-model-options.ts'
import { chatAgentLaunch, type ChatAgentLaunch } from './chat-agent-launch-settings.ts'
import { hostingAccounts } from './hosting-account-service.ts'
import { log } from './log.ts'
import { secrets } from './secret-service.ts'

// Codex, OpenCode and Antigravity model lists for Settings and the New thread tab, probed the way a chat
// session reports them (project-thread-catalog.ts does the same for project defaults): a
// throwaway session that sends no prompt, cached until the agents list reloads. Command Code
// lists its models from `--list-models` instead (chat-agent-launch-specs.ts).
// docs/specs/agent-default-models.md.

export interface AgentModelList {
  models: ChatAgentModelChoice[]
  /** The agent's effective default model on this host (its configured or remembered model). */
  effectiveDefaultModel: string | null
}

const EMPTY: AgentModelList = { models: [], effectiveDefaultModel: null }
const cache = new Map<string, Promise<AgentModelList>>()

type CatalogAgent = 'codex' | 'opencode' | 'antigravity'

/**
 * The models this host's agent offers and its effective default, from a probe session. OpenCode
 * builds its list from its configured providers, so a narrowed OpenCode config shows a narrowed
 * list here too. Never throws: a failed probe lists nothing (and is not cached).
 */
export async function agentModelCatalog(
  agent: CatalogAgent,
  launch: ChatAgentLaunch,
  refresh = false
): Promise<AgentModelList> {
  const key = JSON.stringify([agent, launch.command ?? null, launch.env, launch.codexConnection ?? null, launch.appServerCommand ?? null])
  if (refresh) cache.delete(key)
  let pending = cache.get(key)
  if (!pending) {
    pending = probe(agent).catch((error: unknown) => {
      cache.delete(key)
      log(`model catalog probe for ${agent} failed: ${String(error)}`)
      return EMPTY
    })
    cache.set(key, pending)
  }
  return pending
}

async function probe(agent: CatalogAgent): Promise<AgentModelList> {
  const env = {
    ...(await hostingAccounts().projectEnv(null)),
    ...(await secrets().envFor(agent, null))
  }
  let state = emptyAgentState()
  const session = new AcpAgentSession(agent, homedir(), null, state, {
    emit: async () => {},
    onState: (value) => {
      state = value
    },
    onAgentSessionId: () => {},
    env: async () => env,
    // OpenCode's and Antigravity's first server start can take far longer than Codex's; the
    // probe is cached after.
    catalogProbe: AbortSignal.timeout(agent === 'codex' ? 20_000 : 90_000)
  })
  try {
    await session.ensureStarted()
    const option = agentModelOption(state.options)
    if (!option) return EMPTY
    return {
      models: option.choices.map((choice) => ({ id: choice.value, name: choice.name, description: choice.description })),
      effectiveDefaultModel: option.currentValue ?? null
    }
  } finally {
    session.dispose()
  }
}

/** Fills the default-model fields of Codex/OpenCode/Antigravity infos from their probed catalogs. */
export async function withAgentModelCatalogs(infos: ChatAgentInfo[], refresh: boolean): Promise<ChatAgentInfo[]> {
  return Promise.all(
    infos.map(async (info) => {
      if (info.id !== 'codex' && info.id !== 'opencode' && info.id !== 'antigravity') return info
      const launch = await chatAgentLaunch(info.id as CatalogAgent)
      const catalog = info.status === 'ready' ? await agentModelCatalog(info.id as CatalogAgent, launch, refresh) : EMPTY
      return {
        ...info,
        defaultModel: launch.defaultModel ?? null,
        models: catalog.models,
        catalogDefaultModel: catalog.effectiveDefaultModel
      }
    })
  )
}
