import { describe, expect, test } from 'bun:test'
import { MASTER_NOTIFICATIONS, type Master, type RelayStatus } from '@zomfy/protocol'
import { masterFromLink, INITIAL_MASTER_STATE, reduceMasterNotification } from '../src/features/master/model/master-state'
import { earlierMasterChats, masterActivity } from '@/lib/master-threads'
import { parseMasterMention } from '../src/lib/master-mention'
import { automationInputOf, initialAutomationDraft } from '../src/lib/automation-draft'
import { masterAutomations, foundMembers, initialMasterDraft, mintedHook } from '../src/lib/master-automation'
import type { Automation } from '@zomfy/protocol'
import type { ThreadRecord } from '@/features/threads'

function master(extra: Partial<Master> = {}): Master {
  return {
    id: 'm-1',
    name: 'Master',
    avatar: null,
    agent: 'claude',
    model: null,
    permissionMode: 'default',
    homeFolderId: 'w-master',
    owner: {},
    askers: {},
    paused: false,
    createdAt: 1,
    conversationId: null,
    ...extra
  }
}

function chat(id: string, extra: Partial<ThreadRecord>): ThreadRecord {
  return { id, hostId: 'local', folderId: 'w', title: id, status: 'idle', createdAt: 1, items: [], loaded: true, ...extra } as ThreadRecord
}

describe('the master store', () => {
  test('masterChanged replaces the Master, and null means this computer keeps none', () => {
    const shown = reduceMasterNotification(INITIAL_MASTER_STATE, MASTER_NOTIFICATIONS.masterChanged, { master: master() })
    expect(shown.master?.name).toBe('Master')
    const renamed = reduceMasterNotification(shown, MASTER_NOTIFICATIONS.masterChanged, { master: master({ name: 'Jeeves' }) })
    expect(renamed.master?.name).toBe('Jeeves')
    expect(reduceMasterNotification(renamed, MASTER_NOTIFICATIONS.masterChanged, { master: null }).master).toBeNull()
  })

  test('relayStatusChanged and accessRequestsChanged replace their parts', () => {
    const status: RelayStatus = {
      state: 'online',
      relayUrl: 'https://relay.example',
      hostId: 'h_1',
      sources: ['discord'],
      lastConnectedAt: 5,
      retryAt: null,
      error: null
    }
    const online = reduceMasterNotification(INITIAL_MASTER_STATE, MASTER_NOTIFICATIONS.relayStatusChanged, status)
    expect(online.relay).toEqual(status)
    const request = { id: 'r1', source: 'discord' as const, requester: { id: 'u1', name: 'Alex' }, message: null, createdAt: 2 }
    const asked = reduceMasterNotification(online, MASTER_NOTIFICATIONS.accessRequestsChanged, { requests: [request] })
    expect(asked.accessRequests).toEqual([request])
    expect(asked.relay).toEqual(status)
    expect(reduceMasterNotification(asked, 'other', {})).toBe(asked)
  })

  test("Earlier lists the Master's other top-level chats, newest first, and its dot says what they need", () => {
    const sessions = [
      chat('old', { origin: 'master', createdAt: 1 }),
      chat('new', { origin: 'master', createdAt: 2 }),
      chat('worker', { origin: 'master', parentId: 'new', createdAt: 3, status: 'working' }),
      chat('plain', { createdAt: 4 }),
      chat('step', { origin: 'workflow', createdAt: 5 })
    ]
    expect(earlierMasterChats(sessions, null).map((s) => s.id)).toEqual(['new', 'old'])
    expect(masterActivity(master(), sessions)).toBe('running')
    expect(masterActivity(master(), [...sessions, chat('ask', { origin: 'master', status: 'needs-you' })])).toBe('waiting')
    expect(masterActivity(master({ paused: true }), [])).toBe('paused')
    expect(masterActivity(master(), [])).toBe('idle')
  })

  test('Earlier leaves out the one conversation, side chats and archived chats, and keeps the sources and former bots', () => {
    const sessions = [
      chat('conversation', { origin: 'master', createdAt: 1, lastActivityAt: 90 }),
      chat('my-own', { origin: 'master', createdAt: 2, lastActivityAt: 20 }),
      chat('from-bot', { origin: 'master', createdAt: 3, lastActivityAt: 10 }),
      chat('discord', { origin: 'master', createdAt: 4, lastActivityAt: 50, masterFrom: { source: 'discord', externalId: 'g:c:m' } }),
      chat('slack', { origin: 'master', createdAt: 5, lastActivityAt: 40, masterFrom: { source: 'slack' } }),
      chat('aside', { origin: 'master', createdAt: 6, sideOf: 'conversation' }),
      chat('put-away', { origin: 'master', createdAt: 7, archived: true }),
      chat('elsewhere', { origin: 'master', hostId: 'wsl', createdAt: 8 })
    ]
    expect(earlierMasterChats(sessions, 'conversation').map((s) => s.id)).toEqual(['discord', 'slack', 'my-own', 'from-bot'])
  })
})

