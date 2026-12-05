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
