import type { ChatEffort, ChatPermissionMode, Project, ProjectThreadAgent, SessionOptions, ThreadModelOptions } from '@zomfy/protocol'
import { projectThreadCatalog } from './project-thread-catalog.ts'
import { threadModelOptions } from './project-agent-settings.ts'

export function initialThreadOptions(
  project: Project | null,
  agent: ProjectThreadAgent,
  explicit: ThreadModelOptions | undefined
): ThreadModelOptions | undefined {
  const defaults = project?.threadDefaults?.[agent]
  return explicit !== undefined || defaults ? threadModelOptions(explicit ?? defaults) : undefined
}

export async function claudeStartingOptions(
  cwd: string,
  project: Project | null,
  options: ThreadModelOptions,
  permissionMode: ChatPermissionMode
): Promise<SessionOptions> {
  if (options.model !== null || options.effort !== null) {
    const catalog = await projectThreadCatalog(project, 'claude', options.model, cwd)
    if (options.model !== null && !catalog.models.some(({ value }) => value === options.model)) {
      throw new Error(`Claude does not offer model "${options.model}" here. Pick another model or use Claude's default.`)
    }
    if (options.effort !== null && !catalog.efforts.some(({ value }) => value === options.effort)) {
      throw new Error(`Claude does not offer effort "${options.effort}" for this model. Pick another effort or use Claude's default.`)
    }
    if (permissionMode === 'auto' && catalog.supportsAutoMode === false) {
      throw new Error('This Claude model does not support Auto permissions. Pick another model or permission mode.')
    }
  }
  // The Claude catalog's levels are ChatEffort. Codex values are validated by its adapter.
  return { model: options.model, effort: options.effort as ChatEffort | null, permissionMode }
}
