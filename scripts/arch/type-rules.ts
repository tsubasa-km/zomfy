// Architecture rules that need types, which syntax alone cannot tell: which value a property is read
// from. Each rule runs over one TypeScript program (the package's tsconfig) with its type checker and
// reports violation keys; scripts/arch/rules.ts compares them with the baseline. See docs/refactor/rules.md.

import ts from 'typescript'
import { join, relative } from 'node:path'
import type { Severity } from './source-rules.ts'

export interface TypeRule {
  name: string
  severity: Severity
  /** What to do instead, and the decision it comes from; printed with every violation. */
  comment: string
  /** The tsconfig, repo-relative, whose program the rule runs over. */
  tsconfig: string
  applies: (path: string) => boolean
  /** Violation keys for one file: the path, or "path: detail" when a file can hold several. */
  check: (file: ts.SourceFile, checker: ts.TypeChecker, path: string) => string[]
}

const THREAD_PLACE = 'See docs/refactor/plan/thread-place.md and docs/decisions/projects-open-as-panes.md.'
const DESKTOP = 'apps/desktop/src/'

/** The fields that say where a thread is: its host, its folder (and the folder's path), its project. */
const PLACE_FIELDS = new Set(['hostId', 'workspaceId', 'cwd', 'projectId'])
/** The types a thread record has in the window: the window's own, and the wire's. */
const THREAD_TYPES = new Set(['ThreadRecord', 'SessionInfo'])

/**
 * Whether `field` read off a value of `type` is a thread's: the property, on the type or a member of its
 * union, is declared by a thread type (so a Pick of one counts, and so does a type that extends one). A
 * type that merely mentions a thread elsewhere (`{ hostId; sessions: ThreadRecord[] }`) does not.
 */
function isThreadField(type: ts.Type, field: string): boolean {
  const parts = type.isUnion() ? type.types : [type]
  return parts.some((t) =>
    (t.getProperty(field)?.declarations ?? []).some((d) => ts.isInterfaceDeclaration(d.parent) && THREAD_TYPES.has(d.parent.name.text))
  )
}

/** Reads of a thread's place fields: `thread.hostId` and `const { hostId } = thread`. */
function threadPlaceReads(file: ts.SourceFile, checker: ts.TypeChecker): number {
  let reads = 0
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && PLACE_FIELDS.has(node.name.text)) {
      if (isThreadField(checker.getTypeAtLocation(node.expression), node.name.text)) reads++
    } else if (ts.isBindingElement(node) && ts.isObjectBindingPattern(node.parent)) {
      const decl = node.parent.parent
      const name = node.propertyName ?? node.name
      if ((ts.isVariableDeclaration(decl) || ts.isParameter(decl)) && ts.isIdentifier(name) && PLACE_FIELDS.has(name.text)) {
        // The pattern's type: a variable declaration's own type is `any` while it destructures.
        if (isThreadField(checker.getTypeAtLocation(node.parent), name.text)) reads++
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return reads
}

export const TYPE_RULES: TypeRule[] = [
  {
    name: 'TP1-thread-place-only-in-threads',
    severity: 'error',
    comment:
      "TP1: only the threads feature reads a thread's host, folder and project (`hostId`, `workspaceId`, " +
      '`cwd`, `projectId` on a ThreadRecord or SessionInfo). Ask the feature instead: its selectors ' +
      '(`projectOfThread`, the thread\'s folder) or an `api/` function that takes the thread id and finds the ' +
      'host itself. Passing the record through a loosely typed value to hide the read counts too. ' +
      THREAD_PLACE,
    tsconfig: 'apps/desktop/tsconfig.json',
    // `*.typecheck.ts` files are compile-time tests of types (the bus's), not code that reads a thread.
    applies: (path) => path.startsWith(DESKTOP) && !path.startsWith(`${DESKTOP}features/threads/`) && !path.endsWith('.typecheck.ts'),
    check: (file, checker, path) => (threadPlaceReads(file, checker) > 0 ? [path] : []),
  },
]

/** Runs every type rule over its program; `isSource` picks the files that count (tests are left out). */
export function typeRuleKeys(root: string, isSource: (path: string) => boolean): { rule: TypeRule; key: string }[] {
  const out: { rule: TypeRule; key: string }[] = []
  for (const tsconfig of new Set(TYPE_RULES.map((r) => r.tsconfig))) {
    const rules = TYPE_RULES.filter((r) => r.tsconfig === tsconfig)
    const config = ts.getParsedCommandLineOfConfigFile(join(root, tsconfig), {}, {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (d) => {
        throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n'))
      },
    })
    if (!config) throw new Error(`cannot read ${tsconfig}`)
    const program = ts.createProgram({ rootNames: config.fileNames, options: { ...config.options, noEmit: true } })
    const checker = program.getTypeChecker()
    for (const file of program.getSourceFiles()) {
      const path = relative(root, file.fileName).replace(/\\/g, '/')
      if (path.startsWith('..') || path.includes('node_modules/') || !isSource(path)) continue
      for (const rule of rules) if (rule.applies(path)) for (const key of rule.check(file, checker, path)) out.push({ rule, key })
    }
  }
  return out
}