describe('the @master parser', () => {
  test('finds @master at the start of a prompt, in any case', () => {
    expect(parseMasterMention('@master summarise this chat')).toEqual({ text: 'summarise this chat' })
    expect(parseMasterMention('  @Master\nrestart it')).toEqual({ text: 'restart it' })
    expect(parseMasterMention('@MASTER')).toEqual({ text: '' })
  })

  test('finds nothing elsewhere, for other handles, or for file mentions', () => {
    expect(parseMasterMention('please ask @master')).toBeNull()
    expect(parseMasterMention('@reviewer hello')).toBeNull()
    expect(parseMasterMention('@masterplan look')).toBeNull()
    expect(parseMasterMention('@master.md look')).toBeNull()
    expect(parseMasterMention('@master/notes look')).toBeNull()
  })
})

describe('where a Master chat came from', () => {
  test('links a Discord mention to its thread, a DM and /ask to their channel', () => {
    expect(masterFromLink({ source: 'discord', externalId: 'g1:c1:m1' })).toBe('https://discord.com/channels/g1/m1')
    expect(masterFromLink({ source: 'discord', externalId: '@me:d1:m1' })).toBe('https://discord.com/channels/@me/d1')
    expect(masterFromLink({ source: 'discord', externalId: 'g1:c1:i99' })).toBe('https://discord.com/channels/g1/c1')
    expect(masterFromLink({ source: 'zomfy', fromSessionId: 's1' })).toBeNull()
    expect(masterFromLink(undefined)).toBeNull()
  })
})

describe('Master notices', () => {
  test('noticesChanged replaces the notices and leaves the rest', () => {
    const notice = { id: 'n1', kind: 'webhook_alert' as const, hookId: 'wh_1', condition: 'refusal_burst' as const, count: 20, createdAt: 3 }
    const before = { ...INITIAL_MASTER_STATE, master: master() }
    const next = reduceMasterNotification(before, MASTER_NOTIFICATIONS.noticesChanged, { notices: [notice] })
    expect(next.notices).toEqual([notice])
    expect(next.master).toBe(before.master)
    expect(reduceMasterNotification(next, MASTER_NOTIFICATIONS.noticesChanged, { notices: [] }).notices).toEqual([])
  })
})

