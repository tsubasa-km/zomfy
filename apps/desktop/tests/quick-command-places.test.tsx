import { afterEach, describe, expect, mock, test } from 'bun:test'
import { HARNESS_METHODS, type QuickCommand, type QuickCommandList, type RepoQuickCommand } from '@zomfy/protocol'
import { renderToStaticMarkup } from 'react-dom/server'

// docs/specs/quick-command-destinations.md: the three places, the dialog's defaults and disabled
// states, and a change of place that moves a quick command (written first, removed after).

/** Requests the lib sends, in order; `fail` makes the matching one throw. */
const sent: { method: string; params: Record<string, unknown> }[] = []
let fail: ((method: string, params: Record<string, unknown>) => boolean) | null = null
const EMPTY_LIST: QuickCommandList = { commands: [] }
const connection = { ...(await import('../src/daemon-connection.ts')) }
mock.module('@/daemon-connection', () => ({
  ...connection,
  harnessRequest: async (method: string, params: Record<string, unknown>) => {
    sent.push({ method, params })
    if (fail?.(method, params)) throw new Error('write failed')
    return EMPTY_LIST
  }
}))

const { defaultPlace, placeOf, repositoryPlaceState, saveQuickCommandAt, splitQuickCommandList } = await import('../src/lib/quick-commands.ts')
const { QuickCommandPlaces } = await import('../src/components/terminal/QuickCommandPlaces.tsx')

afterEach(() => {
  sent.splice(0)
  fail = null
})

const FILE = '/repo/.zomfy/quick-commands.yaml'
const mine: QuickCommand = { id: 'quick-command-1', label: 'Tests', action: 'terminal-command', command: 'bun test', appendEnter: true, scope: { type: 'project', projectId: 'p1' } }
const theirs: RepoQuickCommand = { id: 'Tests', label: 'Tests', action: 'terminal-command', command: 'bun test', appendEnter: true, source: 'repo', file: FILE }
const content = { label: 'Tests', action: 'terminal-command' as const, command: 'bun test', appendEnter: true }
const target = { hostId: 'local', folderId: 'f1', projectId: 'p1' }

describe('places', () => {
  test('a new quick command starts in Me in a project pane and Everywhere in a No project pane', () => {
    expect(defaultPlace('p1')).toBe('me')
    expect(defaultPlace(null)).toBe('everywhere')
  })

  test("a saved quick command opens in its own place", () => {
    expect(placeOf(mine)).toBe('me')
    expect(placeOf({ ...mine, scope: { type: 'global' } })).toBe('everywhere')
    expect(placeOf(theirs)).toBe('repository')
  })

  test('the repository is disabled without a project or outside a git repository, broken when its file cannot be read', () => {
    const error = { file: FILE, message: 'bad' }
    expect(repositoryPlaceState(null, { commands: [], inRepository: true })).toBe('disabled')
    expect(repositoryPlaceState('p1', { commands: [], inRepository: false })).toBe('disabled')
    expect(repositoryPlaceState('p1', { commands: [] })).toBe('disabled')
    expect(repositoryPlaceState('p1', { commands: [], error, inRepository: true })).toBe('broken')
    expect(repositoryPlaceState('p1', { commands: [], inRepository: true })).toBe('ready')
  })

  test('the repository button follows the same listed answer as the menu', () => {
    // The daemon lists a folder's repository commands and, in the same answer, whether it is a repository.
    const listed = (inRepository: boolean): QuickCommandList => ({ commands: [{ ...theirs }], inRepository })
    expect(repositoryPlaceState('p1', splitQuickCommandList(listed(true)).repo)).toBe('ready')
    expect(repositoryPlaceState('p1', splitQuickCommandList(listed(false)).repo)).toBe('disabled')
    expect(splitQuickCommandList(listed(true)).repo.commands).toHaveLength(1)
  })
})

