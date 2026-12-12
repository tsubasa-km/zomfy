import { resolve } from 'node:path'
import {
  chatAgentLabel,
  type ChatAgentSessionState,
  type Project,
  type ProjectThreadAgent,
  type ProjectThreadCatalog
} from '@zomfy/protocol'
import { AcpAgentSession, emptyAgentState } from './acp-agent-session.ts'
import { agentEffortOption, agentFastModeOption, agentModelOption } from './agent-session-model-options.ts'
import { chatAgentLaunch } from './chat-agent-launch-settings.ts'
import { claudeProjectModels } from './claude-catalog.ts'
import { hostingAccounts } from './hosting-account-service.ts'
import { secrets } from './secret-service.ts'
import { spawnEnvironment } from './user-environment.ts'

export async function projectThreadCatalog(
  project: Project | null,
  agent: ProjectThreadAgent,
  model: string | null,
  cwd = project ? resolve(project.path, project.startRepo ?? '.') : ''
): Promise<ProjectThreadCatalog> {
  const env = {
    ...(await hostingAccounts().projectEnv(project)),
    ...(await secrets().envFor(agent, project?.id ?? null))
  }
  if (agent === 'codex') return codexCatalog(cwd, model, env)
  const launch = await chatAgentLaunch('claude')
  const models = await claudeProjectModels(cwd, { ...(await spawnEnvironment()), ...launch.env, ...env })
  const selected = models.find((entry) => entry.value === (model ?? 'default'))
  return {
    models: models.filter((entry) => entry.value !== 'default').map((entry) => ({ value: entry.value, name: entry.displayName })),
    model: selected ? { value: selected.value, name: selected.displayName } : null,
    efforts: selected?.efforts.map((level) => ({ value: level, name: level })) ?? [],
    defaultEffort: null,
    ...(selected ? { supportsAutoMode: selected.supportsAutoMode === true } : {})
  }
}

/** Ask the same adapter the chat will use. The probe has no Zomfy record and sends no prompt. */
async function codexCatalog(cwd: string, model: string | null, env: Record<string, string>): Promise<ProjectThreadCatalog> {
  let state: ChatAgentSessionState = emptyAgentState()
  const probe = new AcpAgentSession('codex', cwd, null, state, {
    emit: async () => {},
    onState: (value) => { state = value },
    onAgentSessionId: () => {},
    env: async () => env,
    catalogProbe: AbortSignal.timeout(20_000)
  })
  try {
    await probe.ensureStarted()
    const models = agentModelOption(state.options)
    if (!models) throw new Error(`${chatAgentLabel('codex')} did not report any model choices.`)
    const selected = models.choices.find((entry) => entry.value === (model ?? models.currentValue)) ?? null
    if (selected && model !== null) await probe.useModel(model)
    const effort = selected ? agentEffortOption(state.options) : undefined
    const fastMode = selected ? agentFastModeOption(state.options) : undefined
    return {
      models: models.choices.map(({ value, name }) => ({ value, name })),
      model: selected && { value: selected.value, name: selected.name },
      efforts: effort?.choices.map(({ value, name }) => ({ value, name })) ?? [],
      defaultEffort: effort?.currentValue ?? null,
      fastModes: fastMode?.choices.map(({ value, name }) => ({ value, name })) ?? [],
      defaultFastMode: fastMode?.currentValue ?? null
    }
  } finally {
    probe.dispose()
  }
}
