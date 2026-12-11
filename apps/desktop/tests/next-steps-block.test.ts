import { describe, expect, test } from 'bun:test'
import { hideNextSteps, hideTurnNextSteps, NEXT_STEPS_HINT, nextStepsLine, splitNextSteps, splitTurnReplies, turnRepliesAsText } from '@zomfy/protocol'

const F = '```'
const block = (yaml: string): string => `${F}next-steps\n${yaml}\n${F}`
/** The steps of a block; null when it cannot be read (then it must still be in the text) or is empty. */
const read = (yaml: string) => splitNextSteps(`Answer.\n\n${block(yaml)}`).nextSteps
const unread = (yaml: string): void => {
  const reply = `Answer.\n\n${block(yaml)}`
  expect(splitNextSteps(reply)).toEqual({ text: reply, nextSteps: null })
}

describe('a good block', () => {
  test('every key', () => {
    const yaml = `you:
  - Try the export
  - text: Install the fix
    run: winget upgrade Zomfy
  - text: Build
    run: |
      cd app
      # both
      if ($ok) {
        bun test
      }

      bun build
    shell: bash
agent:
  - Watch CI
ask: Ship it on Friday?
options: [Ship it, Wait]`
    expect(splitNextSteps(`Answer.\n\n${block(yaml)}\n\n`)).toEqual({
      text: 'Answer.',
      nextSteps: {
        you: [
          { text: 'Try the export' },
          { text: 'Install the fix', command: { shell: 'powershell', code: 'winget upgrade Zomfy' } },
          { text: 'Build', command: { shell: 'bash', code: 'cd app\n# both\nif ($ok) {\n  bun test\n}\n\nbun build' } }
        ],
        agent: ['Watch CI'],
        ask: { text: 'Ship it on Friday?', options: ['Ship it', 'Wait'] }
      }
    })
  })

  test('lists at the margin, flow maps, quotes, and a run before its shell', () => {
    expect(read(`you:\n- "Say \\"hi\\""\n- 'It''s'\n- { text: "a, b", run: "echo 1, 2", shell: cmd }\n- run: |\n    ls\n  shell: sh`)?.you).toEqual([
      { text: 'Say "hi"' },
      { text: "It's" },
      { text: 'a, b', command: { shell: 'cmd', code: 'echo 1, 2' } },
      { text: 'ls', command: { shell: 'sh', code: 'ls' } }
    ])
  })

  test('options as a list, and under the question', () => {
    expect(read('ask: Go?\noptions:\n  - Yes\n  - "No, wait"')?.ask).toEqual({ text: 'Go?', options: ['Yes', 'No, wait'] })
    expect(read('ask:\n  text: Go?\n  options: [Yes, No]')?.ask?.options).toEqual(['Yes', 'No'])
    expect(read('ask: Go?\n  options: [Yes, No]')?.ask?.options).toEqual(['Yes', 'No'])
  })

  test('JSON', () => {
    expect(read('{"you": [{"text": "A", "run": "b \\"c\\""}, "D"],\n "agent": ["E"], "ask": "F?", "options": ["G", "H"]}')).toEqual({
      you: [{ text: 'A', command: { shell: 'powershell', code: 'b "c"' } }, { text: 'D' }],
      agent: ['E'],
      ask: { text: 'F?', options: ['G', 'H'] }
    })
  })

  test('the hint shows one that can be read, in fewer words than the old one', () => {
    const example = /```next-steps[\s\S]*?```/.exec(NEXT_STEPS_HINT)![0]
    expect(splitNextSteps(example).nextSteps).toMatchObject({ you: [{}, { command: {} }], agent: ['Watch CI'], ask: { options: ['Ship it', 'Wait'] } })
    expect(NEXT_STEPS_HINT.length).toBeLessThan(1000)
  })
})

