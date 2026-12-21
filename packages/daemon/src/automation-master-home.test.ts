import { afterEach, expect, mock, test } from 'bun:test'
import type { Automation } from '@zomfy/protocol'

// The store reads and writes the person's ~/.zomfy; this test keeps the automations in memory.
let saved: { automations: Automation[]; runs: never[] } = { automations: [], runs: [] }
mock.module('./automation-store.ts', () => ({
  RUNS_KEPT_PER_AUTOMATION: 50,
  loadAutomations: async () => saved,
  saveAutomations: async () => {}
}))
import { AutomationService, type MasterAutomationRunner } from './automation-service'
import type { ProjectRegistry } from './project-registry'
import type { SessionRegistry } from './session-registry'

const paths: Record<string, string> = { 'w-former-bot': '/zomfy/bots/zomfy', 'w-master': '/zomfy/master' }
let service: AutomationService | null = null
afterEach(() => service?.stop())

// A Master automation the bots migration moved keeps the former bot's home as its folder; its runs
// still go to the Master's home (docs/specs/master/overview.md, the migration).
test("a Master automation saved in a former bot's home runs in the Master's home", async () => {
  saved = {
    automations: [
      {
        id: 'a-daily',
        name: 'Daily summary',
        prompt: 'Summarise the day',
        agent: 'claude',
        enabled: true,
        trigger: { kind: 'schedule', rrule: 'FREQ=DAILY' },
        folderId: 'w-former-bot',
        master: { runsIn: 'new', resultsTo: 'thread' },
        nextRunAt: null,
        lastRunAt: null,
        createdAt: 1,
        updatedAt: 1
      } as Automation
    ],
    runs: []
  }
  const folders = {
    folderPath: (id: string) => paths[id] ?? null,
    snapshot: async () => ({ folders: [] }),
    onChange: () => () => {}
  } as unknown as ProjectRegistry
  const sessions = { list: () => [], onChange: () => () => {} } as unknown as SessionRegistry
  service = new AutomationService({ folders, sessions, runTurn: async () => 'end_turn', broadcast: () => {} })
  const opened: string[] = []
  const runner: MasterAutomationRunner = {
    masterId: () => 'm-1',
    home: () => 'w-master',
    session: (automation) => (opened.push(automation.id), 's-1'),
    run: async () => 'end_turn'
  }
  service.setMasterRunner(runner)
  await service.start()
  const run = service.runNow('a-daily')
  expect(run.status).toBe('dispatched')
  expect(run.folderId).toBe('w-master')
  expect(opened).toEqual(['a-daily'])
})