function automation(id: string, extra: Partial<Automation> = {}): Automation & { hostId: string } {
  return {
    id,
    name: id,
    prompt: 'p',
    agent: 'claude',
    effort: null,
    permissionMode: 'default',
    trigger: { kind: 'schedule', rrule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=0' },
    folderId: 'w',
    reuseSession: false,
    enabled: true,
    missedRunGraceMinutes: 30,
    createdAt: 1,
    updatedAt: 1,
    hostId: 'local',
    ...extra
  } as Automation & { hostId: string }
}

describe("the Master's automations", () => {
  const planner = master({ permissionMode: 'plan' })

  test('are the ones with a master target, newest first', () => {
    const list = [
      automation('a', { master: { resultsTo: 'chat' }, createdAt: 1 }),
      automation('c'),
      automation('d', { master: { resultsTo: 'none' }, createdAt: 5 })
    ]
    expect(masterAutomations(list).map((a) => a.id)).toEqual(['d', 'a'])
  })

  test("a new schedule runs in the Master's home with its agent", () => {
    const draft = initialAutomationDraft(null, { id: 'elsewhere', hostId: 'remote' }, 'local', { master: planner, mode: 'schedule' })
    expect(draft.hostId).toBe('local')
    const input = automationInputOf({ ...draft, name: 'Daily', prompt: 'look around' })
    expect(input).toMatchObject({
      folderId: 'w-master',
      agent: 'claude',
      permissionMode: 'plan',
      trigger: { kind: 'schedule' },
      master: { resultsTo: 'chat' }
    })
  })

  test('a new trigger saves its source, kinds, places, from, text and a place for results', () => {
    const draft = initialAutomationDraft(null, null, 'local', { master: planner, mode: 'trigger' })
    const input = automationInputOf({
      ...draft,
      master: {
        ...draft.master!,
        source: 'github',
        kinds: ['ci_failed', 'nope'],
        places: 'github:1:me/repo\n\n github:1:me/other ',
        from: 'alex',
        textContains: ' flaky ',
        resultsTo: 'ref',
        resultsRef: 'discord:g:c'
      }
    })
    expect(input.trigger).toEqual({ kind: 'github-event', kinds: ['ci_failed'], places: ['github:1:me/repo', 'github:1:me/other'], from: 'alex', textContains: 'flaky' })
    expect(input.master).toEqual({ resultsTo: { ref: 'discord:g:c' } })
    expect(input.folderId).toBe('w-master')
  })

  test('a webhook trigger puts its hook and text filter on webhook', () => {
    const draft = initialAutomationDraft(null, null, 'local', { master: planner, mode: 'trigger' })
    const input = automationInputOf({ ...draft, master: { ...draft.master!, source: 'webhook', hookId: 'wh_1', textContains: 'deploy' } })
    expect(input.trigger).toEqual({ kind: 'webhook', kinds: [], places: [], webhook: { hookId: 'wh_1', textContains: 'deploy' } })
  })

  test('editing a Master automation round-trips its fields, the hidden ones too', () => {
    const saved = automation('t', {
      trigger: {
        kind: 'linear-event',
        kinds: ['issue_moved'],
        places: ['linear:o:ENG-1'],
        from: 'u1',
        states: ['Done'],
        team: 'ENG',
        textContains: 'ship'
      },
      folderId: 'w-master',
      master: { resultsTo: 'thread' }
    })
    const draft = initialAutomationDraft(saved, null, 'local', { master: planner, mode: 'schedule' })
    expect(draft.master).toMatchObject({ mode: 'trigger', source: 'linear', resultsTo: 'thread' })
    const input = automationInputOf(draft)
    expect(input.trigger).toEqual(saved.trigger)
    expect(input.master).toEqual(saved.master!)
    const hook = automation('h', {
      trigger: { kind: 'webhook', kinds: [], places: [], webhook: { hookId: 'wh_2', pick: ['a.b'], textContains: 'x' } },
      master: { resultsTo: 'none' }
    })
    expect(automationInputOf(initialAutomationDraft(hook, null, 'local', { master: planner, mode: 'trigger' })).trigger).toEqual(hook.trigger)
    expect(initialMasterDraft('trigger', null).resultsTo).toBe('chat')
  })

  test('a plain automation saves as before, with no master target', () => {
    const plain = automation('p', { trigger: { kind: 'agent-finished', folderId: null }, folderId: null })
    const input = automationInputOf(initialAutomationDraft(plain, null, 'local'))
    expect(input.trigger).toEqual({ kind: 'agent-finished', folderId: null })
    expect(input.folderId).toBeNull()
    expect('master' in input).toBe(false)
  })

  test('reads the mint and find results, plain or as an outcome', () => {
    const minted = { hookId: 'wh_1', url: 'https://r/webhooks/wh_1', key: 'k', urlWithKey: 'https://r/webhooks/wh_1/k' }
    expect(mintedHook(minted)).toEqual(minted)
    expect(mintedHook({ ok: true, result: minted })?.hookId).toBe('wh_1')
    expect(() => mintedHook({ ok: false, error: { message: 'not linked' } })).toThrow('not linked')
    expect(foundMembers({ members: [{ id: 'u1', name: 'Alex', handle: 'alex' }, { id: 2 }], complete: true })).toEqual([{ id: 'u1', name: 'Alex', handle: 'alex' }])
  })
})
