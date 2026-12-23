import { readdir, stat } from 'node:fs/promises'
import { findNestedRepos } from './repo-layout.ts'
import { basename } from 'node:path'
import type { FolderInspection, HostingAccountRef, Project, PublishRepoParams } from '@zomfy/protocol'
import { sameFolder } from './folder-paths.ts'
import { git, isGitRepository } from './git-cli.ts'
import { credentialHelperKey, isHttpRemote, publishArgs, validAccount } from './hosting-accounts.ts'
import type { HostingAccounts } from './hosting-account-service.ts'
import { runHostingCli, type HostingRunner } from './hosting-cli.ts'
import { parseRemoteUrl, resolveHostingRemote } from './hosting-remote.ts'
import type { CloneAuth } from './repo-bootstrap.ts'
import { log } from './log.ts'
import type { ProjectRegistry } from './project-registry'

// The Add a project dialog's account step on the daemon (docs/specs/add-project-dialog.md,
// docs/specs/project-hosting-accounts.md): what a folder is, cloning as an account, giving a new
// project its account, and publishing a new repository to GitHub.

/** What a folder is; `projects` are the host's, to say when it is one of them. */
export async function inspectFolder(path: string, projects: readonly Project[]): Promise<FolderInspection> {
  const exists = await stat(path).then((s) => s.isDirectory(), () => false)
  if (!exists) return { path, exists: false, kind: null, remote: null, hasRemote: false, nestedRepos: [], empty: false, projectId: null }
  const empty = await readdir(path).then((entries) => entries.length === 0, () => false)
  const projectId = projects.find((p) => sameFolder(p.path, path))?.id ?? null
  const nestedRepos = await findNestedRepos(path).catch(() => [] as string[])
  if (!(await isGitRepository(path))) return { path, exists: true, kind: 'folder', remote: null, hasRemote: false, nestedRepos, empty, projectId }
  // A folder just given a remote must not read as the remote-less one an earlier look cached.
  const { availability, remote } = await resolveHostingRemote(path, true)
  return {
    path,
    exists: true,
    kind: 'git',
    remote: remote ? { provider: remote.provider, host: remote.host, repo: remote.path } : null,
    hasRemote: availability.state !== 'no-remote' && availability.state !== 'not-git',
    nestedRepos,
    empty,
    projectId
  }
}

/** A clone that authenticates as the account over HTTPS; nothing to add for SSH or glab's own login. */
export async function cloneAuth(accounts: HostingAccounts, url: string, account: HostingAccountRef | undefined): Promise<CloneAuth | undefined> {
  if (!account || !validAccount(account) || !isHttpRemote(url)) return undefined
  const host = parseRemoteUrl(url)?.host
  if (!host || host !== account.host.toLowerCase()) return undefined
  const helper = await accounts.helperFor(account)
  if (!helper) return undefined
  const key = credentialHelperKey(account.host)
  return { configArgs: ['-c', `${key}=`, '-c', `${key}=${helper}`], env: await accounts.env(account) }
}

/** Sets a new project's account and writes its credential helper; failures are logged, the project stays. */
export async function giveAccount(
  folders: ProjectRegistry,
  accounts: HostingAccounts,
  project: Project,
  account: HostingAccountRef | undefined
): Promise<Project> {
  if (!account || project.kind !== 'git' || !validAccount(account)) return project
  const previous = project.hostingAccount
  const updated = await folders.updateProject(project.id, { hostingAccount: account })
  await accounts.applyGitCredential(updated.path, previous, updated.hostingAccount).catch((error: unknown) => log(`credential helper for ${updated.path} not written: ${String(error)}`))
  return updated
}

const remotesOf = async (path: string) => (await git(path, ['remote'], { quiet: true })).split('\n').filter(Boolean)

/**
 * `gh repo create … --push` as the account, for a git project with no remote. When it fails, the
 * account and a remote gh had already added are taken back, so the project is as it was, and why is thrown.
 */
export async function publishProject(
  folders: ProjectRegistry,
  accounts: HostingAccounts,
  project: Project,
  publish: PublishRepoParams,
  run: HostingRunner = runHostingCli
): Promise<Project> {
  if (publish.account.provider !== 'github') throw new Error('Publishing is only available for GitHub for now')
  if (project.kind !== 'git') throw new Error('Only a git project can be published')
  if ((await remotesOf(project.path)).length > 0) throw new Error('This project already has a remote')
  const owner = publish.owner?.trim() || publish.account.login
  if (!/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(owner)) throw new Error(`${owner} is not a GitHub owner name`)
  const name = basename(project.path)
  const args = publishArgs({ owner, name, source: project.path, visibility: publish.visibility === 'public' ? 'public' : 'private' })
  const previous = project.hostingAccount
  // The account first, so the push gh makes goes through its credential helper.
  const published = await giveAccount(folders, accounts, project, publish.account)
  try {
    // A GitHub Enterprise host comes from GH_HOST in the account's variables.
    await run('gh', project.path, args, { env: await accounts.env(publish.account), timeoutMs: 120_000 })
  } catch (error) {
    const added = await remotesOf(project.path).catch(() => [])
    for (const remote of added) await git(project.path, ['remote', 'remove', remote]).catch(() => undefined)
    await folders.updateProject(project.id, { hostingAccount: previous ?? null })
    await accounts
      .applyGitCredential(project.path, publish.account, previous)
      .catch((e: unknown) => log(`credential helper for ${project.path} not restored: ${String(e)}`))
    const message = error instanceof Error ? error.message : String(error)
    // gh adds the remote only once the repository is there: a second try would find its name taken.
    throw new Error(added.length > 0 ? `${message}\n${owner}/${name} was made on GitHub, but nothing was pushed; delete it there before publishing again.` : message)
  }
  await resolveHostingRemote(project.path, true).catch(() => undefined)
  return published
}
