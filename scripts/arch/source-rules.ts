// Architecture rules about identifiers and syntax, which dependency-cruiser's module graph cannot see.
// Each rule parses the source with the TypeScript compiler (syntax only, no type checking) and reports
// violation keys; scripts/arch/rules.ts compares them with the baseline. See docs/refactor/rules.md.

import ts from 'typescript'
import { dirname, posix } from 'node:path'

export type Severity = 'warn' | 'error'

export interface SourceFile {
  /** Repo-relative path with forward slashes. */
  path: string
  text: string
  ast: ts.SourceFile
}

export interface SourceRule {
  name: string
  severity: Severity
  /** What to do instead, and the decision it comes from; printed with every violation. */
  comment: string
  applies: (path: string) => boolean
  /** Violation keys for one file: the path, or "path: detail" when a file can hold several. */
  check: (file: SourceFile) => string[]
}

const DESIGN = 'See docs/refactor/to-be/design.md section 6 and docs/decisions/refactor-enforcement.md.'
const TIGHTENING = 'See docs/decisions/refactor-rule-tightening.md.'
const DESKTOP = 'apps/desktop/src/'

/** The same store definition as .dependency-cruiser.cjs (without the extension). */
const STORE = /^apps\/desktop\/src\/(session-store|stores\/(?!external-store$)[^/]+-store|features\/[^/]+\/model\/[^/]+-store)$/
/** Names a selector module may import from a store: readers only. */
const READER = /^(get|use|subscribe|select|is|has|find|all|when)([A-Z].*)?$|^(getState|useStore|subscribeStore|whenState)$/

export function parse(path: string, text: string): SourceFile {
  const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  return { path, text, ast: ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind) }
}

/** The repo path (no extension) an import specifier points at, for the desktop's `@/` alias and relative paths. */
export function resolveSpecifier(from: string, specifier: string): string | null {
  let target: string
  if (specifier.startsWith('@/')) target = DESKTOP + specifier.slice(2)
  else if (specifier.startsWith('.')) target = posix.join(dirname(from).replace(/\\/g, '/'), specifier)
  else return null
  return target.replace(/\.(tsx?|jsx?|mjs|cjs)$/, '')
}

function importsOf(file: SourceFile): ts.ImportDeclaration[] {
  return file.ast.statements.filter(ts.isImportDeclaration)
}

function specifierText(node: ts.ImportDeclaration | ts.ExportDeclaration): string | null {
  return node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) ? node.moduleSpecifier.text : null
}

function walk(node: ts.Node, visit: (node: ts.Node) => void): void {
  visit(node)
  node.forEachChild((child) => walk(child, visit))
}

const isDaemonConnection = (from: string, specifier: string) =>
  resolveSpecifier(from, specifier) === `${DESKTOP}daemon-connection`

export const SOURCE_RULES: SourceRule[] = [
  {
    name: 'R6-harnessRequest-only-in-feature-api',
    severity: 'warn',
    comment:
      "R6: only a feature's api/ module (apps/desktop/src/features/*/api/) imports harnessRequest. From a " +
      "component, store or lib, call a typed function in the feature's api/ instead; add one there if it " +
      'is missing. A wrapper, alias, namespace import or re-export of harnessRequest counts too. ' + DESIGN,
    applies: (path) =>
      path.startsWith(DESKTOP) && !/^apps\/desktop\/src\/(features\/[^/]+\/api\/|daemon\/|daemon-connection\.ts$)/.test(path),
    check: (file) => {
      for (const node of file.ast.statements) {
        if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue
        const specifier = specifierText(node)
        if (!specifier || !isDaemonConnection(file.path, specifier)) continue
        if (ts.isExportDeclaration(node)) {
          // `export * from` or `export { harnessRequest } from` the daemon connection.
          const names = node.exportClause && ts.isNamedExports(node.exportClause) ? node.exportClause.elements : null
          if (!names || names.some((e) => (e.propertyName ?? e.name).text === 'harnessRequest')) return [file.path]
          continue
        }
        const bindings = node.importClause?.namedBindings
        if (!bindings) continue
        if (ts.isNamespaceImport(bindings)) return [file.path]
        if (bindings.elements.some((e) => (e.propertyName ?? e.name).text === 'harnessRequest')) return [file.path]
      }
      return []
    },
  },
  {
    name: 'R7-no-export-star-in-index',
    severity: 'warn',
    comment:
      "R7: an index.ts under features/, contexts/ or shared/ names what it exports; no `export *` (it hides " +
      'what the module offers and lets internals leak through the public API). List the exports one by one. ' +
      TIGHTENING,
    applies: (path) => /\/(features|contexts|shared)\/(.+\/)?index\.tsx?$/.test(path),
    check: (file) =>
      file.ast.statements
        .filter((n): n is ts.ExportDeclaration => ts.isExportDeclaration(n))
        .filter((n) => !n.exportClause || ts.isNamespaceExport(n.exportClause))
        .map((n) => `${file.path}: export * from ${specifierText(n) ?? '?'}`),
  },
  {
    name: 'R8-selectors-read-only',
    severity: 'warn',
    comment:
      'R8: a selector module (features/*/model/selectors.ts) only reads stores: import get*/use*/subscribe*/' +
      'select*/is*/has* functions or types from a store, never a writer, a namespace or a default export. A ' +
      'write to another store is a reaction for an app/ coordinator or the event bus. ' + TIGHTENING,
    applies: (path) => /^apps\/desktop\/src\/features\/[^/]+\/model\/selectors\.tsx?$/.test(path),
    check: (file) => {
      const out: string[] = []
      for (const node of importsOf(file)) {
        const specifier = specifierText(node)
        const target = specifier ? resolveSpecifier(file.path, specifier) : null
        if (!target || !STORE.test(target) || node.importClause?.isTypeOnly) continue
        const clause = node.importClause
        if (clause?.name) out.push(`${file.path}: default import of ${specifier}`)
        const bindings = clause?.namedBindings
        if (bindings && ts.isNamespaceImport(bindings)) out.push(`${file.path}: namespace import of ${specifier}`)
        if (bindings && ts.isNamedImports(bindings)) {
          for (const e of bindings.elements) {
            const name = (e.propertyName ?? e.name).text
            if (!e.isTypeOnly && !READER.test(name)) out.push(`${file.path}: ${name} from ${specifier}`)
          }
        }
      }
      return out
    },
  },
  {
    name: 'R9-localStorage-only-in-persistence',
    severity: 'warn',
    comment:
      'R9: localStorage is touched only in apps/desktop/src/shared/persistence/. Read and write persisted ' +
      'values through that module (one key list, one migration path) instead of calling localStorage; a ' +
      'wrapper elsewhere counts too. ' + DESIGN,
    applies: (path) => path.startsWith(DESKTOP) && !path.startsWith(`${DESKTOP}shared/persistence/`),
    check: (file) => {
      let found = false
      walk(file.ast, (node) => {
        if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && node.text === 'localStorage') found = true
      })
      return found ? [file.path] : []
    },
  },
]
