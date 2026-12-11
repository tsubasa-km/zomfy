import type { Project, ProjectPatch } from '@zomfy/protocol'
import { patchProjectAgentSettings } from './project-agent-settings.ts'
import { iconChoice } from './project-icons.ts'

/** The settings a patch changes beside the project's folders and scripts: its agents' and its icon. */
export function patchProjectSettings(project: Project, patch: ProjectPatch): void {
  patchProjectAgentSettings(project, patch)
  if (!('icon' in patch)) return
  const icon = iconChoice(patch.icon)
  if (icon) project.icon = icon
  else delete project.icon
}
