import { existsSync } from 'node:fs'
import { mkdir, readdir, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { FOLDER_NOT_EMPTY, type Project, type ProjectCreationDefaults } from '@zomfy/protocol'
import { sameFolder } from './folder-paths.ts'
import { git } from './git-cli.ts'
import { ensureLocalIdentity } from './local-identity.ts'
import { expandHome, projectsFolder } from './projects-folder.ts'
import { sanitizeFolderName } from './worktree-naming.ts'
import { log } from './log.ts'
import type { ProjectRegistry } from './project-registry'

// Orca's Add Project dialog: "Clone from URL" and "Create new" (AddRepoCloneStep, useCreateRepo,
// repo-creation-handlers.ts).

/** `owner/repo.git`, `git@host:owner/repo`, or a local path → `repo`. */
export function repoNameFromUrl(url: string): string {
  const last = url.trim().replace(/[\\/]+$/, '').split(/[\\/:]/).at(-1) ?? ''
  return sanitizeFolderName(last.replace(/\.git$/i, ''))
}

/** Creates a missing parent (the default Projects folder does not exist on a fresh host), like Orca. */
async function prepareParent(parentPath: string): Promise<string> {
  const parent = expandHome(parentPath)
  if (!isAbsolute(parent)) throw new Error('The parent folder must be an absolute path')
  await mkdir(parent, { recursive: true }).catch((error: unknown) => {
    throw new Error(`Cannot create ${parent}: ${error instanceof Error ? error.message : String(error)}`)
  })
  return resolve(parent)
}

/** Only a missing executable proves git absent; any other failure leaves it unknown. */
export async function probeGitAvailable(): Promise<boolean | null> {
  try {
    await git(homedir(), ['--version'], { quiet: true, timeoutMs: 5000 })
    return true
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
    return code === 'ENOENT' || /ENOENT|not found/i.test(String(error)) ? false : null
  }
}

export async function projectCreationDefaults(): Promise<ProjectCreationDefaults> {
  return { projectsFolder: await projectsFolder(), gitAvailable: await probeGitAvailable() }
}

async function requireGit(): Promise<void> {
  if ((await probeGitAvailable()) === false) throw new Error('Git is required, and it was not found on this host')
}

/** How a clone authenticates as a chosen account: `-c` entries before `clone`, and variables for its credential helper. */
export interface CloneAuth {
  configArgs: string[]
  env: Record<string, string>
}

export async function cloneRepository(url: string, parentPath: string, name?: string, auth?: CloneAuth): Promise<string> {
  if (!url.trim()) throw new Error('Enter a repository URL')
  await requireGit()
  const parent = await prepareParent(parentPath)
  const target = join(parent, name?.trim() ? sanitizeFolderName(name) : repoNameFromUrl(url))
  if (existsSync(target)) throw new Error(`${target} already exists`)
  await git(parent, [...(auth?.configArgs ?? []), 'clone', '--', url.trim(), target], auth ? { env: auth.env } : {})
  log(`cloned ${url} into ${target}`)
  return target
}

/** Makes `folder` in the Projects folder `parent` and adds it as a project. */
export async function createProject(folders: ProjectRegistry, parent: string, input: { folder: string; displayName?: string }): Promise<Project> {
  if (!input.folder.trim()) throw new Error('Enter a folder name')
  const target = join(expandHome(parent), sanitizeFolderName(input.folder))
  // An empty folder may be a project already: it is opened, not made a repository under its chats.
  if ((await folders.snapshot()).projects.some((p) => sameFolder(p.path, target))) throw new Error(`${target} is already a project`)
  await createProjectFolder(target)
  const project = await folders.addProject(target, { displayName: input.displayName })
  // What an agent makes is in the project's folder at once; Project Settings turns worktrees on.
  return folders.updateProject(project.id, { newThreadWorktrees: false })
}

/**
 * Makes the folder of a new project: a git repository with a first commit,
 * or a plain folder on a host without git. No remote and no git identity is needed (docs/specs/projects-by-name.md).
 */
async function createProjectFolder(target: string): Promise<void> {
  await prepareParent(dirname(target))
  // An empty folder made beforehand (in Explorer, say) is fine; one with files is never written to.
  let createdDir = false
  if (existsSync(target)) {
    const entries = await readdir(target).catch((error: unknown) => {
      throw new Error(`${target} exists and cannot be read: ${error instanceof Error ? error.message : String(error)}`)
    })
    if (entries.length > 0) throw new Error(`${FOLDER_NOT_EMPTY}: ${target}`)
  } else {
    await mkdir(target)
    createdDir = true
  }
  if ((await probeGitAvailable()) === false) {
    log(`created folder ${target}; this host has no git`)
    return
  }
  let step: 'init' | 'commit' = 'init'
  try {
    // `init -b` needs Git 2.28; the host's default branch name is used instead.
    await git(target, ['init'])
    step = 'commit'
    await ensureLocalIdentity(target)
    // A first commit gives worktrees something to branch from.
    await git(target, ['commit', '--allow-empty', '-m', 'Initial commit'])
  } catch (error) {
    // A folder that was already there survives for a retry; only what this call made is undone.
    if (createdDir) await rm(target, { recursive: true, force: true }).catch(() => undefined)
    else await rm(join(target, '.git'), { recursive: true, force: true }).catch(() => undefined)
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`${step === 'init' ? 'Failed to initialize the git repository' : 'Failed to create the initial commit'}: ${message}`)
  }
  log(`created repository ${target}`)
}
