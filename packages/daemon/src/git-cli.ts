import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { log } from './log.ts'

export class GitError extends Error {
  constructor(
    message: string,
    readonly stderr: string
  ) {
    super(message)
  }
}

export interface GitRunOptions {
  /** For probes whose failure is an answer, not an error. */
  quiet?: boolean
  /** Kills git after this long; a stalled network operation must not hang the panel. */
  timeoutMs?: number
  /** Laid over the daemon's environment (a project account's GITLAB_TOKEN for its credential helper). */
  env?: Record<string, string>
}

/** Runs the host's git. stdout is returned trimmed of the trailing newline. */
export async function git(cwd: string, args: string[], options: GitRunOptions = {}): Promise<string> {
  const proc = Bun.spawn(['git', ...args], {
    cwd,
    stdout: 'pipe',
    stderr: 'pipe',
    windowsHide: true,
    // A credential or editor prompt would hang a daemon nobody is watching.
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', ...options.env }
  })
  let timedOut = false
  const timer = options.timeoutMs
    ? setTimeout(() => {
        timedOut = true
        proc.kill()
      }, options.timeoutMs)
    : null
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited
  ]).finally(() => timer && clearTimeout(timer))
  if (timedOut) throw new GitError(`git ${args[0]} timed out after ${Math.round((options.timeoutMs ?? 0) / 1000)}s`, stderr)
  if (code !== 0) {
    if (!options.quiet) log(`git ${args.join(' ')} failed in ${cwd}: ${stderr.trim()}`)
    throw new GitError(stderr.trim() || `git ${args[0]} exited with ${code}`, stderr)
  }
  return stdout.replace(/\n$/, '')
}

export async function isGitRepository(path: string): Promise<boolean> {
  try {
    return (await git(path, ['rev-parse', '--is-inside-work-tree'], { quiet: true })) === 'true'
  } catch {
    return false
  }
}

export async function currentBranch(path: string): Promise<string | null> {
  try {
    const name = await git(path, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { quiet: true })
    return name || null
  } catch {
    return null
  }
}

export async function localBranches(path: string): Promise<string[]> {
  const out = await git(path, ['for-each-ref', '--format=%(refname:short)', 'refs/heads'])
  return out ? out.split('\n') : []
}

/** `git worktree list --porcelain` (Git 2.7+); prunable entries whose folder is gone are skipped. */
export async function listWorktrees(root: string): Promise<{ path: string; branch: string | null }[]> {
  const out = await git(root, ['worktree', 'list', '--porcelain']).catch(() => '')
  const worktrees: { path: string; branch: string | null }[] = []
  for (const block of out.split(/\n\n+/)) {
    const path = /^worktree (.+)$/m.exec(block)?.[1]
    if (!path || /^bare$/m.test(block) || !existsSync(path)) continue
    const branch = /^branch refs\/heads\/(.+)$/m.exec(block)?.[1] ?? null
    worktrees.push({ path: resolve(path), branch })
  }
  return worktrees
}

export async function gitUserName(path: string): Promise<string | null> {
  return git(path, ['config', 'user.name'], { quiet: true }).catch(() => null)
}

export async function branchExists(path: string, branch: string): Promise<boolean> {
  try {
    await git(path, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`], { quiet: true })
    return true
  } catch {
    return false
  }
}

/** Orca's order: origin/HEAD, then origin/main, origin/master, main, master, then HEAD. */
export async function defaultBaseRef(path: string): Promise<string> {
  const originHead = await git(path, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], { quiet: true }).catch(() => '')
  if (originHead) return originHead
  for (const ref of ['origin/main', 'origin/master', 'main', 'master']) {
    const ok = await git(path, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { quiet: true }).then(() => true, () => false)
    if (ok) return ref
  }
  return 'HEAD'
}
