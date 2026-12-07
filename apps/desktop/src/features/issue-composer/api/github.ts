import {
  HARNESS_METHODS,
  type GithubIssueAccounts,
  type GithubIssueCreateParams,
  type GithubIssueCreateResult,
  type GithubIssueSystem,
  type GithubIssueTemplate
} from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import { LOCAL_HOST } from '@/daemon/hosts'
import { openAccountLogin } from '@/lib/hosting-accounts'

// The composer's GitHub side, on the daemon of the computer the window is on: gh runs there.

export interface IssueGithub {
  accounts(force?: boolean): Promise<GithubIssueAccounts>
  template(account: string): Promise<GithubIssueTemplate | null>
  create(params: GithubIssueCreateParams): Promise<GithubIssueCreateResult>
  /** The OS and host kind of the computer gh runs on. */
  system(): Promise<GithubIssueSystem>
  /** A terminal tab running `gh auth login`. */
  signIn(): Promise<void>
}

export const daemonGithub: IssueGithub = {
  accounts: (force) => harnessRequest(HARNESS_METHODS.githubIssueAccounts, force ? { force: true } : {}, LOCAL_HOST),
  template: (account) => harnessRequest(HARNESS_METHODS.githubIssueTemplate, { account }, LOCAL_HOST),
  create: (params) => harnessRequest(HARNESS_METHODS.githubIssueCreate, params, LOCAL_HOST),
  system: () => harnessRequest(HARNESS_METHODS.githubIssueSystem, {}, LOCAL_HOST),
  signIn: async () => {
    await openAccountLogin(LOCAL_HOST, 'github', 'github.com')
  }
}
