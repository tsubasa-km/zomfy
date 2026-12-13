// What a host's lists share: which chats a list shows (not archived, not a workflow's step chats, in
// a folder), and the names of projects and folders. The Projects tab's cards are project-cards.ts.

import type { Folder, Project, SessionInfo } from '@zomfy/protocol'

export const visibleChat = (s: SessionInfo): boolean => !s.archived && s.origin !== 'workflow' && s.folderId !== null

export const projectLabel = (p: Project): string => p.displayName || p.name
export const folderLabel = (w: Folder): string => w.displayName || w.branch || w.name
