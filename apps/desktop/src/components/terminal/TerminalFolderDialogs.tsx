import { memo } from 'react'
import { QuickCommandDialog } from '@/components/terminal/QuickCommandDialog'
import { NewTabDialogs } from '@/components/tab-layout/NewTabDialogs'

/** Dialogs the terminal menus open; mounted once per workspace, since every split group has menus. */
export const TerminalFolderDialogs = memo(function TerminalFolderDialogs({ folderId }: { folderId: string }) {
  return (
    <>
      <QuickCommandDialog folderId={folderId} />
      <NewTabDialogs folderId={folderId} />
    </>
  )
})
