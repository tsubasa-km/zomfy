#!/usr/bin/env bun
// Codemod for rename step R1a (docs/refactor/plan/thread-place.md, "Codemod and order"; the table in
// docs/refactor/plan/workspace-rename.md): the protocol's folder record, declared in
// packages/protocol/src/workspaces.ts, is renamed Folder, with every user of it in one step.
//
//   bun scripts/codemods/rename-folder-record.ts
//
// Each package is loaded as its own TypeScript project (its tsconfig; the desktop's tests added), the
// protocol's declarations below are renamed through the language service, so every reference in that
// project follows (a shorthand `{ workspaceId }` becomes `{ folderId: workspaceId }`; the locals are
// renamed by later steps), and only that package's files are saved. The protocol itself is saved from
// its own project. The `_harness/workspaces/` method strings and the file's name are changed after.

import { Node, Project, type SourceFile } from 'ts-morph'
import { join, relative } from 'node:path'

const ROOT = join(import.meta.dir, '..', '..')
const FILE = 'packages/protocol/src/workspaces.ts'

/** Top-level declarations of the file: old name -> new name. */
const DECLARATIONS: Record<string, string> = {
  WorkspaceRepoMode: 'FolderRepoMode',
  WorkspaceRepo: 'FolderRepo',
  WorkspaceLayout: 'FolderLayout',
  Workspace: 'Folder',
  WORKSPACE_STATUSES: 'FOLDER_STATUSES',
  WorkspaceStatusId: 'FolderStatusId',
  WorkspacePatch: 'FolderPatch',
  CreateWorkspaceParams: 'CreateFolderParams',
  CreateWorkspaceResult: 'CreateFolderResult',
  RemoveWorkspaceParams: 'RemoveFolderParams',
  WorkspaceSummary: 'FolderSummary',
  WorkspaceSize: 'FolderSize',
  WorkspaceInspection: 'FolderChanges',
  WORKSPACE_METHODS: 'FOLDER_METHODS',
  WorkspaceRequests: 'FolderRequests'
}

/** Members, by the declaration they sit in (the first one up with a name): owner -> old -> new. */
const MEMBERS: Record<string, Record<string, string>> = {
  Workspace: { parentWorkspaceId: 'parentFolderId' },
  HarnessState: { workspaces: 'folders', floatingWorkspaceId: 'floatingFolderId' },
  CreateWorkspaceParams: { parentWorkspaceId: 'parentFolderId' },
  RemoveWorkspaceParams: { workspaceId: 'folderId' },
  WorkspaceSummary: { workspaceId: 'folderId' },
  WorkspaceSize: { workspaceId: 'folderId' },
  CleanupCandidate: { workspaceId: 'folderId' },
  WorkspaceRequests: { workspaceId: 'folderId', workspaceIds: 'folderIds' },
  WORKSPACE_METHODS: {
    workspaceCreate: 'folderCreate',
    workspaceRemove: 'folderRemove',
    workspaceUpdate: 'folderUpdate',
    workspacesReorder: 'foldersReorder',
    workspaceSummaries: 'folderSummaries',
    workspaceInspect: 'folderInspect',
    workspaceCreateScratch: 'folderCreateScratch',
    workspaceSizes: 'folderSizes',
    workspaceFreeSpace: 'folderFreeSpace'
  }
}

const PACKAGES: { dir: string; tsconfig: string; extra?: string[] }[] = [
  { dir: 'packages/daemon', tsconfig: 'packages/daemon/tsconfig.json' },
  { dir: 'apps/desktop', tsconfig: 'apps/desktop/tsconfig.json', extra: ['apps/desktop/tests/**/*.ts'] },
  { dir: 'apps/mobile', tsconfig: 'apps/mobile/tsconfig.json' },
  { dir: 'packages/protocol', tsconfig: 'packages/protocol/tsconfig.json' }
]

type Named = Node & { getName(): string; rename(name: string, options?: object): unknown }

/** The old name of the declaration `node` sits in (its interface, type or variable), renamed or not. */
const OLD_NAME = Object.fromEntries(Object.entries(DECLARATIONS).map(([from, to]) => [to, from]))
function ownerName(node: Node): string | undefined {
  const owner = node.getFirstAncestor((a) => Node.isInterfaceDeclaration(a) || Node.isTypeAliasDeclaration(a) || Node.isVariableDeclaration(a))
  const name = owner ? (owner as Named).getName() : undefined
  return name ? (OLD_NAME[name] ?? name) : undefined
}

/** The next declaration still carrying an old name, with its new one; null when none is left. */
function nextRename(file: SourceFile): { node: Named; to: string } | null {
  for (const node of file.getDescendants()) {
    if (Node.isInterfaceDeclaration(node) || Node.isTypeAliasDeclaration(node) || Node.isVariableDeclaration(node)) {
      const to = DECLARATIONS[node.getName()]
      if (to) return { node: node as Named, to }
    }
    if (Node.isPropertySignature(node) || Node.isPropertyAssignment(node)) {
      const nameNode = node.getNameNode()
      if (!Node.isIdentifier(nameNode)) continue
      const owner = ownerName(node)
      const to = owner ? MEMBERS[owner]?.[nameNode.getText()] : undefined
      if (to) return { node: node as Named, to }
    }
  }
  return null
}

for (const pkg of PACKAGES) {
  const project = new Project({ tsConfigFilePath: join(ROOT, pkg.tsconfig) })
  for (const glob of pkg.extra ?? []) project.addSourceFilesAtPaths(join(ROOT, glob))
  const file = project.getSourceFile(join(ROOT, FILE)) ?? project.addSourceFileAtPath(join(ROOT, FILE))
  let renamed = 0
  for (let next = nextRename(file); next; next = nextRename(file)) {
    next.node.rename(next.to, { usePrefixAndSuffixText: true })
    renamed++
  }
  const changed = project.getSourceFiles().filter((sf) => {
    const path = relative(ROOT, sf.getFilePath()).replace(/\\/g, '/')
    return path.startsWith(`${pkg.dir}/`) && !sf.isSaved()
  })
  for (const sf of changed) sf.saveSync()
  console.log(`${pkg.dir}: ${renamed} declarations renamed, ${changed.length} files changed`)
}
