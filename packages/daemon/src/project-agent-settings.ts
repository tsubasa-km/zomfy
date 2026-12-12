import type { Project, ProjectPatch, ProjectThreadDefaults, ThreadModelOptions } from '@zomfy/protocol'

export function threadModelOptions(value: ThreadModelOptions | null | undefined): ThreadModelOptions {
  return {
    model: typeof value?.model === 'string' ? value.model.trim() || null : null,
    effort: typeof value?.effort === 'string' ? value.effort.trim() || null : null,
    fastMode: typeof value?.fastMode === 'string' ? value.fastMode.trim() || null : null
  }
}

export function patchProjectAgentSettings(project: Project, patch: ProjectPatch): void {
  if ('claudeChrome' in patch) {
    if (typeof patch.claudeChrome === 'boolean') project.claudeChrome = patch.claudeChrome
    else delete project.claudeChrome
  }
  if ('computerUse' in patch) {
    if (patch.computerUse === 'ask' || patch.computerUse === 'on') project.computerUse = patch.computerUse
    else delete project.computerUse
  }
  if ('computerUseAgentPick' in patch) {
    if (patch.computerUseAgentPick === true) project.computerUseAgentPick = true
    else delete project.computerUseAgentPick
  }
  if ('threadDefaults' in patch) {
    const defaults: ProjectThreadDefaults = {}
    for (const agent of ['claude', 'codex'] as const) {
      const options = threadModelOptions(patch.threadDefaults?.[agent])
      if (options.model !== null || options.effort !== null || options.fastMode !== null) defaults[agent] = options
    }
    if (defaults.claude || defaults.codex) project.threadDefaults = defaults
    else delete project.threadDefaults
  }
}
