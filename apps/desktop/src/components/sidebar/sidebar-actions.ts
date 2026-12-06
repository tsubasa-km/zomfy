import type { Folder } from '@zomfy/protocol'
import type { HostedProject } from '@/session-store'

/** Dialogs and flows the sidebar root owns; sections only ask for them. */
export interface SidebarActions {
  newWorkspace: (project: HostedProject, parent?: Folder) => void
  update: (workspace: Folder) => void
  remove: (workspace: Folder) => void
  projectSettings: (project: HostedProject) => void
  cleanUp: (project: HostedProject) => void
  removeProject: (project: HostedProject) => void
}
