import {
  branchMentionText,
  fileMentionText,
  mcpMentionText,
  projectMentionText,
  runMentionText,
  skillMentionText,
  threadMentionText,
  workflowMentionText,
  worktreeMentionText
} from '@/lib/chat-mentions'
import { toChatFolder } from '@/lib/link-targets'
import type { MentionOption } from './composer-menu-items'

/** The canonical text a picked row is written as, with a space after it (docs/specs/mention-sigils.md). */
export function mentionTextOf(item: MentionOption, filesFolder: string | null): string {
  switch (item.kind) {
    case 'file':
      return fileMentionText(toChatFolder(item.path, filesFolder))
    case 'folder':
      return fileMentionText(toChatFolder(item.path, filesFolder), true)
    case 'skill':
      return skillMentionText(item.skill.name)
    case 'mcp':
      return mcpMentionText(item.server.name)
    case 'thread':
      return threadMentionText(item.thread.title, item.thread.id)
    case 'project':
      return projectMentionText(item.project.name)
    case 'workflow':
      return workflowMentionText(item.workflow.name, item.workflow.id)
    case 'run':
      return runMentionText(item.run.workflowName, item.run.id)
    case 'worktree':
      return worktreeMentionText(item.worktree.name, item.worktree.id)
    case 'branch':
      return branchMentionText(item.branch.name)
  }
}
