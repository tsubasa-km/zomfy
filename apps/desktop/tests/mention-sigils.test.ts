import { describe, expect, test } from 'bun:test'
import { mentionLink, parseMentionLinks, runMention, type ChatMcpServer, type ChatCommand } from '@zomfy/protocol'
import { fileMentionText, parseChatMentions, worktreeMentionText } from '../src/lib/chat-mentions.ts'
import {
  composerAutocompleteQuery,
  matchAbilityMentions,
  matchPathMentions,
  matchZomfyMentions,
  type MentionOption,
  type ZomfySources
} from '../src/components/native-chat/composer-menu-items.ts'
import { mentionTextOf } from '../src/components/native-chat/mention-insert.ts'

// docs/specs/mention-sigils.md

describe('the canonical mention link', () => {
  test('carries its kind, an encoded ref and an escaped label', () => {
    expect(mentionLink('file', 'src/my file (1).ts', 'my file (1).ts')).toBe('[my file (1).ts](zomfy://file/src/my%20file%20%281%29.ts)')
    expect(mentionLink('thread', 'abc-1', 'Fix [x] \\ y')).toBe('[Fix \\[x\\] \\\\ y](zomfy://thread/abc-1)')
    expect(runMention('Lane D', 'r1')).toBe('[Lane D](zomfy://run/r1)')
  })

  test('reads back with its kind, ref and label', () => {
    const text = `see ${mentionLink('thread', 'abc-1', 'Fix [x] \\ y')} and ${mentionLink('branch', 'feat/a b', 'feat/a b')}, not [web](https://x.y) or [x](zomfy://nope/1)`
    expect(parseMentionLinks(text).map((m) => [m.kind, m.ref, m.label])).toEqual([
      ['thread', 'abc-1', 'Fix [x] \\ y'],
      ['branch', 'feat/a b', 'feat/a b']
    ])
  })

  test('draws as chips in a draft, the person’s bubble and an agent’s reply', () => {
    const text = `${fileMentionText('src\\app.ts')}in ${worktreeMentionText('feat-x', 'ws-1')}and ${fileMentionText('docs/', true)}`
    for (const options of [{}, { sent: true }, { sent: true, agent: true }]) {
      expect(parseChatMentions(text, options).map((m) => [m.kind, m.label])).toEqual([
        ['file', 'app.ts'],
        ['worktree', 'feat-x'],
        ['folder', 'docs']
      ])
    }
  })
})

describe('which sigil opens which menu', () => {
  const at = (text: string) => composerAutocompleteQuery(text, text.length)

  test('/ at the start, @ files, $ abilities, # Zomfy things', () => {
    expect(at('/rev')?.mode).toBe('slash')
    expect(at('see @src')).toMatchObject({ mode: 'file', query: 'src' })
    expect(at('use $code')).toMatchObject({ mode: 'ability', query: 'code', start: 4 })
    expect(at('$')).toMatchObject({ mode: 'ability', query: '' })
    expect(at('about #lane')).toMatchObject({ mode: 'zomfy', query: 'lane' })
  })

  test('money and environment variables do not open the $ menu', () => {
    expect(at('costs $5')).toBeNull()
    expect(at('echo $PATH')).toBeNull()
    expect(at('a$b')).toBeNull()
  })
})

describe('the menus', () => {
  const skill = (name: string): ChatCommand => ({ name, description: '', argumentHint: '', kind: 'skill' })
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the fields the menu reads.
  const server = { name: 'github', status: 'connected' } as ChatMcpServer
  const key = (rows: MentionOption[]) => rows.map((r) => mentionTextOf(r, null).trim())

  test('@ lists files and folders, a folder whose name matches first', () => {
    expect(matchPathMentions(['src/lane.ts', 'docs/specs/a.md'], 'spe').map((r) => [r.kind, 'path' in r ? r.path : ''])).toEqual([
      ['folder', 'docs/specs'],
      ['file', 'docs/specs/a.md']
    ])
    expect(matchPathMentions(['src/lane.ts'], 'src').map((r) => r.kind)).toEqual(['folder', 'file'])
  })

  test('$ lists skills, then connectors', () => {
    expect(key(matchAbilityMentions([skill('code-review')], [server], ''))).toEqual([
      '[code-review](zomfy://skill/code-review)',
      '[github](zomfy://mcp/github)'
    ])
    expect(key(matchAbilityMentions([skill('code-review')], [server], 'git'))).toEqual(['[github](zomfy://mcp/github)'])
  })

  test('# lists threads, runs live first, workflows, worktrees, branches and projects', () => {
    const sources: ZomfySources = {
      threads: [{ id: 't1', title: 'Lane fix', place: 'main' }],
      runs: [
        { id: 'old', workflowName: 'Lane D', status: 'done', step: null, createdAt: 3 },
        { id: 'live', workflowName: 'Lane D', status: 'waiting', step: 'Ask', createdAt: 1 }
      ],
      workflows: [{ id: 'wf', name: 'Lane D' }],
      worktrees: [{ id: 'ws', name: 'lane-d', branch: 'feat/lane-d' }],
      branches: [{ name: 'feat/lane-d', worktree: 'lane-d' }, { name: 'main', worktree: null }],
      projects: [{ name: 'lambda migration' }]
    }
    expect(matchZomfyMentions(sources, '').map((r) => r.kind)).toEqual(['thread', 'run', 'run', 'workflow', 'worktree', 'branch', 'branch', 'project'])
    expect(key(matchZomfyMentions(sources, 'lane'))).toEqual([
      '[Lane fix](zomfy://thread/t1)',
      '[Lane D](zomfy://run/live)',
      '[Lane D](zomfy://run/old)',
      '[Lane D](zomfy://workflow/wf)',
      '[lane-d](zomfy://worktree/ws)',
      '[feat/lane-d](zomfy://branch/feat/lane-d)'
    ])
  })
})
