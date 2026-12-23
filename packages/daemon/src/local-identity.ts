import { git } from './git-cli.ts'

/**
 * Gives a repository Zomfy made a commit author of its own (`Zomfy`, `zomfy@localhost`) where none is
 * set; the person's global config is not touched. Returns whether it had to.
 */
export async function ensureLocalIdentity(repo: string): Promise<boolean> {
  let wrote = false
  for (const [key, value] of [
    ['user.name', 'Zomfy'],
    ['user.email', 'zomfy@localhost']
  ] as const) {
    const set = await git(repo, ['config', '--get', key], { quiet: true }).then((v) => v.trim().length > 0, () => false)
    if (set) continue
    await git(repo, ['config', '--local', key, value])
    wrote = true
  }
  return wrote
}
