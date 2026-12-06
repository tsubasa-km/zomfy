import type { Folder } from '@zomfy/protocol'
import type { HostedProject } from '@/session-store'

/** Dialogs and flows the sidebar root owns; sections only ask for them. */
export interface SidebarActions {
  newFolder: (project: HostedProject, parent?: Folder) => void
  update: (folder: Folder) => void
  remove: (folder: Folder) => void
  projectSettings: (project: HostedProject) => void
  cleanUp: (project: HostedProject) => void
  removeProject: (project: HostedProject) => void
}
