import { describe, expect, test } from 'bun:test'
import type { GithubIssueCreateResult } from '@zomfy/protocol'
import { pickAccount } from '../src/features/issue-composer/model/accounts'
import { createDrafts } from '../src/features/issue-composer/model/create-drafts'
import { focusInCrop } from '../src/features/issue-composer/model/crop-focus'
import type { IssueBundle } from '../src/features/issue-composer/model/bundle'
import {
  addDraft,
  allMade,
  canCreate,
  createParams,
  draftLetter,
  draftsToCreate,
  draftsWith,
  editComment,
  editDraft,
  initialState,
  needsTitle,
  removeDraft,
  setStatus,
  toggleComment,
  type ComposerState
} from '../src/features/issue-composer/model/drafts'

const bundle: IssueBundle = {
  id: '2026-12-07T09-30-12-345Z',
  date: '2026-12-07',
  marks: [
    { number: 1, comment: 'dot', crop: 'data:image/png;base64,CROP1', view: 'data:image/png;base64,VIEW1' },
    { number: 2, comment: 'row', crop: 'data:image/png;base64,CROP2', view: 'data:image/png;base64,VIEW2' },
    { number: 3, comment: 'arrow', crop: null, view: 'data:image/png;base64,VIEW3' },
    { number: 4, comment: 'words', crop: null, view: null }
  ],
  environment: [{ label: 'OS', value: 'Windows' }]
}

describe('drafts', () => {
  test('issue 1 from comments 1 and 2, issue 2 from 1 and 3, issue 3 from 4', () => {
    let s = initialState(bundle)
    s = addDraft(addDraft(s))
    const [a, b, c] = s.drafts.map((d) => d.key) as [number, number, number]
    s = toggleComment(toggleComment(s, a, 2), a, 1)
    s = toggleComment(toggleComment(s, b, 1), b, 3)
    s = toggleComment(s, c, 4)
    expect(s.drafts.map((d) => d.comments)).toEqual([[1, 2], [1, 3], [4]])
    expect(draftsWith(s, 1).map((d) => draftLetter(d.key))).toEqual(['A', 'B'])
    expect(draftsWith(s, 2)).toHaveLength(1)
  })

  test('a draft needs a title and a comment or some text', () => {
    let s = initialState(bundle)
    const key = s.drafts[0]!.key
    expect(canCreate(s.drafts[0]!)).toBe(false)
    s = editDraft(s, key, () => ({ title: 'Broken' }))
    expect(canCreate(s.drafts[0]!)).toBe(false)
    s = editDraft(s, key, () => ({ sections: { 'What happened': 'It broke' } }))
    expect(canCreate(s.drafts[0]!)).toBe(true)
  })

  test('Create makes the drafts not made yet, a failed one again; a made one is kept as it is', () => {
    let s = addDraft(initialState(bundle))
    const [a, b] = s.drafts.map((d) => d.key) as [number, number]
    s = editDraft(toggleComment(s, a, 1), a, () => ({ title: 'A' }))
    s = editDraft(toggleComment(s, b, 2), b, () => ({ title: 'B' }))
    s = setStatus(s, a, { kind: 'made', number: 41, url: 'u' })
    s = setStatus(s, b, { kind: 'failed', step: 'issue', error: 'nope' })
    expect(draftsToCreate(s).map((d) => d.key)).toEqual([b])
    expect(editDraft(s, a, () => ({ title: 'changed' })).drafts[0]!.title).toBe('A')
    expect(allMade(s)).toBe(false)
    expect(allMade(removeDraft(s, b))).toBe(true)
  })

  test('the request: the crop unless the card asks for the whole view, a comment with no image, the edited text', () => {
    let s = initialState(bundle)
    const key = s.drafts[0]!.key
    for (const n of [1, 2, 3, 4]) s = toggleComment(s, key, n)
    s = editDraft(s, key, () => ({ title: ' Title ', sections: { 'What happened': 'x' } }))
    s = editComment(s, 2, { wholeView: true, text: 'the row, edited' })
    const params = createParams(bundle, s, s.drafts[0]!, ['What happened', 'Steps'], 'owner')
    expect(params.title).toBe('Title')
    expect(params.sections).toEqual([
      { heading: 'What happened', text: 'x' },
      { heading: 'Steps', text: '' }
    ])
    expect(params.comments).toEqual([
      { number: 1, text: 'dot', pngBase64: 'CROP1' },
      { number: 2, text: 'the row, edited', pngBase64: 'VIEW2' },
      { number: 3, text: 'arrow', pngBase64: 'VIEW3' },
      { number: 4, text: 'words', pngBase64: null }
    ])
    expect(params.bundle).toEqual({ id: bundle.id, date: '2026-12-07' })
  })

  test('letters', () => {
    expect([0, 1, 25, 26, 27].map(draftLetter)).toEqual(['A', 'B', 'Z', 'AA', 'AB'])
  })
})

