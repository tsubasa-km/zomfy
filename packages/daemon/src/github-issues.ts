import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, release, tmpdir } from 'node:os'
import { join } from 'node:path'
import type {
  GithubIssueAccounts,
  GithubIssueCreateParams,
  GithubIssueCreateResult,
  GithubIssueSection,
  GithubIssueStep,
  GithubIssueSystem,
  GithubIssueTemplate,
  GithubIssueEnvironmentLine
} from '@zomfy/protocol'
import { hostingEnv, parseGhAuthStatusJson, parseGhAuthStatusText } from './hosting-accounts.ts'
import { TtlCache } from './hosting-cache.ts'
import { HostingCliError, runHostingCliOutput, type HostingCliOutput } from './hosting-cli.ts'

// Feedback becomes GitHub issues (docs/specs/feedback-to-issues.md). Every gh call acts as the
// picked account through GH_TOKEN; gh's active account is never switched. Images go to the
// `issue-assets` branch of Zomfy's repository, or of the account's fork when it cannot push there.

export const ISSUE_REPO = 'tsubasa-km/zomfy'
export const ASSET_BRANCH = 'issue-assets'
export const TEMPLATE_PATH = '.github/ISSUE_TEMPLATE/zomfy-feedback.md'
const HOST = 'github.com'

export interface GithubIssueDeps {
  /** gh with its output whatever the exit code; throws a 'missing' HostingCliError when gh is not installed. */
  gh(args: string[], env?: Record<string, string>): Promise<HostingCliOutput>
  sleep(ms: number): Promise<void>
  /** The account's avatar as a data: URL; empty when it cannot be fetched. */
  avatar(login: string): Promise<string>
}

const defaultDeps: GithubIssueDeps = {
  gh: (args, env) => runHostingCliOutput('gh', homedir(), args, { timeoutMs: 60_000, env }),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  avatar: async (login) => {
    try {
      const response = await fetch(`https://avatars.githubusercontent.com/${login}?s=64`, { signal: AbortSignal.timeout(10_000) })
      if (!response.ok) return ''
      const type = response.headers.get('content-type') ?? 'image/png'
      return `data:${type};base64,${Buffer.from(await response.arrayBuffer()).toString('base64')}`
    } catch {
      return ''
    }
  }
}

const LOGIN = /^[A-Za-z0-9][A-Za-z0-9-]*$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const BUNDLE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

class StepError extends Error {}
class NotFound extends Error {}

// --- pure parts ---------------------------------------------------------------------------------

