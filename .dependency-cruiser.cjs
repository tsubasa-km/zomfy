// Dependency rules R1-R9 of the refactor (docs/refactor/to-be/design.md, section 6).
// Decision: docs/decisions/refactor-enforcement.md. Baseline counts and how to run: docs/refactor/rules.md.
//
// Every rule starts at severity "warn". Today's violations are recorded in
// scripts/arch/baseline/dependency-rules.json, and `bun run arch:check` (scripts/arch/rules.ts) fails on
// any violation that is not in it. When a rule's baseline reaches 0, set its severity to "error" (see
// docs/refactor/rules.md). Rules change only with the person's agreement
// (docs/decisions/refactor-rule-tightening.md).
//
// Rules about folders that do not exist yet (daemon contexts/ and adapters/, desktop features/ and
// daemon/) are written for the to-be layout and start applying as code moves there. Where today's code
// has an equivalent, a second "-today" rule enforces it until the move is done.
//
// Rules about identifiers and syntax rather than modules (today's half of R6, R8's read-only selectors,
// R9, ...) live in scripts/arch/source-rules.ts. R10 (size budget) is scripts/arch/size-budget.ts.

const DECISIONS = 'See docs/refactor/to-be/design.md section 6 and docs/decisions/refactor-enforcement.md.'

const DAEMON = '^packages/daemon/src/'
const DESKTOP = '^apps/desktop/src/'

// Today's agent adapter files: the only places the Claude Agent SDK and the Codex app-server client may
// be imported until packages/daemon/src/adapters/<agent>/ exists. Moving a file into adapters/ and
// deleting it from this list is the way forward; adding a file here needs the person's approval.
const CLAUDE_ADAPTER_TODAY = [
  `${DAEMON}claude-[^/]+\\.ts$`, // claude-catalog, claude-control, claude-executable, claude-history, claude-turn, ...
  `${DAEMON}live-claude-queries\\.ts$`,
]
const CODEX_ADAPTER_TODAY = [`${DAEMON}codex-app-server[^/]*\\.ts$`] // codex-app-server, -events, -rpc

// A store, today and to-be: session-store.ts, stores/*-store.ts and features/*/model/*-store.ts
// (docs/decisions/refactor-rule-tightening.md). stores/external-store.ts is the store kit, not a store.
const STORE = `${DESKTOP}(session-store|stores/(?!external-store\\.)[^/]+-store|features/[^/]+/model/[^/]+-store)\\.tsx?$`
const RULES_CHANGE = 'See docs/decisions/refactor-rule-tightening.md.'

