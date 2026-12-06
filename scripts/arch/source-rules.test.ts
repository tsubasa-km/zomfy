import { expect, test } from 'bun:test'
import { SOURCE_RULES, parse } from './source-rules.ts'

// R12's one exception (docs/refactor/rules.md, accepted 2026-12-06): the saved-layout migration file may
// read the old front tab when it names the accepted decision; nothing else is exempt, and an exception
// naming a missing or unaccepted decision exempts nothing and fails on its own.

const rule = (name: string) => SOURCE_RULES.find((r) => r.name === name)!
const frontTab = rule('R12-no-front-tab-context')
const exceptionRule = rule('arch-exception-names-accepted-decision')
const MIGRATION = 'apps/desktop/src/features/layout/model/layout-migration.ts'
const body = (comment: string) => `${comment}\nexport const migrate = (s: { resolvePaneContext: number }) => s.resolvePaneContext\n`
const check = (path: string, text: string) => frontTab.check(parse(path, text))

test('the migration file naming the accepted decision is not counted', () => {
  expect(check(MIGRATION, body('// arch-exception: docs/decisions/projects-open-as-panes.md'))).toEqual([])
})

test('the migration file without the comment is counted', () => {
  expect(check(MIGRATION, body(''))).toEqual([MIGRATION])
})

test('the comment exempts no other file', () => {
  const other = 'apps/desktop/src/features/layout/model/other.ts'
  expect(check(other, body('// arch-exception: docs/decisions/projects-open-as-panes.md'))).toEqual([other])
})

test('an exception naming another decision does not exempt the migration file', () => {
  expect(check(MIGRATION, body('// arch-exception: docs/decisions/refactor-rule-baselines.md'))).toEqual([MIGRATION])
})

test('an exception naming a missing decision exempts nothing and fails on its own', () => {
  const text = body('// arch-exception: docs/decisions/no-such-decision.md')
  expect(check(MIGRATION, text)).toEqual([MIGRATION])
  expect(exceptionRule.check(parse(MIGRATION, text))).toHaveLength(1)
})

test('an exception naming a file that is not an accepted decision fails on its own', () => {
  const text = body('// arch-exception: docs/specs/project-panes.md')
  expect(check(MIGRATION, text)).toEqual([MIGRATION])
  expect(exceptionRule.check(parse(MIGRATION, text))).toHaveLength(1)
})

// TP3 leaves the LSP's own word (the person's decision, 2026-12-06): a key of an LSP capability object is
// not counted; the same name anywhere else still is.
const tp3 = rule('TP3-retired-workspace-names')
const LSP = 'packages/protocol/src/lsp.ts'

test('a key of an LSP capability object is not counted', () => {
  expect(tp3.check(parse(LSP, 'export const LSP_CLIENT_CAPABILITIES = { workspace: { applyEdit: true } }'))).toEqual([])
})

test('the same key in another object, or as a variable, is counted', () => {
  expect(tp3.check(parse(LSP, 'export const settings = { workspace: { applyEdit: true } }'))).toEqual([`${LSP}: workspace`])
  expect(tp3.check(parse(LSP, 'const workspace = LSP_CLIENT_CAPABILITIES'))).toEqual([`${LSP}: workspace`])
})

// TP3 counts every file (the person's decision, 2026-12-07): the tab-layout files left out for the layout key
// are counted too, since a layout key is called layoutKey.
test('a folder-meaning workspaceId in a tab-layout file is counted', () => {
  const pane = 'apps/desktop/src/components/tab-layout/TabGroupPane.tsx'
  expect(tp3.check(parse(pane, 'export function drawerFolder(workspaceId: string) { return workspaceId }'))).toEqual([`${pane}: workspaceId`])
  const store = 'apps/desktop/src/features/layout/model/tab-layout-store.ts'
  expect(tp3.check(parse(store, 'export function layoutFor(layoutKey: string) { return layoutKey }'))).toEqual([])
})