/** The front matter's title and labels and the `##` sections of an issue template. */
export function parseIssueTemplate(text: string): GithubIssueTemplate {
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  let titlePrefix = ''
  let labels: string[] = []
  let start = 0
  if (lines[0]?.trim() === '---') {
    const end = lines.indexOf('---', 1)
    if (end > 0) {
      start = end + 1
      for (let i = 1; i < end; i++) {
        const match = /^(\w+):\s*(.*)$/.exec(lines[i]!)
        if (!match) continue
        const [, key, raw] = match
        if (key === 'title') titlePrefix = unquote(raw!)
        if (key === 'labels') labels = parseLabels(raw!, lines.slice(i + 1, end))
      }
    }
  }
  const sections = lines
    .slice(start)
    .map((line) => /^##\s+(.+?)\s*$/.exec(line)?.[1])
    .filter((heading): heading is string => !!heading)
  return { titlePrefix, labels, sections }
}

function unquote(value: string): string {
  const trimmed = value.trim()
  return /^(["']).*\1$/.test(trimmed) ? trimmed.slice(1, -1) : trimmed
}

/** `labels: [a, "b"]`, `labels: a, b`, or a YAML list on the lines below. */
function parseLabels(raw: string, following: string[]): string[] {
  const value = raw.trim()
  if (value.startsWith('[')) return value.replace(/^\[|\]$/g, '').split(',').map(unquote).filter(Boolean)
  if (value) return value.split(',').map(unquote).filter(Boolean)
  const items: string[] = []
  for (const line of following) {
    const item = /^\s*-\s+(.+)$/.exec(line)
    if (!item) break
    items.push(unquote(item[1]!))
  }
  return items
}

/** Where a comment's image lives on the assets branch. */
export function assetPath(bundle: { id: string; date: string }, comment: number): string {
  if (!DATE.test(bundle.date) || !BUNDLE_ID.test(bundle.id) || !Number.isInteger(comment) || comment < 1) {
    throw new StepError(`Not an image path: ${bundle.date}/${bundle.id}/${comment}.png`)
  }
  return `${bundle.date}/${bundle.id}/${comment}.png`
}

export function rawUrl(repo: string, path: string): string {
  return `https://raw.githubusercontent.com/${repo}/${ASSET_BRANCH}/${path}`
}

/** The id git gives a file's content, which the contents API reports as `sha`. */
export function gitBlobSha(bytes: Uint8Array): string {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
}

/** The issue body: the template's sections as written, then the two generated ones. */
export function buildIssueBody(
  sections: GithubIssueSection[],
  comments: Array<{ number: number; text: string; imageUrl: string | null }>,
  environment: GithubIssueEnvironmentLine[]
): string {
  const parts: string[] = []
  for (const section of sections) parts.push(`## ${section.heading}`, '', section.text.trim(), '')
  parts.push('## Screenshots and comments', '')
  for (const comment of comments) {
    parts.push(`### ${comment.number}`, '')
    if (comment.imageUrl) parts.push(`![${comment.number}](${comment.imageUrl})`, '')
    if (comment.text.trim()) parts.push(comment.text.trim(), '')
  }
  parts.push('## Environment', '')
  for (const line of environment) parts.push(`- **${line.label}**: ${line.value.replace(/\s*\n\s*/g, ' ')}`)
  return `${parts.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`
}

/**
 * gh lists a login once per place it holds a token (GH_TOKEN in the environment and the keyring,
 * say); the composer shows each login once, active when any of its entries is.
 */
export function oncePerLogin<A extends { login: string; active: boolean }>(accounts: A[]): A[] {
  const byLogin = new Map<string, A>()
  for (const account of accounts) {
    const seen = byLogin.get(account.login)
    byLogin.set(account.login, seen ? { ...seen, active: seen.active || account.active } : account)
  }
  return [...byLogin.values()]
}

/** The OS as a person names it: Windows 11 from build 22000 on, though its kernel still says 10.0. */
export function osLabel(platform: string, kernel: string, distro: string | null): string {
  if (platform === 'win32') {
    const build = Number(kernel.split('.')[2] ?? 0)
    return `Windows ${build >= 22000 ? '11' : '10'} (${kernel})`
  }
  if (platform === 'darwin') return distro ? `macOS ${distro}` : `macOS (Darwin ${kernel})`
  return distro ?? `${platform} ${kernel}`
}

/** macOS's product version, or a Linux distribution's name; null when neither is found. */
async function distroName(platform: string): Promise<string | null> {
  if (platform === 'darwin') {
    const proc = Bun.spawn(['sw_vers', '-productVersion'], { stdout: 'pipe', stderr: 'ignore' })
    const text = (await new Response(proc.stdout).text()).trim()
    return (await proc.exited) === 0 && text ? text : null
  }
  if (platform === 'win32') return null
  const osRelease = await readFile('/etc/os-release', 'utf8').catch(() => '')
  return /^PRETTY_NAME="?([^"\r\n]+)"?$/m.exec(osRelease)?.[1] ?? null
}

// --- gh -----------------------------------------------------------------------------------------

export class GithubIssues {
  private readonly accountsCache = new TtlCache<GithubIssueAccounts>(30_000)
  /** Where each login's images go, once found: no second fork or permission check per session. */
  private readonly targets = new Map<string, string>()

  constructor(private readonly deps: GithubIssueDeps = defaultDeps) {}

  accounts(force = false): Promise<GithubIssueAccounts> {
    return this.accountsCache.get('all', () => this.loadAccounts(), force)
  }

  private async loadAccounts(): Promise<GithubIssueAccounts> {
    try {
      const json = await this.deps.gh(['auth', 'status', '--json', 'hosts'])
      const parsed = parseGhAuthStatusJson(json.stdout) ?? (await this.statusText())
      const signedIn = oncePerLogin(parsed.filter((a) => a.host === HOST && !a.problem && LOGIN.test(a.login)))
      const accounts = await Promise.all(signedIn.map(async (a) => ({ login: a.login, avatarUrl: await this.deps.avatar(a.login), active: a.active })))
      return { cli: 'ok', accounts }
    } catch (error) {
      if (error instanceof HostingCliError && error.kind === 'missing') return { cli: 'missing', accounts: [] }
      throw error
    }
  }

  /** gh older than `auth status --json` prints the accounts as text, on stderr. */
  private async statusText() {
    const plain = await this.deps.gh(['auth', 'status'])
    return parseGhAuthStatusText(`${plain.stdout}\n${plain.stderr}`)
  }

  /** This daemon's computer for the Environment section. */
  async system(): Promise<GithubIssueSystem> {
    const os = osLabel(process.platform, release(), await distroName(process.platform).catch(() => null))
    const distro = process.env.WSL_DISTRO_NAME
    return { os, host: distro ? `wsl:${distro}` : 'local' }
  }

  async template(login: string): Promise<GithubIssueTemplate | null> {
    const env = await this.env(login)
    try {
      const file = await this.api(env, [`repos/${ISSUE_REPO}/contents/${TEMPLATE_PATH}`])
      const { content } = JSON.parse(file) as { content?: string }
      return parseIssueTemplate(Buffer.from(content ?? '', 'base64').toString('utf8'))
    } catch (error) {
      if (error instanceof NotFound) return null
      throw error
    }
  }

  async create(params: GithubIssueCreateParams): Promise<GithubIssueCreateResult> {
    const steps: GithubIssueCreateResult['steps'] = []
    const run = async <T>(step: GithubIssueStep, work: () => Promise<T>): Promise<T> => {
      try {
        const value = await work()
        steps.push({ step, ok: true })
        return value
      } catch (error) {
        steps.push({ step, ok: false, error: error instanceof Error ? error.message : String(error) })
        throw new StepError()
      }
    }
    try {
      const env = await run('account', () => this.env(params.account))
      const images = params.comments.filter((c) => c.pngBase64)
      const urls = new Map<number, string>()
      if (images.length > 0) {
        const repo = await run('target', () => this.imageTarget(params.account, env))
        await run('branch', () => this.ensureAssetBranch(repo, env))
        await run('images', async () => {
          for (const comment of images) {
            const path = assetPath(params.bundle, comment.number)
            await this.putImage(repo, path, comment.pngBase64!, env)
            urls.set(comment.number, rawUrl(repo, path))
          }
        })
      }
      const issue = await run('issue', () => this.createIssue(params, urls, env))
      return { steps, issue }
    } catch (error) {
      if (error instanceof StepError) return { steps }
      throw error
    }
  }

  private async env(login: string): Promise<Record<string, string>> {
    if (!LOGIN.test(login)) throw new Error(`${login} is not a GitHub login`)
    const out = await this.deps.gh(['auth', 'token', '--hostname', HOST, '--user', login])
    const token = out.code === 0 ? out.stdout.trim() : ''
    if (!token) throw new Error(`gh has no token for ${login}. Run \`gh auth login\` to sign in again.`)
    return hostingEnv({ provider: 'github', host: HOST, login }, token)
  }

  /** `gh api`, its stdout; NotFound for a 404, an Error with gh's message for anything else. */
  private async api(env: Record<string, string>, args: string[], body?: unknown): Promise<string> {
    if (body === undefined) return this.apiCall(env, args)
    // A body as a file: base64 images would pass Windows' command-line limit as fields.
    const dir = await mkdtemp(join(tmpdir(), 'zomfy-issue-'))
    try {
      const file = join(dir, 'body.json')
      await writeFile(file, JSON.stringify(body))
      return await this.apiCall(env, [...args, '--input', file])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  private async apiCall(env: Record<string, string>, args: string[]): Promise<string> {
    const out = await this.deps.gh(['api', ...args], env)
    if (out.code === 0) return out.stdout
    const message = out.stderr.trim() || out.stdout.trim() || `gh api ${args[0]} exited with ${out.code}`
    if (/HTTP 404/.test(message)) throw new NotFound(message)
    throw new Error(message)
  }

  /** Zomfy's repository when the account can push there, else its fork, made when missing. */
  private async imageTarget(login: string, env: Record<string, string>): Promise<string> {
    const known = this.targets.get(login)
    if (known) return known
    const canPush = (await this.api(env, [`repos/${ISSUE_REPO}`, '--jq', '.permissions.push'])).trim() === 'true'
    const repo = canPush ? ISSUE_REPO : await this.fork(login, env)
    this.targets.set(login, repo)
    return repo
  }

  private async fork(login: string, env: Record<string, string>): Promise<string> {
    const name = ISSUE_REPO.split('/')[1]!
    const fork = `${login}/${name}`
    const parent = await this.api(env, [`repos/${fork}`, '--jq', '.parent.full_name // ""']).then(
      (text) => text.trim(),
      (error) => {
        if (error instanceof NotFound) return null
        throw error
      }
    )
    if (parent === ISSUE_REPO) return fork
    if (parent !== null) throw new Error(`${fork} exists and is not a fork of ${ISSUE_REPO}`)
    const made = await this.deps.gh(['repo', 'fork', ISSUE_REPO, '--clone=false', '--remote=false'], env)
    if (made.code !== 0) throw new Error(made.stderr.trim() || `gh repo fork exited with ${made.code}`)
    // GitHub makes a fork in the background; its API answers once it is there.
    for (let attempt = 0; attempt < 30; attempt++) {
      try {
        await this.api(env, [`repos/${fork}`, '--jq', '.full_name'])
        return fork
      } catch (error) {
        if (!(error instanceof NotFound)) throw error
        await this.deps.sleep(2_000)
      }
    }
    throw new Error(`The fork ${fork} did not appear on GitHub`)
  }

  /** The branch for images: no parent, made with one README when missing. */
  private async ensureAssetBranch(repo: string, env: Record<string, string>): Promise<void> {
    try {
      await this.api(env, [`repos/${repo}/git/ref/heads/${ASSET_BRANCH}`, '--jq', '.object.sha'])
      return
    } catch (error) {
      if (!(error instanceof NotFound)) throw error
    }
    const readme = 'Images for issues made with Zomfy\'s feedback tool. Nothing is ever merged from this branch.\n'
    const tree = await this.api(env, ['-X', 'POST', `repos/${repo}/git/trees`, '--jq', '.sha'], {
      tree: [{ path: 'README.md', mode: '100644', type: 'blob', content: readme }]
    })
    const commit = await this.api(env, ['-X', 'POST', `repos/${repo}/git/commits`, '--jq', '.sha'], {
      message: 'Images for issues',
      tree: tree.trim(),
      parents: []
    })
    try {
      await this.api(env, ['-X', 'POST', `repos/${repo}/git/refs`, '--jq', '.ref'], { ref: `refs/heads/${ASSET_BRANCH}`, sha: commit.trim() })
    } catch (error) {
      // Made meanwhile by another Create: the branch is there, which is all this step needs.
      if (!(error instanceof Error && /Reference already exists/i.test(error.message))) throw error
    }
  }

  /** Puts the image at its path unless the same bytes are there already; other bytes there are replaced. */
  private async putImage(repo: string, path: string, pngBase64: string, env: Record<string, string>): Promise<void> {
    const bytes = Buffer.from(pngBase64, 'base64')
    const wanted = gitBlobSha(bytes)
    const existing = await this.api(env, [`repos/${repo}/contents/${path}?ref=${ASSET_BRANCH}`, '--jq', '.sha']).then(
      (text) => text.trim(),
      (error) => {
        if (error instanceof NotFound) return null
        throw error
      }
    )
    if (existing === wanted) return
    await this.api(env, ['-X', 'PUT', `repos/${repo}/contents/${path}`, '--jq', '.content.sha'], {
      message: `Image ${path}`,
      content: bytes.toString('base64'),
      branch: ASSET_BRANCH,
      ...(existing ? { sha: existing } : {})
    })
  }

  private async createIssue(params: GithubIssueCreateParams, urls: Map<number, string>, env: Record<string, string>): Promise<{ number: number; url: string }> {
    const title = params.title.trim()
    if (!title) throw new Error('The issue has no title')
    const template = await this.template(params.account).catch(() => null)
    const body = buildIssueBody(
      params.sections,
      params.comments.map((c) => ({ number: c.number, text: c.text, imageUrl: urls.get(c.number) ?? null })),
      params.environment
    )
    const dir = await mkdtemp(join(tmpdir(), 'zomfy-issue-'))
    try {
      const file = join(dir, 'body.md')
      await writeFile(file, body)
      const labels = (template?.labels ?? []).flatMap((label) => ['--label', label])
      const out = await this.deps.gh(['issue', 'create', '-R', ISSUE_REPO, '--title', `${template?.titlePrefix ?? ''}${title}`, '--body-file', file, ...labels], env)
      if (out.code !== 0) throw new Error(out.stderr.trim() || `gh issue create exited with ${out.code}`)
      const url = out.stdout.trim().split(/\s+/).find((word) => /\/issues\/\d+$/.test(word))
      if (!url) throw new Error(`gh issue create printed no issue link: ${out.stdout.trim().slice(0, 200)}`)
      return { number: Number(/\/issues\/(\d+)$/.exec(url)![1]), url }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
}

let shared: GithubIssues | null = null

/** The daemon's one issue service. */
export function githubIssues(): GithubIssues {
  shared ??= new GithubIssues()
  return shared
}
