// Architecture rules about identifiers and syntax, which dependency-cruiser's module graph cannot see.
// Each rule parses the source with the TypeScript compiler (syntax only, no type checking) and reports
// violation keys; scripts/arch/rules.ts compares them with the baseline. See docs/refactor/rules.md.

import ts from 'typescript'
import { dirname, posix } from 'node:path'
import { decisionProblem, exceptionRefs } from './decisions.ts'
import { isRetiredName, RETIRED_METHOD_PREFIX } from './retired-names.ts'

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
const PANES = 'See docs/decisions/projects-open-as-panes.md and docs/specs/project-panes.md.'

/** R12: the front-tab rule that works out a pane's project and tab set, and its effect-synced copy. */
const FRONT_TAB_CONTEXT = new Set([
  'resolvePaneContext', 'usePaneSet', 'usePaneContext', 'paneTabSet', 'startTabSetOf', 'startTabSet', 'workspaceSet',
  'NO_PROJECT_SET', 'setTabSetResolver', 'usePublishPaneWorkspace', 'useOpenPaneWorkspaces',
])
/**
 * R12's one exception (accepted 2026-12-06, docs/refactor/rules.md): the saved-layout migration reads the
 * old front tab once, in this file only, when it names the accepted decision in an arch-exception comment.
 */
const MIGRATION_FILE = 'apps/desktop/src/features/layout/model/layout-migration.ts'
const PANES_DECISION = 'docs/decisions/projects-open-as-panes.md'
const migrationExempt = (file: SourceFile) =>
  file.path === MIGRATION_FILE && exceptionRefs(file.text).includes(PANES_DECISION) && decisionProblem(PANES_DECISION) === null

/** R12: the window's "current workspace", which a pane's tools must not read. */
const WINDOW_WORKSPACE_READERS = new Set([
  'activeWorkspaceId', 'sidebarWorkspaceId', 'focusedWorkspaceId', 'paneSidebarWorkspaceId', 'focusedPaneSidebarKey',
])
/** R12: where a pane's tools live (today and to-be). */
const PANE_TOOLS = /^apps\/desktop\/src\/(components\/tab-layout|components\/right-sidebar|features\/layout)\//
/** R12: the one module that makes windows (today, and the to-be one). */
const WINDOW_FACTORY = /^apps\/desktop\/src\/(lib\/workspace-window\.ts|features\/layout\/windows(\.ts|\/))/

/** Whether the file has an identifier (a name, a property name or a declaration) from `names`. */
function hasIdentifier(file: SourceFile, names: Set<string>): boolean {
  let found = false
  walk(file.ast, (node) => {
    if (!found && ts.isIdentifier(node) && names.has(node.text)) found = true
  })
  return found
}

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

/** The agents' SDK packages whose types stay inside the adapters (R3). */
const SDK_PACKAGES = ['@anthropic-ai/claude-agent-sdk']
const isSdk = (specifier: string) => SDK_PACKAGES.some((p) => specifier === p || specifier.startsWith(`${p}/`))

/** Adapter files: the to-be adapters/ folder and today's adapter files (the R3 allow-list in .dependency-cruiser.cjs). */
const ADAPTER = /^packages\/daemon\/src\/(adapters\/|claude-[^/]+\.ts$|live-claude-queries\.ts$|codex-app-server[^/]*\.ts$)/

