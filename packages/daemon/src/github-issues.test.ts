import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import type { GithubIssueCreateParams } from '@zomfy/protocol'
import { ASSET_BRANCH, GithubIssues, buildIssueBody, gitBlobSha, oncePerLogin, osLabel, parseIssueTemplate, type GithubIssueDeps } from './github-issues.ts'
import { HostingCliError, type HostingCliOutput } from './hosting-cli.ts'

const TEMPLATE = `---
name: Feedback from Zomfy
about: Something on screen is wrong.
title: "[UI] "
labels: [feedback, ui]
---

## What happened

## What you expected

## Steps
`

interface FakeRepo {
  pushers: string[]
  parent?: string
  /** Branch name → path → base64 content. */
  branches: Map<string, Map<string, string>>
}

/** gh and the GitHub it talks to, in memory: no process, no network, no account. */
class FakeGh {
  tokens = new Map<string, string>([
    ['owner', 'tok-owner'],
    ['guest', 'tok-guest']
  ])
  active = 'owner'
  repos = new Map<string, FakeRepo>([['tsubasa-km/zomfy', { pushers: ['owner'], branches: new Map([['main', new Map([['.github/ISSUE_TEMPLATE/zomfy-feedback.md', Buffer.from(TEMPLATE).toString('base64')]])]]) }]])
  issues: Array<{ by: string; title: string; body: string; labels: string[] }> = []
  calls: Array<{ args: string[]; env?: Record<string, string> }> = []
  /** A call whose argv contains this text fails once with the message. */
  failOnce: { match: string; message: string } | null = null
  installed = true

  deps(): GithubIssueDeps {
    return { gh: async (args, env) => this.run(args, env), sleep: async () => {}, avatar: async (login) => `data:image/png;base64,${login}` }
  }

  private who(env?: Record<string, string>): string {
    const token = env?.GH_TOKEN
    if (!token) return this.active
    for (const [login, t] of this.tokens) if (t === token) return login
    throw new Error('bad token')
  }

  private ok(stdout: string): HostingCliOutput {
    return { stdout, stderr: '', code: 0 }
  }

  private fail(message: string): HostingCliOutput {
    return { stdout: '', stderr: message, code: 1 }
  }

  async run(args: string[], env?: Record<string, string>): Promise<HostingCliOutput> {
    if (!this.installed) throw new HostingCliError('gh is not installed', 'missing', 'gh')
    this.calls.push({ args, env })
    if (this.failOnce && args.join(' ').includes(this.failOnce.match)) {
      const { message } = this.failOnce
      this.failOnce = null
      return this.fail(message)
    }
    const [command, sub] = args
    if (command === 'auth' && sub === 'status') {
      const hosts = { 'github.com': [...this.tokens.keys()].map((login) => ({ state: 'success', active: login === this.active, host: 'github.com', login })) }
      return this.ok(JSON.stringify({ hosts }))
    }
    if (command === 'auth' && sub === 'token') {
      const login = args[args.indexOf('--user') + 1]!
      const token = this.tokens.get(login)
      return token ? this.ok(`${token}\n`) : this.fail(`no oauth token found for github.com account ${login}`)
    }
    if (command === 'repo' && sub === 'fork') {
      const by = this.who(env)
      this.repos.set(`${by}/zomfy`, { pushers: [by], parent: 'tsubasa-km/zomfy', branches: new Map([['main', new Map()]]) })
      return this.ok('')
    }
    if (command === 'issue' && sub === 'create') {
      const by = this.who(env)
      const title = args[args.indexOf('--title') + 1]!
      const body = readFileSync(args[args.indexOf('--body-file') + 1]!, 'utf8')
      const labels = args.flatMap((a, i) => (a === '--label' ? [args[i + 1]!] : []))
      this.issues.push({ by, title, body, labels })
      return this.ok(`https://github.com/tsubasa-km/zomfy/issues/${this.issues.length + 40}\n`)
    }
    if (command === 'api') return this.api(args.slice(1), this.who(env))
    return this.fail(`unexpected gh ${args.join(' ')}`)
  }

