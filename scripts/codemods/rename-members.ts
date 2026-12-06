#!/usr/bin/env bun
// Codemod for the rename steps after R1b (docs/refactor/plan/thread-place.md, "Codemod and order"):
// renames members of the interfaces declared in one file, with every user of them in one step.
//
//   bun scripts/codemods/rename-members.ts <file> <Owner.member=newName>...
//   e.g. bun scripts/codemods/rename-members.ts packages/protocol/src/workflows.ts WorkflowRun.workspaceId=folderId
//
// The owner `*` names every property signature and parameter of that name in the file, in interfaces,
// type aliases and request type literals alike (R1d: `*.workspaceId=folderId`).
//
// As rename-folder-record.ts (R1a): each package is loaded as its own TypeScript project (the desktop's
// tests added), each named property declaration is renamed through the language service (a shorthand
// `{ workspaceId }` becomes `{ folderId: workspaceId }`), and only that package's files are saved, the
// file's own package last. String keys the language service does not follow (`Pick<T, 'workspaceId'>`,
// untyped objects) are left for the step to fix by hand.

import { Node, Project, type PropertySignature, type SourceFile } from 'ts-morph'
import { join, relative } from 'node:path'

const ROOT = join(import.meta.dir, '..', '..')
const [file, ...specs] = process.argv.slice(2)
if (!file || specs.length === 0) throw new Error('usage: rename-members.ts <file> <Owner.member=newName>...')
const renames = specs.map((spec) => {
  const match = /^(\w+|\*)\.(\w+)=(\w+)$/.exec(spec)
  if (!match) throw new Error(`not Owner.member=newName: ${spec}`)
  return { owner: match[1]!, from: match[2]!, to: match[3]! }
})

const PACKAGES: { dir: string; tsconfig: string; extra?: string[] }[] = [
  { dir: 'packages/daemon', tsconfig: 'packages/daemon/tsconfig.json' },
  { dir: 'apps/desktop', tsconfig: 'apps/desktop/tsconfig.json', extra: ['apps/desktop/tests/**/*.ts'] },
  { dir: 'apps/mobile', tsconfig: 'apps/mobile/tsconfig.json' },
  { dir: 'packages/relay-contract', tsconfig: 'packages/relay-contract/tsconfig.json' },
  { dir: 'packages/protocol', tsconfig: 'packages/protocol/tsconfig.json' }
]
type Renamable = Node & { rename(name: string, options?: object): unknown }

/** The next property signature or parameter in `source` still named `from`; null when none is left. */
function nextNamed(source: SourceFile, from: string): Renamable | null {
  for (const node of source.getDescendants()) {
    if ((Node.isPropertySignature(node) || Node.isParameterDeclaration(node)) && node.getName() === from) return node
  }
  return null
}

const home = PACKAGES.find((p) => file.startsWith(`${p.dir}/`))
const order = [...PACKAGES.filter((p) => p !== home), ...(home ? [home] : [])]

for (const pkg of order) {
  const project = new Project({ tsConfigFilePath: join(ROOT, pkg.tsconfig) })
  for (const glob of pkg.extra ?? []) project.addSourceFilesAtPaths(join(ROOT, glob))
  const source = project.getSourceFile(join(ROOT, file))
  if (!source) continue
  let renamed = 0
  for (const { owner, from, to } of renames) {
    if (owner === '*') {
      for (let node = nextNamed(source, from); node; node = nextNamed(source, from)) {
        node.rename(to, { usePrefixAndSuffixText: true })
        renamed++
      }
      continue
    }
    const iface = source.getInterface(owner)
    if (!iface) throw new Error(`${file}: no interface ${owner}`)
    const member = iface.getMembers().find((m): m is PropertySignature => Node.isPropertySignature(m) && m.getName() === from)
    if (!member) continue
    member.rename(to, { usePrefixAndSuffixText: true })
    renamed++
  }
  const changed = project.getSourceFiles().filter((sf) => {
    const path = relative(ROOT, sf.getFilePath()).replace(/\\/g, '/')
    return path.startsWith(`${pkg.dir}/`) && !sf.isSaved()
  })
  for (const sf of changed) sf.saveSync()
  console.log(`${pkg.dir}: ${renamed} members renamed, ${changed.length} files changed`)
}
