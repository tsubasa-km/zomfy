import { NewProjectDialog } from '@/components/sidebar/NewProjectDialog'
import { NonGitFolderDialog } from '@/components/sidebar/NonGitFolderDialog'
import { RequestedPublishDialog } from '@/components/sidebar/PublishDialog'
import { SetUpProjectDialog } from '@/components/sidebar/SetUpProjectDialog'
import { SshConnectionsDialog } from '@/components/ssh/SshConnectionsDialog'

/** The dialogs lib/project-dialogs opens from anywhere, mounted once (by the sidebar). */
export function ProjectDialogs() {
  return (
    <>
      <NewProjectDialog />
      <SetUpProjectDialog />
      <NonGitFolderDialog />
      <RequestedPublishDialog />
      <SshConnectionsDialog />
    </>
  )
}