  private api(args: string[], by: string): HostingCliOutput {
    const method = args[0] === '-X' ? args[1]! : 'GET'
    const rest = args[0] === '-X' ? args.slice(2) : args
    const [path] = rest
    const input = rest.includes('--input') ? JSON.parse(readFileSync(rest[rest.indexOf('--input') + 1]!, 'utf8')) : null
    const [route, query] = path!.split('?')
    const match = /^repos\/([^/]+\/[^/]+)(?:\/(.*))?$/.exec(route!)
    const repo = match ? this.repos.get(match[1]!) : undefined
    if (!match || !repo) return this.fail('gh: Not Found (HTTP 404)')
    const tail = match[2] ?? ''
    if (!tail) {
      if (rest.includes('.permissions.push')) return this.ok(repo.pushers.includes(by) ? 'true\n' : 'false\n')
      if (rest.includes('.parent.full_name // ""')) return this.ok(`${repo.parent ?? ''}\n`)
      return this.ok(`${match[1]}\n`)
    }
    const write = method !== 'GET'
    if (write && !repo.pushers.includes(by)) return this.fail('gh: Resource not accessible by integration (HTTP 403)')
    if (tail.startsWith('contents/')) {
      const file = tail.slice('contents/'.length)
      if (method === 'GET') {
        const branch = repo.branches.get(query?.replace('ref=', '') ?? 'main')
        const content = branch?.get(file)
        if (content === undefined) return this.fail('gh: Not Found (HTTP 404)')
        if (rest.includes('.sha')) return this.ok(`${gitBlobSha(Buffer.from(content, 'base64'))}\n`)
        return this.ok(JSON.stringify({ content }))
      }
      const branch = repo.branches.get(input.branch)
      if (!branch) return this.fail('gh: Branch not found (HTTP 404)')
      if (branch.has(file) && input.sha !== gitBlobSha(Buffer.from(branch.get(file)!, 'base64'))) return this.fail('gh: sha does not match (HTTP 409)')
      branch.set(file, input.content)
      return this.ok('sha\n')
    }
    if (tail === `git/ref/heads/${ASSET_BRANCH}`) return repo.branches.has(ASSET_BRANCH) ? this.ok('abc\n') : this.fail('gh: Not Found (HTTP 404)')
    if (tail === 'git/trees') return this.ok('tree1\n')
    if (tail === 'git/commits') {
      expect(input.parents).toEqual([])
      return this.ok('commit1\n')
    }
    if (tail === 'git/refs') {
      repo.branches.set(input.ref.replace('refs/heads/', ''), new Map([['README.md', '']]))
      return this.ok(`${input.ref}\n`)
    }
    return this.fail(`unexpected api ${method} ${path}`)
  }
}

const png = (text: string) => Buffer.from(`PNG-${text}`).toString('base64')

function params(account: string, overrides: Partial<GithubIssueCreateParams> = {}): GithubIssueCreateParams {
  return {
    account,
    title: 'Dot sits too low',
    sections: [
      { heading: 'What happened', text: 'The dot is low.' },
      { heading: 'What you expected', text: '' },
      { heading: 'Steps', text: '' }
    ],
    comments: [
      { number: 1, text: 'This dot', pngBase64: png('1') },
      { number: 3, text: 'And this row', pngBase64: png('3') }
    ],
    environment: [
      { label: 'Zomfy', value: '0.2.80' },
      { label: 'OS', value: 'Windows 11' }
    ],
    bundle: { id: '2026-12-07T09-30-12-345Z', date: '2026-12-07' },
    ...overrides
  }
}

describe('parseIssueTemplate', () => {
  test('reads the title prefix, the labels and the sections', () => {
    expect(parseIssueTemplate(TEMPLATE)).toEqual({ titlePrefix: '[UI] ', labels: ['feedback', 'ui'], sections: ['What happened', 'What you expected', 'Steps'] })
  })

  test('reads an empty template header and a YAML list of labels', () => {
    expect(parseIssueTemplate('---\ntitle: ""\nlabels: []\n---\n\n## A\n').labels).toEqual([])
    expect(parseIssueTemplate('---\nlabels:\n  - bug\n  - "ui"\n---\n## A\n')).toEqual({ titlePrefix: '', labels: ['bug', 'ui'], sections: ['A'] })
  })
})

describe('buildIssueBody', () => {
  test('the sections, then each comment with its image, then the environment', () => {
    const body = buildIssueBody(
      [{ heading: 'What happened', text: 'It broke.' }, { heading: 'Steps', text: '' }],
      [
        { number: 2, text: 'Here', imageUrl: 'https://raw.githubusercontent.com/o/r/issue-assets/a/2.png' },
        { number: 4, text: 'No image', imageUrl: null }
      ],
      [{ label: 'OS', value: 'Windows' }]
    )
    expect(body).toBe(
      '## What happened\n\nIt broke.\n\n## Steps\n\n## Screenshots and comments\n\n### 2\n\n![2](https://raw.githubusercontent.com/o/r/issue-assets/a/2.png)\n\nHere\n\n### 4\n\nNo image\n\n## Environment\n\n- **OS**: Windows\n'
    )
  })
})

