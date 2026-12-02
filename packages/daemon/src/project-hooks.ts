import { existsSync } from 'node:fs'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import type { Project, ProjectHookInfo, ProjectHooks, Workspace } from '@zomfy/protocol'
import { git } from './git-cli.ts'
import { log } from './log.ts'
import { spawnEnvironment } from './user-environment.ts'

// Orca's orca.yaml `scripts.setup` / `scripts.archive` (src/main/hooks.ts, worktree-runner-script.ts).
// zomfy.yaml is read first so a repo can carry harness-specific hooks next to Orca's; repos set up
// before the rename may still carry the legacy name for it.

const LEGACY_HOOK_FILE = 'acp-harness.yaml'
const HOOK_FILES = ['zomfy.yaml', LEGACY_HOOK_FILE, 'orca.yaml']
/** Hook scripts written before the rename read these names. */
const LEGACY_HOOK_ENV_PREFIX = 'ACP_HARNESS_'
const ARCHIVE_TIMEOUT_MS = 120_000
const SETUP_TIMEOUT_MS = 10 * 60_000

export type HookKind = keyof ProjectHooks

export async function readHookFile(root: string): Promise<{ file: string | null; hooks: ProjectHooks }> {
  for (const name of HOOK_FILES) {
    const path = join(root, name)
    if (!existsSync(path)) continue
    try {
      const doc: unknown = Bun.YAML.parse(await readFile(path, 'utf8'))
      const scripts = isRecord(doc) && isRecord(doc.scripts) ? doc.scripts : {}
      return { file: name, hooks: { setup: text(scripts.setup), archive: text(scripts.archive) } }
    } catch (error) {
      log(`could not parse ${path}: ${String(error)}`)
      return { file: name, hooks: {} }
    }
  }
  return { file: null, hooks: {} }
}

export async function projectHookInfo(project: Project): Promise<ProjectHookInfo> {
  const { file, hooks } = await readHookFile(project.path)
  return { file, fileHooks: hooks, localHooks: project.hooks ?? {} }
}

/** The file's script, then the project's own (Orca's "run both"); read from the worktree, as Orca does. */
export async function effectiveHook(project: Project, kind: HookKind, worktreePath: string): Promise<string | null> {
  const { hooks } = await readHookFile(worktreePath)
  const parts = [hooks[kind], project.hooks?.[kind]].map((s) => s?.trim()).filter((s): s is string => !!s)
  return parts.length > 0 ? parts.join('\n') : null
}

export interface HookLaunch {
  argv: string[]
  env: Record<string, string>
}

/**
 * Writes the script to a runner under the worktree's git dir. Windows runs a .cmd unless the script
 * starts with `#!`, which opts it into Git Bash, as in Orca; other hosts always use bash.
 */
export async function writeHookRunner(
  project: Project,
  worktreePath: string,
  kind: HookKind,
  script: string,
  repo?: RepoHookContext
): Promise<HookLaunch> {
  const posix = process.platform !== 'win32' || script.trimStart().startsWith('#!')
  const rel = `zomfy/${kind}-runner.${posix ? 'sh' : 'cmd'}`
  const runner = resolve(worktreePath, await git(worktreePath, ['rev-parse', '--git-path', rel]))
  await mkdir(dirname(runner), { recursive: true })
  await writeFile(runner, posix ? posixRunner(script) : windowsRunner(script))
  const env = { ...hookEnv(project, worktreePath, repo?.main), ...(repo ? { ZOMFY_LAYOUT_ROOT: repo.layoutRoot } : {}) }
  if (!posix) return { argv: [process.env.ComSpec || 'cmd.exe', '/d', '/c', runner], env }
  if (process.platform !== 'win32') {
    await chmod(runner, 0o755)
    return { argv: [Bun.which('bash') ?? '/bin/sh', runner], env }
  }
  const bash = ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files (x86)\\Git\\bin\\bash.exe'].find((p) =>
    existsSync(p)
  )
  if (!bash) throw new Error('This script starts with "#!" and needs Git Bash, which was not found')
  return { argv: [bash, runner.replaceAll('\\', '/')], env }
}

/** The archive hook runs unattended before a worktree is removed; a failure is logged, not fatal. */
export async function runArchiveHook(project: Project, worktreePath: string): Promise<void> {
  await runHookUnattended(project, 'archive', worktreePath, ARCHIVE_TIMEOUT_MS)
}

/**
 * The setup hook, run to the end with no terminal, for a worktree an agent starts in right away
 * (split_work's helpers). Null when it ran cleanly or there is none; otherwise what went wrong.
 */
export async function runSetupHook(project: Project, worktreePath: string): Promise<string | null> {
  return runHookUnattended(project, 'setup', worktreePath, SETUP_TIMEOUT_MS)
}