function isExported(node: ts.Node): boolean {
  return ts.canHaveModifiers(node) && (ts.getModifiers(node) ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
}

/** Names a file imports from the agents' SDKs. */
function sdkNames(file: SourceFile): Set<string> {
  const names = new Set<string>()
  for (const node of importsOf(file)) {
    const specifier = specifierText(node)
    if (!specifier || !isSdk(specifier)) continue
    const clause = node.importClause
    if (clause?.name) names.add(clause.name.text)
    const bindings = clause?.namedBindings
    if (bindings && ts.isNamespaceImport(bindings)) names.add(bindings.name.text)
    if (bindings && ts.isNamedImports(bindings)) for (const e of bindings.elements) names.add(e.name.text)
  }
  return names
}

function mentions(node: ts.Node, names: Set<string>): boolean {
  let found = false
  walk(node, (n) => {
    if (ts.isIdentifier(n) && names.has(n.text)) found = true
  })
  return found
}

/** A file is exempt from the hidden-dependency rules when it names at least one decision and all are accepted. */
function exempt(file: SourceFile): boolean {
  const refs = exceptionRefs(file.text)
  return refs.length > 0 && refs.every((ref) => decisionProblem(ref) === null)
}

/**
 * Exported functions that store one of their parameters in a module-level `let`: a callback slot filled
 * at run time. Subscriptions that add to a collection and hand back an unsubscribe are not slots.
 */
function injectedCallbacks(file: SourceFile): string[] {
  const slots = new Set<string>()
  for (const node of file.ast.statements) {
    if (ts.isVariableStatement(node) && (node.declarationList.flags & ts.NodeFlags.Let) !== 0) {
      for (const d of node.declarationList.declarations) if (ts.isIdentifier(d.name)) slots.add(d.name.text)
    }
  }
  if (slots.size === 0) return []
  const aliases = new Map<string, ts.TypeNode>()
  const interfaces = new Map<string, ts.InterfaceDeclaration>()
  for (const node of file.ast.statements) {
    if (ts.isTypeAliasDeclaration(node)) aliases.set(node.name.text, node.type)
    if (ts.isInterfaceDeclaration(node)) interfaces.set(node.name.text, node)
  }
  /** An object type with a method or a function-typed property: a bundle of callbacks. */
  const hasCallbackMembers = (members: ts.NodeArray<ts.TypeElement>, depth: number): boolean =>
    members.some((m) => ts.isMethodSignature(m) || (ts.isPropertySignature(m) && isFunctionType(m.type, depth + 1)))
  /** A function type, a union with one, or a local alias of one. */
  const isFunctionType = (type: ts.TypeNode | undefined, depth = 0): boolean => {
    if (!type || depth > 5) return false
    if (ts.isFunctionTypeNode(type)) return true
    if (ts.isParenthesizedTypeNode(type)) return isFunctionType(type.type, depth + 1)
    if (ts.isUnionTypeNode(type)) return type.types.some((t) => isFunctionType(t, depth + 1))
    if (ts.isTypeLiteralNode(type)) return hasCallbackMembers(type.members, depth)
    if (ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName)) {
      const name = type.typeName.text
      const shape = interfaces.get(name)
      return shape ? hasCallbackMembers(shape.members, depth) : isFunctionType(aliases.get(name), depth + 1)
    }
    return false
  }
  const out: string[] = []
  const inspect = (name: string, fn: ts.SignatureDeclaration & { body?: ts.Node }) => {
    const params = new Set(fn.parameters.flatMap((p) => (ts.isIdentifier(p.name) && isFunctionType(p.type) ? [p.name.text] : [])))
    if (!fn.body || params.size === 0) return
    let stores = false
    walk(fn.body, (n) => {
      if (
        ts.isBinaryExpression(n) &&
        n.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isIdentifier(n.left) &&
        slots.has(n.left.text) &&
        ts.isIdentifier(n.right) &&
        params.has(n.right.text)
      ) {
        stores = true
      }
    })
    if (stores) out.push(name)
  }
  for (const node of file.ast.statements) {
    if (ts.isFunctionDeclaration(node) && isExported(node) && node.name) inspect(node.name.text, node)
    if (ts.isVariableStatement(node) && isExported(node)) {
      for (const d of node.declarationList.declarations) {
        const init = d.initializer
        if (ts.isIdentifier(d.name) && init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) inspect(d.name.text, init)
      }
    }
  }
  return out
}

const isDaemonConnection = (from: string, specifier: string) =>
  resolveSpecifier(from, specifier) === `${DESKTOP}daemon-connection`