describe('GithubIssues', () => {
  test('lists the github.com accounts with avatars, and gh missing as its own state', async () => {
    const gh = new FakeGh()
    const issues = new GithubIssues(gh.deps())
    expect(await issues.accounts()).toEqual({
      cli: 'ok',
      accounts: [
        { login: 'owner', avatarUrl: 'data:image/png;base64,owner', active: true },
        { login: 'guest', avatarUrl: 'data:image/png;base64,guest', active: false }
      ]
    })
    gh.installed = false
    expect(await new GithubIssues(gh.deps()).accounts()).toEqual({ cli: 'missing', accounts: [] })
  })

  test('reads the template as the picked account', async () => {
    const gh = new FakeGh()
    const template = await new GithubIssues(gh.deps()).template('guest')
    expect(template?.sections).toEqual(['What happened', 'What you expected', 'Steps'])
    expect(gh.calls.at(-1)?.env).toEqual({ GH_TOKEN: 'tok-guest' })
  })

  test('the owner: images on the repository’s own branch, made with no parent; the issue with the template', async () => {
    const gh = new FakeGh()
    const result = await new GithubIssues(gh.deps()).create(params('owner'))
    expect(result.steps.map((s) => s.ok)).toEqual([true, true, true, true, true])
    expect(result.issue).toEqual({ number: 41, url: 'https://github.com/tsubasa-km/zomfy/issues/41' })
    const assets = gh.repos.get('tsubasa-km/zomfy')!.branches.get(ASSET_BRANCH)!
    expect(assets.get('2026-12-07/2026-12-07T09-30-12-345Z/1.png')).toBe(png('1'))
    expect(assets.get('2026-12-07/2026-12-07T09-30-12-345Z/3.png')).toBe(png('3'))
    const [issue] = gh.issues
    expect(issue!.title).toBe('[UI] Dot sits too low')
    expect(issue!.labels).toEqual(['feedback', 'ui'])
    expect(issue!.body).toContain('![1](https://raw.githubusercontent.com/tsubasa-km/zomfy/issue-assets/2026-12-07/2026-12-07T09-30-12-345Z/1.png)')
    expect(issue!.body).toContain('## What happened\n\nThe dot is low.')
    expect(issue!.body).toContain('- **Zomfy**: 0.2.80')
  })

  test('an account without push access: its fork is made, and the images go there', async () => {
    const gh = new FakeGh()
    const result = await new GithubIssues(gh.deps()).create(params('guest'))
    expect(result.issue?.number).toBe(41)
    expect(gh.calls.filter((c) => c.args[0] === 'repo' && c.args[1] === 'fork')).toHaveLength(1)
    expect(gh.repos.get('guest/zomfy')!.branches.get(ASSET_BRANCH)!.has('2026-12-07/2026-12-07T09-30-12-345Z/1.png')).toBe(true)
    expect(gh.repos.get('tsubasa-km/zomfy')!.branches.has(ASSET_BRANCH)).toBe(false)
    expect(gh.issues[0]!.by).toBe('guest')
    expect(gh.issues[0]!.body).toContain('https://raw.githubusercontent.com/guest/zomfy/issue-assets/')
  })

  test('an existing fork is used, not made again', async () => {
    const gh = new FakeGh()
    gh.repos.set('guest/zomfy', { pushers: ['guest'], parent: 'tsubasa-km/zomfy', branches: new Map([['main', new Map()]]) })
    await new GithubIssues(gh.deps()).create(params('guest'))
    expect(gh.calls.some((c) => c.args[0] === 'repo')).toBe(false)
  })

  test('every call acts as the picked account; gh’s active account is never switched', async () => {
    const gh = new FakeGh()
    await new GithubIssues(gh.deps()).create(params('guest'))
    expect(gh.active).toBe('owner')
    expect(gh.calls.some((c) => c.args[0] === 'auth' && c.args[1] === 'switch')).toBe(false)
    const acting = gh.calls.filter((c) => c.args[0] !== 'auth')
    expect(acting.every((c) => c.env?.GH_TOKEN === 'tok-guest')).toBe(true)
  })

  test('a failure names its step; a retry does not upload the same image or make the fork twice', async () => {
    const gh = new FakeGh()
    const issues = new GithubIssues(gh.deps())
    gh.failOnce = { match: 'issue create', message: 'could not add label: ui not found' }
    const failed = await issues.create(params('guest'))
    expect(failed.issue).toBeUndefined()
    expect(failed.steps.at(-1)).toEqual({ step: 'issue', ok: false, error: 'could not add label: ui not found' })
    const puts = () => gh.calls.filter((c) => c.args.includes('PUT')).length
    expect(puts()).toBe(2)
    const retried = await issues.create(params('guest'))
    expect(retried.issue?.number).toBe(41)
    expect(puts()).toBe(2)
    expect(gh.calls.filter((c) => c.args[0] === 'repo')).toHaveLength(1)
    expect(gh.issues).toHaveLength(1)
  })

  test('a changed image at the same path is replaced', async () => {
    const gh = new FakeGh()
    const issues = new GithubIssues(gh.deps())
    await issues.create(params('owner'))
    await issues.create(params('owner', { comments: [{ number: 1, text: 'Whole view now', pngBase64: png('1-view') }] }))
    expect(gh.repos.get('tsubasa-km/zomfy')!.branches.get(ASSET_BRANCH)!.get('2026-12-07/2026-12-07T09-30-12-345Z/1.png')).toBe(png('1-view'))
  })

  test('an image step failure stops before the issue', async () => {
    const gh = new FakeGh()
    gh.failOnce = { match: 'PUT', message: 'gh: Server Error (HTTP 502)' }
    const result = await new GithubIssues(gh.deps()).create(params('owner'))
    expect(result.steps.map((s) => `${s.step}:${s.ok}`)).toEqual(['account:true', 'target:true', 'branch:true', 'images:false'])
    expect(gh.issues).toHaveLength(0)
  })

  test('a signed-out account fails at its first step', async () => {
    const gh = new FakeGh()
    const result = await new GithubIssues(gh.deps()).create(params('nobody'))
    expect(result.steps).toHaveLength(1)
    expect(result.steps[0]!.step).toBe('account')
    expect(result.steps[0]!.ok).toBe(false)
  })

  test('without images no branch is touched', async () => {
    const gh = new FakeGh()
    const result = await new GithubIssues(gh.deps()).create(params('owner', { comments: [{ number: 2, text: 'Words only', pngBase64: null }] }))
    expect(result.steps.map((s) => s.step)).toEqual(['account', 'issue'])
    expect(gh.issues[0]!.body).toContain('### 2\n\nWords only')
  })
})