describe('a sloppy block', () => {
  test('one string for a list', () => {
    expect(read('you: Update the app\nagent: Watch CI')).toEqual({ you: [{ text: 'Update the app' }], agent: ['Watch CI'] })
    expect(read('you:\n  text: Update\n  run: x')?.you).toEqual([{ text: 'Update', command: { shell: 'powershell', code: 'x' } }])
    expect(read('ask: Go?\noptions: Ship it / Wait')?.ask?.options).toEqual(['Ship it', 'Wait'])
  })

  test('text YAML would reject or cut', () => {
    expect(read('you:\n  - Note: merge PR #12 first\n  - **Bold** it\n  - `x` を実行\n  - [link](a.ts) を見る\n  - @me & *you*\n  - "Quoted" start\n  - {x} を置換')?.you.map((a) => a.text)).toEqual([
      'Note: merge PR #12 first',
      '**Bold** it',
      '`x` を実行',
      '[link](a.ts) を見る',
      '@me & *you*',
      '"Quoted" start',
      '{x} を置換'
    ])
  })

  test('Japanese punctuation', () => {
    expect(read('you：\n　・アプリを更新する\n　・確認：設定を開く\nask：出荷しますか？\noptions：［はい、いいえ］')).toEqual({
      you: [{ text: 'アプリを更新する' }, { text: '確認：設定を開く' }],
      agent: [],
      ask: { text: '出荷しますか？', options: ['はい', 'いいえ'] }
    })
    expect(read('ask: 出荷？\noptions: [はい、いいえ]')?.ask?.options).toEqual(['はい', 'いいえ'])
  })

  test('tabs, CRLF, other bullets, comments, an indented block', () => {
    expect(splitNextSteps(`A\r\n\r\n${F}next-steps\r\nyou:\r\n\t- B\r\n\t- text: C\r\n\t  run: |\r\n\t\td\r\n\t\te\r\n${F}\r\n`)).toEqual({
      text: 'A',
      nextSteps: { you: [{ text: 'B' }, { text: 'C', command: { shell: 'powershell', code: 'd\ne' } }], agent: [] }
    })
    expect(read('# mine\n  you:\n    # first\n    1. A\n    2. B\n  agent:\n    * C')).toEqual({ you: [{ text: 'A' }, { text: 'B' }], agent: ['C'] })
  })

  test('a command under an unmarked action, wrapped text', () => {
    expect(read('you:\n  - Open the report\n    run: start r.html\n  - A long\n    line')?.you).toEqual([
      { text: 'Open the report', command: { shell: 'powershell', code: 'start r.html' } },
      { text: 'A long line' }
    ])
  })

  test('Windows paths and quoted programs', () => {
    expect(read(`you:\n  - run: "cd C:\\new\\test"\n  - run: "C:\\Program Files\\x.exe" --go\n  - run: cd C:\\a`)?.you.map((a) => a.command?.code)).toEqual([
      'cd C:\\new\\test',
      '"C:\\Program Files\\x.exe" --go',
      'cd C:\\a'
    ])
  })

  test('an unclosed fence at the end', () => {
    expect(splitNextSteps(`A\n${F}next-steps\nyou: B`)).toEqual({ text: 'A', nextSteps: { you: [{ text: 'B' }], agent: [] } })
  })

  test('empty keys, and a block with nothing in it', () => {
    expect(read('you: []\nagent:\n  - B')).toEqual({ you: [], agent: ['B'] })
    expect(splitNextSteps(`A\n\n${block('you:\nagent: none')}`)).toEqual({ text: 'A', nextSteps: null })
    expect(splitNextSteps(`A\n\n${F}next-steps\n${F}`)).toEqual({ text: 'A', nextSteps: null })
  })
})

describe('a block that cannot be read stays in the text', () => {
  test.each([
    'todo:\n  - A',
    'you:\n  - A\nSome prose.',
    'just prose',
    'options: [A, B]',
    'ask: Why?',
    'ask: Which?\noptions: [a, b, c, d, e]',
    'agent:\n  - text: A\n    run: b',
    'you:\n  - { run: a, } b',
    'you:\n  - text: A\n    run: cd a\n      rm b',
    'you:\n  - text: A\n    shell: bash',
    'ask: Go?\noptions: [Yes, N'
  ])('%j', (yaml) => unread(yaml))
})