const isDaemonEvents = (from: string, specifier: string) => resolveSpecifier(from, specifier) === `${DESKTOP}daemon/events`
/** The daemon layer: to-be apps/desktop/src/daemon/, today also daemon-connection.ts. */
const DAEMON_LAYER = /^apps\/desktop\/src\/(daemon\/|daemon-connection\.ts$)/
/** Event emitter packages, whose listeners are keyed by strings. */
const EMITTER_PACKAGES = new Set(['events', 'node:events', 'mitt', 'eventemitter3', 'nanoevents', 'tiny-emitter'])

/**
 * Whether `id` is a key of an LSP capability object (`LSP_CLIENT_CAPABILITIES = { workspace: { ... } }`):
 * the LSP's own word (the rename table's meaning 3), which stays. Decided by the person 2026-12-06.
 */
function isLspCapabilityKey(id: ts.Identifier): boolean {
  if (!ts.isPropertyAssignment(id.parent) || id.parent.name !== id) return false
  let node: ts.Node = id.parent.parent
  while (ts.isObjectLiteralExpression(node) || ts.isPropertyAssignment(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) node = node.parent
  return ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && /^LSP_\w*CAPABILITIES$/.test(node.name.text)
}

export const SOURCE_RULES: SourceRule[] = [
  {
    name: 'R1-no-dynamic-import',
    severity: 'warn',
    comment:
      'R1: no dynamic import(). It hides a dependency from the graph and is the usual way to sneak past a ' +
      'cycle: break the cycle instead (move the shared piece, invert the dependency). A real need (code ' +
      'splitting, an optional platform module) is allowed only in a file that carries ' +
      '`// arch-exception: docs/decisions/<file>.md` naming an accepted decision. ' + TIGHTENING,
    applies: () => true,
    check: (file) => {
      if (exempt(file)) return []
      const out: string[] = []
      walk(file.ast, (node) => {
        if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
          const arg = node.arguments[0]
          out.push(`${file.path}: import(${arg && ts.isStringLiteralLike(arg) ? arg.text : '?'})`)
        }
      })
      return [...new Set(out)]
    },
  },
  {
    name: 'R1-no-injected-callbacks',
    severity: 'warn',
    comment:
      'R1: no callback installed at run time into a module-level slot (a setXResolver / onXSelect that ' +
      'stores a function for this module to call later). It hides a dependency the graph cannot see, usually ' +
      'to dodge an import cycle: move the code to the module that may import both (an app/ coordinator), or ' +
      'publish an event. Allowed only with `// arch-exception: docs/decisions/<file>.md` naming an accepted ' +
      'decision. ' + TIGHTENING,
    applies: () => true,
    check: (file) => (exempt(file) ? [] : injectedCallbacks(file).map((name) => `${file.path}: ${name}`)),
  },
  {
    name: 'arch-exception-names-accepted-decision',
    severity: 'error',
    comment:
      'An `// arch-exception:` comment must name an accepted decision in docs/decisions/ (type Decision, ' +
      'status stable, "# Decision" starting with "Accepted <date>"). Get the person\'s decision first. ' + TIGHTENING,
    applies: () => true,
    check: (file) => exceptionRefs(file.text).flatMap((ref) => {
      const problem = decisionProblem(ref)
      return problem ? [`${file.path}: ${problem}`] : []
    }),
  },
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
    name: 'R3-adapters-keep-sdk-types-inside',
    severity: 'warn',
    comment:
      "R3: an adapter does not hand the agent SDK's types to the rest of the daemon: no `export … from` the " +
      'SDK, no export of a name imported from it, no exported type or interface built from its types. ' +
      'Translate to the AgentPort / TextModel types at the adapter boundary. ' + TIGHTENING,
    applies: (path) => ADAPTER.test(path),
    check: (file) => {
      const out: string[] = []
      const names = sdkNames(file)
      for (const node of file.ast.statements) {
        if (ts.isExportDeclaration(node)) {
          const specifier = specifierText(node)
          if (specifier && isSdk(specifier)) out.push(`${file.path}: re-export from ${specifier}`)
          else if (!specifier && node.exportClause && ts.isNamedExports(node.exportClause)) {
            for (const e of node.exportClause.elements) {
              const local = (e.propertyName ?? e.name).text
              if (names.has(local)) out.push(`${file.path}: export of ${local}`)
            }
          }
        } else if ((ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) && isExported(node) && mentions(node, names)) {
          out.push(`${file.path}: exported type ${node.name.text} built from SDK types`)
        }
      }
      return out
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
    name: 'R11-publish-only-from-daemon',
    severity: 'error',
    comment:
      'R11: only the daemon layer (apps/desktop/src/daemon/, today also daemon-connection.ts) publishes on the ' +
      "daemon event bus. Elsewhere, subscribe with on() from daemon/events.ts; a change the window makes is a " +
      "call to the owning feature's model or api, not an event. A namespace import or re-export counts too. " +
      TIGHTENING,
    applies: (path) => path.startsWith(DESKTOP) && !DAEMON_LAYER.test(path),
    check: (file) => {
      for (const node of file.ast.statements) {
        if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue
        const specifier = specifierText(node)
        if (!specifier || !isDaemonEvents(file.path, specifier)) continue
        if (ts.isExportDeclaration(node)) {
          const names = node.exportClause && ts.isNamedExports(node.exportClause) ? node.exportClause.elements : null
          if (!names || names.some((e) => (e.propertyName ?? e.name).text === 'publish')) return [file.path]
          continue
        }
        const bindings = node.importClause?.namedBindings
        if (bindings && ts.isNamespaceImport(bindings)) return [file.path]
        if (bindings && ts.isNamedImports(bindings) && bindings.elements.some((e) => (e.propertyName ?? e.name).text === 'publish')) {
          return [file.path]
        }
      }
      return []
    },
  },
  {
    name: 'R11-one-daemon-event-bus',
    severity: 'error',
    comment:
      'R11: the typed bus in apps/desktop/src/daemon/events.ts is the only event bus for what hosts tell the ' +
      'window: no EventTarget, emitter package or string-keyed listener map beside it. Add the event to ' +
      'DaemonEvents (its payload from the protocol types) and subscribe with on(). ' + TIGHTENING,
    applies: (path) => path.startsWith(DESKTOP) && path !== `${DESKTOP}daemon/events.ts`,
    check: (file) => {
      const out: string[] = []
      for (const node of importsOf(file)) {
        const specifier = specifierText(node)
        if (specifier && EMITTER_PACKAGES.has(specifier)) out.push(`${file.path}: imports ${specifier}`)
      }
      walk(file.ast, (node) => {
        if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'EventTarget') {
          out.push(`${file.path}: new EventTarget`)
        }
        if (ts.isHeritageClause(node) && node.types.some((t) => t.expression.getText(file.ast) === 'EventTarget')) {
          out.push(`${file.path}: extends EventTarget`)
        }
      })
      return out
    },
  },
  {
    name: 'R12-no-front-tab-context',
    severity: 'error',
    comment:
      "R12: a pane's project and the tabs it shows are never worked out from the tab in front (no sets, no " +
      "resolvePaneContext, no copy of a pane's set kept in sync by an effect). Read the pane's own stored " +
      "project through features/layout (usePane). What the pane's tools act on may follow a thread of the " +
      "pane's project in front: that is the tools' folder, not the pane's project. " + PANES,
    applies: (path) => path.startsWith(DESKTOP),
    check: (file) => (!migrationExempt(file) && hasIdentifier(file, FRONT_TAB_CONTEXT) ? [file.path] : []),
  },
  {
    name: 'R12-pane-tools-read-pane-project',
    severity: 'error',
    comment:
      "R12: a pane's tools (header, +, pins, commands, right sidebar, pane commands) read the pane's own " +
      "value (its project and tools' folder, from usePane), never the window's current workspace " +
      "(activeWorkspaceId, sidebarWorkspaceId, focusedWorkspaceId and the like). A tab's own folder stays " +
      "allowed for the tab and the drawer. " + PANES,
    applies: (path) => PANE_TOOLS.test(path),
    check: (file) => (hasIdentifier(file, WINDOW_WORKSPACE_READERS) ? [file.path] : []),
  },
  {
    name: 'R12-windows-not-fixed-to-a-folder',
    severity: 'error',
    comment:
      'R12: a window is not fixed to one folder. Every window shows a split tree of project panes saved by ' +
      'window id; do not read or pass a window workspace (WINDOW_WORKSPACE_ID). ' + PANES,
    applies: (path) => path.startsWith(DESKTOP),
    check: (file) => (hasIdentifier(file, new Set(['WINDOW_WORKSPACE_ID'])) ? [file.path] : []),
  },
  {
    name: 'R12-one-window-factory',
    severity: 'error',
    comment:
      'R12: windows are made in one module (today lib/workspace-window.ts, to-be features/layout/windows), so ' +
      "every window gets Zomfy's title bar and a saved layout. Call its function instead of new WebviewWindow. " +
      PANES,
    applies: (path) => path.startsWith(DESKTOP) && !WINDOW_FACTORY.test(path),
    check: (file) => {
      let found = false
      walk(file.ast, (node) => {
        if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'WebviewWindow') found = true
      })
      return found ? [file.path] : []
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
  {
    name: 'TP2-thread-project-only-from-threads',
    severity: 'error',
    comment:
      "TP2: a thread's project (its host project, or the catalog project across hosts) comes only from the " +
      'threads feature (`projectOfThread`), never worked out from its folder: no `projectOfSession` outside ' +
      'features/threads/ (named, aliased, namespace or re-exported). A copy of the folder-to-project lookup ' +
      'elsewhere counts too. See docs/refactor/plan/thread-place.md and docs/decisions/projects-open-as-panes.md.',
    applies: (path) =>
      path.startsWith(DESKTOP) && !path.startsWith(`${DESKTOP}features/threads/`) && path !== `${DESKTOP}lib/session-project.ts`,
    check: (file) => {
      for (const node of file.ast.statements) {
        if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue
        const specifier = specifierText(node)
        if (!specifier || resolveSpecifier(file.path, specifier) !== `${DESKTOP}lib/session-project`) continue
        const names = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause
        if (!names || ts.isNamespaceImport(names) || ts.isNamespaceExport(names)) return [file.path]
        if (names.elements.some((e) => (e.propertyName ?? e.name).text === 'projectOfSession')) return [file.path]
      }
      return []
    },
  },
  {
    name: 'TP3-retired-workspace-names',
    severity: 'error',
    comment:
      "TP3: the folder record is called Folder now (docs/refactor/plan/workspace-rename.md); don't add a " +
      'name the rename table retires (Workspace, workspaceId, allWorkspaces, ... as the folder record) or ' +
      "a `_harness/workspaces/` method: use the table's new name. A layout key is the pane lane's (V1), " +
      "and a key of an LSP capability object (`LSP_*CAPABILITIES`) is the LSP's word; neither is counted. " +
      'See docs/refactor/plan/thread-place.md, "Codemod and order".',
    applies: () => true,
    check: (file) => {
      const out = new Set<string>()
      walk(file.ast, (node) => {
        if (ts.isIdentifier(node) && isRetiredName(file.path, node.text) && !isLspCapabilityKey(node)) out.add(`${file.path}: ${node.text}`)
        if (ts.isStringLiteralLike(node) && node.text.startsWith(RETIRED_METHOD_PREFIX)) out.add(`${file.path}: ${node.text}`)
      })
      return [...out]
    },
  },
]