describe('the place buttons', () => {
  const draw = (props: Partial<Parameters<typeof QuickCommandPlaces>[0]>) =>
    renderToStaticMarkup(
      <QuickCommandPlaces
        value="me"
        onChange={() => undefined}
        projectId="p1"
        repository="ready"
        file={FILE}
        fileError={null}
        onOpenFile={() => undefined}
        {...props}
      />
    )
  const button = (html: string, place: string) => html.match(new RegExp(`<button[^>]*data-place="${place}"[^>]*>`))?.[0] ?? ''

  test('three icon buttons, one pressed, and no sentence', () => {
    const html = draw({})
    for (const place of ['everywhere', 'me', 'repository']) expect(button(html, place)).not.toBe('')
    expect(button(html, 'me')).toContain('data-state="on"')
    expect(button(html, 'everywhere')).toContain('data-state="off"')
    expect(html).not.toMatch(/<p[ >]/)
    // The path shows only while the repository is chosen.
    expect(html).not.toContain('data-place-file')
  })

  test('a No project pane: Me and the repository are disabled', () => {
    const html = draw({ value: 'everywhere', projectId: null, repository: 'disabled' })
    expect(button(html, 'me')).toContain('disabled=""')
    expect(button(html, 'repository')).toContain('disabled=""')
    expect(button(html, 'everywhere')).not.toContain('disabled=""')
  })

  test('outside a git repository the repository is disabled', () => {
    const html = draw({ repository: 'disabled' })
    expect(button(html, 'repository')).toContain('disabled=""')
    expect(button(html, 'me')).not.toContain('disabled=""')
  })

  test("a file that cannot be read: the repository button in the error colour, the parser's message under it", () => {
    const html = draw({ value: 'repository', repository: 'broken', fileError: 'bad indentation' })
    expect(button(html, 'repository')).toContain('data-place-state="broken"')
    expect(button(html, 'repository')).toContain('text-destructive')
    expect(button(html, 'repository')).not.toContain('disabled=""')
    expect(html).toContain('bad indentation')
  })

  test("the repository's quick command shows its file's path and a button that opens it", () => {
    const html = draw({ value: 'repository' })
    expect(html).toContain('data-place-file')
    expect(html).toContain(FILE)
    expect(html).toContain('data-place-open-file')
  })
})

describe('changing the place moves the quick command', () => {
  test('Me to Repository: written to the file first, then removed from the own list', async () => {
    await saveQuickCommandAt(target, 'repository', content, mine)
    expect(sent).toEqual([
      { method: HARNESS_METHODS.quickCommandSave, params: { place: 'repo', folderId: 'f1', command: content } },
      { method: HARNESS_METHODS.quickCommandRemove, params: { place: 'own', id: 'quick-command-1' } }
    ])
  })

  test('Repository to Me: saved to the own list under a new id first, then removed from the file', async () => {
    await saveQuickCommandAt(target, 'me', content, theirs)
    expect(sent).toHaveLength(2)
    const [save, remove] = sent
    expect(save!.method).toBe(HARNESS_METHODS.quickCommandSave)
    expect(save!.params).toMatchObject({ place: 'own', command: { ...content, scope: { type: 'project', projectId: 'p1' } } })
    expect((save!.params.command as QuickCommand).id).toStartWith('quick-command-')
    expect(remove).toEqual({ method: HARNESS_METHODS.quickCommandRemove, params: { place: 'repo', folderId: 'f1', id: 'Tests' } })
  })

  test('a failed write removes nothing', async () => {
    fail = (method) => method === HARNESS_METHODS.quickCommandSave
    await expect(saveQuickCommandAt(target, 'repository', content, mine)).rejects.toThrow('write failed')
    expect(sent.map((s) => s.method)).toEqual([HARNESS_METHODS.quickCommandSave])
  })

  test('Me to Everywhere changes the scope of the same entry, removing nothing', async () => {
    await saveQuickCommandAt(target, 'everywhere', content, mine)
    expect(sent).toEqual([
      { method: HARNESS_METHODS.quickCommandSave, params: { place: 'own', command: { ...content, id: 'quick-command-1', scope: { type: 'global' } } } }
    ])
  })

  test("editing a repository's quick command in place keeps its id", async () => {
    await saveQuickCommandAt(target, 'repository', { ...content, label: 'Unit tests' }, theirs)
    expect(sent).toEqual([
      { method: HARNESS_METHODS.quickCommandSave, params: { place: 'repo', folderId: 'f1', command: { ...content, label: 'Unit tests', id: 'Tests' } } }
    ])
  })
})
