import type { ProjectRef } from '@/features/projects'

// Types of the layout feature's model (docs/refactor/plan/project-panes.md).

/** What a project remembers of its last pane (docs/specs/project-panes.md, "A project remembers its tabs"). */
export interface RememberedTabs {
  /** The project, or null for No project. */
  project: ProjectRef | null
  tabOrder: string[]
  activeTabId: string | null
}
