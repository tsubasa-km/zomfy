import type { GithubIssueAccounts } from '@zomfy/protocol'

/** The account to start with: the last one used while gh still has it, else gh's active one. */
export function pickAccount(accounts: GithubIssueAccounts, last: string): string | null {
  if (accounts.accounts.some((a) => a.login === last)) return last
  return (accounts.accounts.find((a) => a.active) ?? accounts.accounts[0])?.login ?? null
}
