# Architecture measurements

Deterministic scripts for mapping the codebase (refactor phase 1). No dependencies beyond Bun and git.
Output goes to `.arch-out/` (ignored by git) as JSON and Markdown.

```bash
# import graph of one package: modules, edges, fan-in/fan-out, cycles, folder edges
bun scripts/arch/import-graph.ts apps/desktop            # tests excluded; add --tests to include
bun scripts/arch/import-graph.ts packages/daemon --top 40 --depth 3

# hotspots (churn x lines) and change coupling from git log
bun scripts/arch/hotspots.ts                              # whole repo, incl. cross-package pairs
bun scripts/arch/hotspots.ts apps/desktop --name desktop --days 60 --min-shared 5
```

- `import-graph.ts` resolves relative imports, tsconfig `paths` (`@/*`) and workspace packages
  (`@zomfy/*`, recorded as external edges). Type-only imports are marked; the second cycle list
  ignores type-only and dynamic imports, so it shows the cycles that exist at load time.
- `hotspots.ts` skips merge commits, and leaves commits touching more than `--max-files` (30) code
  files out of coupling. Degree = shared commits / average commits of the two files (code-maat).
  "Now" is the date of HEAD, so reruns on the same commit agree.

```bash
# the daemon grouped into components (rules in DAEMON_COMPONENTS), component edges and cycles
bun scripts/arch/daemon-components.ts

# every protocol method and notification, with daemon handlers/emitters and desktop/mobile users
bun scripts/arch/protocol-catalogue.ts
```

The as-is maps built from these outputs are in `docs/refactor/as-is/`.
