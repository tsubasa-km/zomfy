import { suggestFolderNameAmong } from '@zomfy/protocol'
import { allFolders } from '@/session-store'

// A new worktree's name when none is given: the shared rule (packages/protocol folder-names.ts) over
// every host's workspaces, so sidebar names stay distinct.

export function suggestFolderName(random: () => number = Math.random): string {
  return suggestFolderNameAmong(allFolders(), random)
}
