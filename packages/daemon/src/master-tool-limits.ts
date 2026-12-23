// What a Master chat may not do with the harness tools (docs/specs/master/overview.md): the Master
// never creates or moves projects, so the tools that add a project, point one elsewhere or move a chat
// into a new folder are not offered to it, and a call from an older tool list hears why.

import type { ManagerToolName } from '@zomfy/protocol'

/** Tools that create or move a project: `add_project`, `create_project`, `relocate_project`, and `move_chat`, which adds a folder that is no project yet as one. */
const PROJECT_TOOLS: readonly ManagerToolName[] = ['add_project', 'create_project', 'relocate_project', 'move_chat']

/** Why a chat may not use a tool because it is a Master chat; null when it may, or is no Master chat. */
export function masterToolRefusal(session: { origin?: string } | undefined, tool: ManagerToolName): string | null {
  if (session?.origin !== 'master' || !PROJECT_TOOLS.includes(tool)) return null
  return 'The Master does not create or move projects. Start work only in projects that already exist (list_projects); when the work needs a new one, ask the person to add it in Zomfy.'
}