module.exports = {
  forbidden: [
    {
      name: 'R1-no-value-cycles',
      severity: 'warn',
      comment:
        'R1: no import cycles through value imports. Break the cycle: move the shared piece into a module both ' +
        'sides import, invert the dependency through a parameter or an event, or make the import `import type` ' +
        'if only types cross. ' + DECISIONS,
      from: { pathNot: '\\.(test|spec|scenario|fixture)\\.tsx?$' },
      to: {
        circular: true,
        viaOnly: { dependencyTypesNot: ['type-only', 'dynamic-import'] },
      },
    },
    {
      name: 'R2-protocol-imports-nothing',
      severity: 'warn',
      comment:
        'R2: packages/protocol is the published language and imports nothing from the repo. Move the type or ' +
        'value into packages/protocol, or keep it on the importing side. ' + DECISIONS,
      from: { path: '^packages/protocol/' },
      to: { path: '^(apps/|scripts/|packages/(?!protocol/))' },
    },
    {
      name: 'R3-claude-sdk-only-in-adapter',
      severity: 'warn',
      comment:
        'R3: the Claude Agent SDK is imported only in packages/daemon/src/adapters/claude/ (today: the ' +
        'claude-*.ts and live-claude-queries.ts files). Use the AgentPort for agent work and the TextModel ' +
        'port for "a model writes a title / commit message / suggestion"; never import the SDK elsewhere. ' +
        DECISIONS,
      from: {
        path: '^packages/',
        pathNot: [`${DAEMON}adapters/claude/`, ...CLAUDE_ADAPTER_TODAY, '\\.(test|spec|scenario|fixture)\\.tsx?$'],
      },
      to: { path: 'node_modules/@anthropic-ai/claude-agent-sdk/' },
    },
    {
      name: 'R3-codex-app-server-only-in-adapter',
      severity: 'warn',
      comment:
        'R3: the Codex app-server client is used only in packages/daemon/src/adapters/codex/ (today: the ' +
        'codex-app-server*.ts files). Go through the AgentPort instead of the app-server client. ' + DECISIONS,
      from: {
        path: '^packages/',
        pathNot: [`${DAEMON}adapters/codex/`, ...CODEX_ADAPTER_TODAY, '\\.(test|spec|scenario|fixture)\\.tsx?$'],
      },
      to: { path: [`${DAEMON}codex-app-server-(rpc|events)\\.ts$`, `${DAEMON}adapters/codex/(?!index\\.ts$)`] },
    },
    {
      name: 'R4-contexts-not-into-app-or-transport',
      severity: 'warn',
      comment:
        'R4: a daemon context (packages/daemon/src/contexts/*) does not import app/ or transport/. Take what you ' +
        'need as a parameter, wired in app/compose.ts. ' + DECISIONS,
      from: { path: `${DAEMON}contexts/` },
      to: { path: `${DAEMON}(app|transport)/` },
    },
    {
      name: 'R4-contexts-through-index',
      severity: 'warn',
      comment:
        "R4: a daemon context imports another context only through its index.ts. Export what you need from that " +
        "context's index.ts, or move the code to the context that owns it. " + DECISIONS,
      from: { path: `${DAEMON}contexts/([^/]+)/` },
      to: { path: `${DAEMON}contexts/(?!$1/)[^/]+/(?!index\\.ts$)` },
    },
    {
      name: 'R4-outside-contexts-through-index',
      severity: 'warn',
      comment:
        'R4: code outside a daemon context (app/, transport/, handlers, adapters/, the flat modules of today, ...) ' +
        "imports a context only through its index.ts. Export what you need from that context's index.ts by name. " +
        DECISIONS + ' See docs/decisions/refactor-rule-baselines.md.',
      from: { path: DAEMON, pathNot: `${DAEMON}contexts/` },
      to: { path: `${DAEMON}contexts/[^/]+/(?!index\.ts$)` },
    },
    {
      name: 'R5-desktop-daemon-imports-no-store-or-feature',
      severity: 'warn',
      comment:
        'R5: the desktop daemon layer (apps/desktop/src/daemon/; today daemon-connection.ts) only connects, ' +
        'sends requests and publishes notifications on the event bus. It imports no store and no feature: the ' +
        "feature's model/ subscribes to the event instead. " + DECISIONS,
      from: { path: `${DESKTOP}(daemon/|daemon-connection\\.ts$)` },
      to: { path: [STORE, `${DESKTOP}(features|components)/`] },
    },
    {
      name: 'R6-only-feature-api-requests',
      severity: 'warn',
      comment:
        "R6: only a feature's api/ module calls the daemon's request function. From UI or a model, call a typed " +
        "function in your feature's api/ instead. (Today's half of R6, who imports harnessRequest, is checked " +
        'by scripts/arch/source-rules.ts.) ' + DECISIONS,
      from: { path: DESKTOP, pathNot: [`${DESKTOP}features/[^/]+/api/`, `${DESKTOP}daemon/`] },
      to: { path: `${DESKTOP}daemon/request\\.ts$` },
    },
    {
      name: 'R7-features-through-index',
      severity: 'warn',
      comment:
        "R7: a desktop feature imports another feature only through its index.ts. Export what you need from that " +
        "feature's index.ts, or move the code to the feature that owns it. " + DECISIONS,
      from: { path: `${DESKTOP}features/([^/]+)/` },
      to: { path: `${DESKTOP}features/(?!$1/)[^/]+/(?!index\\.tsx?$)` },
    },
    {
      name: 'R7-outside-features-through-index',
      severity: 'warn',
      comment:
        "R7: code outside a feature (session-store, stores/, lib/, components/, app/, ...) imports a feature only " +
        "through its index.ts (`@/features/<name>`). Export what you need from that feature's index.ts by name. " +
        DECISIONS + ' See docs/decisions/refactor-rule-baselines.md.',
      from: { path: DESKTOP, pathNot: `${DESKTOP}features/` },
      to: { path: `${DESKTOP}features/[^/]+/(?!index\.tsx?$)` },
    },
    {
      name: 'R7-shared-imports-no-feature',
      severity: 'warn',
      comment:
        'R7: apps/desktop/src/shared/ imports no feature (nor today\'s components/ or stores). Move the code into ' +
        'the feature, or pass what shared code needs as a parameter. ' + DECISIONS,
      from: { path: `${DESKTOP}shared/` },
      to: { path: [`${DESKTOP}(features|components)/`, STORE] },
    },
    {
      name: 'R8-stores-do-not-import-stores',
      severity: 'warn',
      comment:
        'R8: a store does not import another store, not even for a type (move shared types to the ' +
        "feature's model/types.ts). A reaction across stores goes through the event bus or an explicit " +
        'coordinator in app/; a value derived from several stores is a selector in features/*/model/selectors.ts. ' +
        DECISIONS + ' ' + RULES_CHANGE,
      from: { path: STORE },
      to: { path: STORE },
    },
    {
      name: 'R8-cross-store-reads-only-in-selectors',
      severity: 'warn',
      comment:
        "R8: inside a feature's model/, only selectors.ts reads another feature's (or a legacy) store, and only " +
        "to read. Put the derived value in features/<feature>/model/selectors.ts; a write to another store is " +
        'a reaction that belongs in an app/ coordinator or on the event bus. ' + DECISIONS + ' ' + RULES_CHANGE,
      from: { path: `${DESKTOP}features/([^/]+)/model/`, pathNot: '(-store|/selectors)\\.tsx?$' },
      to: { path: STORE, pathNot: `${DESKTOP}features/$1/model/` },
    },
  ],
  options: {
    includeOnly: '^(apps/(desktop|mobile|relay)|packages/(daemon|protocol|relay-contract))/(src|app)/|node_modules/@anthropic-ai/claude-agent-sdk/',
    exclude: { path: '\\.(test|spec)\\.tsx?$' },
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'apps/desktop/tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      mainFields: ['module', 'main', 'types', 'typings'],
      extensions: ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.json'],
    },
    cache: false,
    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
}
