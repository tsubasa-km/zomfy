import type { ProjectThreadAgent, ProjectThreadCatalog, ProjectThreadDefaults, ThreadModelOptions } from '@zomfy/protocol'

export const AGENT_DEFAULTS: ThreadModelOptions = { model: null, effort: null, fastMode: null }

export function saveAgentDefaults(defaults: ProjectThreadDefaults, agent: ProjectThreadAgent, options: ThreadModelOptions): ProjectThreadDefaults {
  const next = { ...defaults }
  if (options.model === null && options.effort === null && !options.fastMode) delete next[agent]
  else next[agent] = options
  return next
}

export function unavailableThreadOptions(options: ThreadModelOptions, catalog: ProjectThreadCatalog) {
  return {
    model: options.model !== null && !catalog.models.some(({ value }) => value === options.model),
    effort: options.effort !== null && !catalog.efforts.some(({ value }) => value === options.effort),
    fastMode: !!options.fastMode && !(catalog.fastModes ?? []).some(({ value }) => value === options.fastMode)
  }
}