describe('pickAccount', () => {
  const accounts = {
    cli: 'ok' as const,
    accounts: [
      { login: 'owner', avatarUrl: '', active: true },
      { login: 'guest', avatarUrl: '', active: false }
    ]
  }
  test('the last pick while gh has it, else gh’s active account', () => {
    expect(pickAccount(accounts, 'guest')).toBe('guest')
    expect(pickAccount(accounts, 'gone')).toBe('owner')
    expect(pickAccount(accounts, '')).toBe('owner')
    expect(pickAccount({ cli: 'ok', accounts: [] }, '')).toBeNull()
  })
})

describe('a draft without a title', () => {
  test('is flagged once it has comments or text, and Create leaves it out', () => {
    let s = addDraft(initialState(bundle))
    const [a, b] = s.drafts.map((d) => d.key) as [number, number]
    expect(needsTitle(s.drafts[1]!)).toBe(false)
    s = editDraft(toggleComment(s, a, 1), a, () => ({ title: 'A' }))
    s = toggleComment(s, b, 2)
    expect(needsTitle(s.drafts[1]!)).toBe(true)
    expect(draftsToCreate(s).map((d) => d.key)).toEqual([a])
  })
})

describe('createDrafts', () => {
  test('a failed draft keeps its error; a second Create makes only it', async () => {
    let state: ComposerState = addDraft(addDraft(initialState(bundle)))
    const keys = state.drafts.map((d) => d.key)
    keys.forEach((key, i) => {
      state = editDraft(toggleComment(state, key, i + 1), key, () => ({ title: `Issue ${i}` }))
    })
    const sent: string[] = []
    let failSecond = true
    let number = 40
    const run = {
      read: () => state,
      write: (change: (s: ComposerState) => ComposerState) => {
        state = change(state)
      },
      create: async (draft: { title: string }): Promise<GithubIssueCreateResult> => {
        sent.push(draft.title)
        if (draft.title === 'Issue 1' && failSecond) return { steps: [{ step: 'account', ok: true }, { step: 'issue', ok: false, error: 'label not found' }] }
        number += 1
        return { steps: [], issue: { number, url: `https://github.com/tsubasa-km/zomfy/issues/${number}` } }
      },
      notCreated: 'not created'
    }
    await createDrafts(run)
    expect(sent).toEqual(['Issue 0', 'Issue 1', 'Issue 2'])
    expect(state.drafts.map((d) => d.status)).toEqual([
      { kind: 'made', number: 41, url: 'https://github.com/tsubasa-km/zomfy/issues/41' },
      { kind: 'failed', step: 'issue', error: 'label not found' },
      { kind: 'made', number: 42, url: 'https://github.com/tsubasa-km/zomfy/issues/42' }
    ])
    failSecond = false
    await createDrafts(run)
    expect(sent).toEqual(['Issue 0', 'Issue 1', 'Issue 2', 'Issue 1'])
    expect(state.drafts[1]!.status).toEqual({ kind: 'made', number: 43, url: 'https://github.com/tsubasa-km/zomfy/issues/43' })
    expect(allMade(state)).toBe(true)
  })

  test('a thrown error is kept on its draft too', async () => {
    let state: ComposerState = initialState(bundle)
    state = editDraft(toggleComment(state, 0, 1), 0, () => ({ title: 'T' }))
    await createDrafts({
      read: () => state,
      write: (change) => {
        state = change(state)
      },
      create: async () => {
        throw new Error('daemon gone')
      },
      notCreated: 'not created'
    })
    expect(state.drafts[0]!.status).toEqual({ kind: 'failed', step: null, error: 'daemon gone' })
  })
})

describe('focusInCrop', () => {
  test('a pin at its element’s corner, 24 px in; clamped at the view’s edge', () => {
    const view = { width: 1000, height: 800 }
    const wide = focusInCrop({ x: 100, y: 300, width: 800, height: 20 }, [100, 300], view)
    expect(wide.x).toBeCloseTo(24 / 848)
    expect(wide.y).toBeCloseTo(24 / 68)
    expect(focusInCrop({ x: 10, y: 5, width: 100, height: 40 }, [10, 5], view)).toEqual({ x: 10 / 134, y: 5 / 69 })
  })
})