describe('hostile input', () => {
  test('anchors, aliases, tags and merge keys are only text', () => {
    expect(read('you:\n  - &a A\n  - *a\n  - !!js/function "x"')?.you.map((a) => a.text)).toEqual(['&a A', '*a', '!!js/function "x"'])
    unread('a: &a [x]\nyou: *a')
    unread('<<: {you: [a]}')
  })

  test('prototype keys are unknown keys', () => {
    unread('__proto__:\n  x: 1')
    unread('{"__proto__": ["x"]}')
    unread('constructor: A')
    expect(({} as Record<string, unknown>).x).toBeUndefined()
  })

  test('a huge block is not read, and deep or long ones are quick', () => {
    unread(`you:\n${'  - A\n'.repeat(5000)}`)
    const start = performance.now()
    for (const text of ['['.repeat(15000), '{'.repeat(15000), `you: [${'"'.repeat(15000)}`, `you: ${' '.repeat(15000)}x`, `you:\n  - { text: ${','.repeat(15000)}`]) read(text)
    hideNextSteps(`${'`'.repeat(100_000)}\n`.repeat(3))
    expect(performance.now() - start).toBeLessThan(2000)
  })

  test('a shell that is no shell name is PowerShell', () => {
    expect(read('you:\n  - run: ls\n    shell: "rm -rf /; x"')?.you[0]?.command?.shell).toBe('powershell')
  })
})

describe('where the block counts', () => {
  const B = block('you: A')
  test('only at the very end', () => {
    for (const reply of [`${B}\n\nMore.`, `A ${B}`, `> ${B.replaceAll('\n', '\n> ')}`, `    ${B.replaceAll('\n', '\n    ')}`, `${F}yaml\nyou: A\n${F}`]) {
      expect(splitNextSteps(reply)).toEqual({ text: reply, nextSteps: null })
    }
    expect(splitNextSteps(`${B}\n\nMore.\n\n${block('you: C')}`)).toEqual({ text: `${B}\n\nMore.`, nextSteps: { you: [{ text: 'C' }], agent: [] } })
  })

  test('not inside another fence', () => {
    for (const reply of [`\`\`\`\`md\n${B}\n\`\`\`\``, `~~~\n${B}\n~~~`, `${F}js\nlet a\n${B}`]) expect(splitNextSteps(reply).text).toBe(reply)
  })

  test('tildes, longer fences, and a fence in the command', () => {
    expect(splitNextSteps('A\n~~~~next-steps\nyou: B\n~~~~').nextSteps?.you).toEqual([{ text: 'B' }])
    expect(splitNextSteps(`\`\`\`\`next-steps\nyou:\n  - run: |\n      echo x\n      ${F}\n\`\`\`\``).nextSteps?.you[0]?.command?.code).toBe(`echo x\n${F}`)
  })

  test('a reply that is only the block has no text', () => {
    expect(splitNextSteps(B).text).toBe('')
  })
})

describe('while it streams', () => {
  test('no prefix of a reply shows any of its block', () => {
    const reply = `Answer:\n\n${F}js\nlet a = 1\n${F}\n\n${block('you:\n  - A\nask: B?\noptions: [C, D]')}`
    const at = reply.indexOf(`${F}next-steps`)
    for (let end = at; end <= reply.length; end += 1) expect(hideNextSteps(reply.slice(0, end)).trimEnd()).toBe(reply.slice(0, at).trimEnd())
    // Nothing of the code block before it is held back, but for its opening marks.
    for (let end = reply.indexOf('let'); end < at; end += 1) expect(hideNextSteps(reply.slice(0, end)).trimEnd()).toBe(reply.slice(0, end).trimEnd())
  })

  test('text after the block brings it back', () => {
    const reply = `${block('you: A')}\n\nMore`
    expect(hideNextSteps(reply)).toBe(reply)
  })
})

describe('as plain text', () => {
  test('nextStepsLine leads with the person', () => {
    expect(nextStepsLine(read('you:\n  - text: Release\n    run: bun run release\nagent: Watch CI\nask: Ship?\noptions: [Yes, No]')!)).toBe(
      'for the person: Release (run in powershell: bun run release). asks: Ship? (Yes / No). the agent will next: Watch CI'
    )
    expect(nextStepsLine(read('agent: Watch CI')!)).toBe('nothing for the person. the agent will next: Watch CI')
  })

  test('turnRepliesAsText keeps a reply without a block, and tells the card after the last reply', () => {
    expect(turnRepliesAsText(['A'])).toEqual(['A'])
    expect(turnRepliesAsText([`A\n\n${block('you: B')}`])).toEqual(['A\n\nNext steps: for the person: B'])
    expect(turnRepliesAsText([`A\n\n${block('you: B')}`, 'C'])).toEqual(['A', 'C\n\nNext steps: for the person: B'])
    expect(turnRepliesAsText([block('you: B')])).toEqual(['Next steps: for the person: B'])
    expect(turnRepliesAsText([])).toEqual([])
  })
})

describe('a turn of several replies', () => {
  const B = block('you: B')
  const C = block('ask: Ship?\noptions: [Yes, No]')

  test('a block ending an earlier reply is the card', () => {
    expect(splitTurnReplies([`A\n\n${B}`, 'More.'])).toEqual({ texts: ['A', 'More.'], nextSteps: { you: [{ text: 'B' }], agent: [] } })
  })

  test('the latest block supersedes the earlier ones, which all leave their replies', () => {
    expect(splitTurnReplies([`A\n${B}`, 'Then.', `D\n${C}`, 'E'])).toEqual({
      texts: ['A', 'Then.', 'D', 'E'],
      nextSteps: { you: [], agent: [], ask: { text: 'Ship?', options: ['Yes', 'No'] } }
    })
  })

  test('a block mid-reply stays text and is no card', () => {
    const mid = `${B}\n\nMore.`
    expect(splitTurnReplies([mid, 'E'])).toEqual({ texts: [mid, 'E'], nextSteps: null })
    expect(splitTurnReplies([`A\n${C}`, mid]).nextSteps?.ask?.text).toBe('Ship?')
  })

  test('a later block that cannot be read stays text and supersedes nothing', () => {
    const broken = `X\n${block('what: ever')}`
    expect(splitTurnReplies([`A\n${B}`, broken])).toEqual({ texts: ['A', broken], nextSteps: { you: [{ text: 'B' }], agent: [] } })
  })

  test('a later empty block says nothing comes next', () => {
    expect(splitTurnReplies([`A\n${B}`, `D\n${F}next-steps\n${F}`])).toEqual({ texts: ['A', 'D'], nextSteps: null })
  })

  test('no replies, no card', () => {
    expect(splitTurnReplies([])).toEqual({ texts: [], nextSteps: null })
  })

  test('a running turn hides every ending block, the last one as it streams', () => {
    expect(hideTurnNextSteps([`A\n${B}`, 'Then.', `D\n${F}next-st`])).toEqual(['A', 'Then.', 'D'])
    // A finished earlier reply keeps a block that cannot be read; the streaming last one cannot know yet.
    const broken = `X\n${block('what: ever')}`
    expect(hideTurnNextSteps([broken, broken])).toEqual([broken, 'X'])
    expect(hideTurnNextSteps([])).toEqual([])
  })
})