async function runHookUnattended(
  project: Project,
  kind: HookKind,
  worktreePath: string,
  timeoutMs: number,
  repo?: RepoHookContext
): Promise<string | null> {
  const script = repo ? await repoHook(project, repo.path, kind, worktreePath) : await effectiveHook(project, kind, worktreePath)
  if (!script) return null
  try {
    const launch = await writeHookRunner(project, worktreePath, kind, script, repo)
    const proc = Bun.spawn(launch.argv, {
      cwd: worktreePath,
      env: { ...(await spawnEnvironment()), ...launch.env },
      stdout: 'pipe',
      stderr: 'pipe',
      windowsHide: true
    })
    let timedOut = false
    const timer = setTimeout(() => {
      timedOut = true
      proc.kill()
    }, timeoutMs)
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited
    ])
    clearTimeout(timer)
    const tail = (err || out).trim().slice(-500)
    log(`${kind} hook in ${worktreePath} exited ${code}${code ? `: ${tail}` : ''}`)
    if (timedOut) return `The ${kind} script was stopped after ${Math.round(timeoutMs / 60_000)} minutes.`
    return code === 0 ? null : `The ${kind} script exited with ${code}${tail ? `: ${tail}` : ''}`
  } catch (error) {
    log(`${kind} hook in ${worktreePath} failed: ${String(error)}`)
    return `The ${kind} script could not run: ${error instanceof Error ? error.message : String(error)}`
  }
}

function hookEnv(project: Project, worktreePath: string, rootPath = project.path): Record<string, string> {
  const name = basename(worktreePath)
  return {
    ORCA_ROOT_PATH: rootPath,
    ORCA_WORKTREE_PATH: worktreePath,
    ORCA_WORKSPACE_NAME: name,
    ZOMFY_ROOT_PATH: rootPath,
    ZOMFY_WORKTREE_PATH: worktreePath,
    ZOMFY_WORKSPACE_NAME: name,
    [`${LEGACY_HOOK_ENV_PREFIX}ROOT_PATH`]: rootPath,
    [`${LEGACY_HOOK_ENV_PREFIX}WORKTREE_PATH`]: worktreePath,
    [`${LEGACY_HOOK_ENV_PREFIX}WORKSPACE_NAME`]: name
  }
}

// ── Repositories of a thread's folder (docs/specs/multi-repo-projects.md) ──

/** A repository of a thread's folder a hook runs for: its main checkout and the thread's folder. */
export interface RepoHookContext {
  path: string
  main: string
  layoutRoot: string
}

/** The repository's own file script, then its setup from Project Settings (the project's own folder keeps its fields). */
export async function repoHook(project: Project, repoPath: string, kind: HookKind, folder: string): Promise<string | null> {
  const { hooks } = await readHookFile(folder)
  const own = repoPath === '.' ? project.hooks?.[kind] : kind === 'setup' ? project.repos?.find((r) => r.path === repoPath)?.setup : undefined
  const parts = [hooks[kind], own].map((s) => s?.trim()).filter((s): s is string => !!s)
  return parts.length > 0 ? parts.join('\n') : null
}

/** Each worktree repository of the thread's folder, with what its hooks need. */
export function layoutHookTargets(project: Project, workspace: Workspace): { folder: string; repo: RepoHookContext }[] {
  const layout = workspace.layout
  if (!layout) return []
  return layout.repos
    .filter((r) => r.mode === 'worktree')
    .map((r) => ({ folder: r.folder, repo: { path: r.path, main: resolve(project.path, ...r.path.split('/')), layoutRoot: layout.root } }))
}

/**
 * runSetupHook, runArchiveHook and "has a setup" that know a thread's folder of repositories: given
 * its workspace path, they run every worktree repository's own hook there. `lookup` finds the
 * workspace at a path; anything else runs as before.
 */
export function layoutAwareHooks(lookup: (path: string) => Workspace | undefined) {
  const targets = (project: Project, path: string) => {
    const workspace = lookup(path)
    return workspace?.layout ? layoutHookTargets(project, workspace) : null
  }
  return {
    async runSetupHook(project: Project, path: string): Promise<string | null> {
      const repos = targets(project, path)
      if (!repos) return runSetupHook(project, path)
      const failures: string[] = []
      for (const { folder, repo } of repos) {
        const failed = await runHookUnattended(project, 'setup', folder, SETUP_TIMEOUT_MS, repo)
        if (failed) failures.push(`${repo.path}: ${failed}`)
      }
      return failures.length ? failures.join('; ') : null
    },
    async runArchiveHook(project: Project, path: string): Promise<void> {
      const repos = targets(project, path)
      if (!repos) return runArchiveHook(project, path)
      for (const { folder, repo } of repos) await runHookUnattended(project, 'archive', folder, ARCHIVE_TIMEOUT_MS, repo)
    },
    async hasSetup(project: Project, path: string): Promise<boolean> {
      const repos = targets(project, path)
      if (!repos) return !!(await effectiveHook(project, 'setup', path))
      for (const { folder, repo } of repos) if (await repoHook(project, repo.path, 'setup', folder)) return true
      return false
    }
  }
}

/** One repository's setup, run to the end (a repository claimed mid-thread). */
export async function runRepoSetup(project: Project, folder: string, repo: RepoHookContext): Promise<string | null> {
  return runHookUnattended(project, 'setup', folder, SETUP_TIMEOUT_MS, repo)
}

/** `call` each line and stop on the first failure, like Orca's cmd runner (npm/pnpm are batch files). */
function windowsRunner(script: string): string {
  let out = '@echo off\r\nsetlocal EnableExtensions DisableDelayedExpansion\r\n'
  for (const raw of script.split(/\r?\n/)) {
    const line = raw.trim()
    out += line ? `call ${line}\r\nif errorlevel 1 exit /b %errorlevel%\r\n` : '\r\n'
  }
  return out
}

function posixRunner(script: string): string {
  const body = script.replace(/\r\n/g, '\n').replace(/^#![^\n]*\n?/, '')
  return `#!/usr/bin/env bash\nset -e\n${body}\n`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}