describe('oncePerLogin', () => {
  test('a login gh lists twice (GH_TOKEN and the keyring) is shown once, active when either entry is', () => {
    expect(
      oncePerLogin([
        { login: 'owner', active: false },
        { login: 'guest', active: false },
        { login: 'owner', active: true }
      ])
    ).toEqual([
      { login: 'owner', active: true },
      { login: 'guest', active: false }
    ])
  })

  test('accounts lists the doubled login once', async () => {
    const gh = new FakeGh()
    const run = gh.run.bind(gh)
    gh.run = async (args, env) => {
      if (args[0] === 'auth' && args[1] === 'status') {
        const entry = (active: boolean) => ({ state: 'success', active, host: 'github.com', login: 'owner' })
        return { stdout: JSON.stringify({ hosts: { 'github.com': [entry(true), entry(true)] } }), stderr: '', code: 0 }
      }
      return run(args, env)
    }
    expect((await new GithubIssues(gh.deps()).accounts()).accounts.map((a) => a.login)).toEqual(['owner'])
  })
})

describe('osLabel', () => {
  test('names Windows 11 from its build, and falls back to the kernel elsewhere', () => {
    expect(osLabel('win32', '10.0.26200', null)).toBe('Windows 11 (10.0.26200)')
    expect(osLabel('win32', '10.0.19045', null)).toBe('Windows 10 (10.0.19045)')
    expect(osLabel('darwin', '24.1.0', '15.1')).toBe('macOS 15.1')
    expect(osLabel('linux', '6.8.0', 'Ubuntu 24.04 LTS')).toBe('Ubuntu 24.04 LTS')
    expect(osLabel('linux', '6.8.0', null)).toBe('linux 6.8.0')
  })
})
