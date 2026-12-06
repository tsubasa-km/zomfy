#!/usr/bin/env bun
// Codemod for rename step R1b (docs/refactor/plan/thread-place.md, "Codemod and order"): a thread's
// folder, `workspaceId` in the protocol's sessions context (packages/protocol/src/sessions.ts) and in
// the window's ThreadRecord, becomes `folderId`, with every user of it in one step.
//
//   bun scripts/codemods/rename-thread-folder.ts
//
// As rename-folder-record.ts (R1a): each package is loaded as its own project, the declarations are
// renamed through the language service (a shorthand `{ workspaceId }` becomes
// `{ folderId: workspaceId }`; locals are renamed by later steps), and only that package's files are
// saved. String keys the language service does not follow (`Omit<SessionInfo, 'workspaceId'>`) are
// changed after, by hand.

import { Node, Project, type SourceFile } from 'ts-morph'
import { join, relative } from 'node:path'

const ROOT = join(import.meta.dir, '..', '..')

/** The files whose `workspaceId` property declarations are a thread's folder. */
const FILES = ['packages/protocol/src/sessions.ts', 'apps/desktop/src/features/threads/model/types.ts']
const FROM = 'workspaceId'
const TO = 'folderId'

const PACKAGES: { dir: string; tsconfig: string; extra?: string[] }[] = [
  { dir: 'packages/daemon', tsconfig: 'packages/daemon/tsconfig.json' },
  { dir: 'apps/desktop', tsconfig: 'apps/desktop/tsconfig.json', extra: ['apps/desktop/tests/**/*.ts'] },
  { dir: 'apps/mobile', tsconfig: 'apps/mobile/tsconfig.json' },
  { dir: 'packages/protocol', tsconfig: 'packages/protocol/tsconfig.json' }
]

function next(files: SourceFile[]): (Node & { rename(name: string, options?: object): unknown }) | null {
  for (const file of files) {
    for (const node of file.getDescendants()) {
      if (Node.isPropertySignature(node) && node.getName() === FROM) return node
    }
  }
  return null
}

for (const pkg of PACKAGES) {
  const project = new Project({ tsConfigFilePath: join(ROOT, pkg.tsconfig) })
  for (const glob of pkg.extra ?? []) project.addSourceFilesAtPaths(join(ROOT, glob))
  const files = FILES.map((f) => project.getSourceFile(join(ROOT, f))).filter((f): f is SourceFile => f !== undefined)
  let renamed = 0
  for (let node = next(files); node; node = next(files)) {
    node.rename(TO, { usePrefixAndSuffixText: true })
    renamed++
  }
  const changed = project.getSourceFiles().filter((sf) => {
    const path = relative(ROOT, sf.getFilePath()).replace(/\\/g, '/')
    return path.startsWith(`${pkg.dir}/`) && !sf.isSaved()
  })
  for (const sf of changed) sf.saveSync()
  console.log(`${pkg.dir}: ${renamed} declarations renamed, ${changed.length} files changed`)
}
