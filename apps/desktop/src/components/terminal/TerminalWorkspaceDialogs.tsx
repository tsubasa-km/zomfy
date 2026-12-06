import { memo } from 'react'
import { AgentLaunchDialog } from '@/components/terminal/AgentLaunchDialog'
import { QuickCommandDialog } from '@/components/terminal/QuickCommandDialog'
import { NewTabDialogs } from '@/components/tab-layout/NewTabDialogs'

/** Dialogs the terminal menus open; mounted once per workspace, since every split group has menus. */
export const TerminalFolderDialogs = memo(function TerminalWorkspaceDialogs({ folderId: folderId }: { folderId: string }) {
  return (
    <>
      <AgentLaunchDialog folderId={folderId} />
      <QuickCommandDialog folderId={folderId} />
      <NewTabDialogs folderId={folderId} />
    </>
  )
})
