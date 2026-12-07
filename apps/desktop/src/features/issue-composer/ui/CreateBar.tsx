import { AlertCircle, ChevronDown, CircleDot, Loader2, UserPlus } from 'lucide-react'
import type { GithubIssueAccounts } from '@zomfy/protocol'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { t } from '@/i18n/i18n'

/** The account menu and Create. Without gh or a signed-in account, Create turns red and signs in. */
export function CreateBar({
  accounts,
  account,
  count,
  creating,
  error,
  onPick,
  onSignIn,
  onCreate
}: {
  /** null while gh is asked. */
  accounts: GithubIssueAccounts | null
  account: string | null
  /** Drafts Create would make now. */
  count: number
  creating: boolean
  /** Why signing in failed. */
  error: string | null
  onPick: (login: string) => void
  onSignIn: () => void
  onCreate: () => void
}) {
  const signedOut = accounts !== null && (accounts.cli === 'missing' || accounts.accounts.length === 0)
  const picked = accounts?.accounts.find((a) => a.login === account) ?? null
  return (
    <div className="flex items-center justify-end gap-2">
      {error && (
        <p role="alert" className="min-w-0 flex-1 truncate text-right text-sm text-destructive" title={error}>
          {error}
        </p>
      )}
      {picked && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="gap-2 pl-1.5" disabled={creating}>
              <Avatar login={picked.login} url={picked.avatarUrl} />
              <span>{picked.login}</span>
              <ChevronDown className="size-3.5 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-48">
            <DropdownMenuRadioGroup value={picked.login} onValueChange={onPick}>
              {accounts!.accounts.map((a) => (
                <DropdownMenuRadioItem key={a.login} value={a.login} className="gap-2">
                  <Avatar login={a.login} url={a.avatarUrl} />
                  {a.login}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={onSignIn} className="gap-2">
              <UserPlus className="size-4" />
              {t('Add account')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {signedOut ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="destructive" size="sm" data-state-signed-out onClick={onSignIn}>
              <AlertCircle />
              {t('Create')}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{accounts.cli === 'missing' ? t('GitHub CLI is not installed') : t('Sign in to GitHub with gh')}</TooltipContent>
        </Tooltip>
      ) : (
        <Button size="sm" disabled={!picked || count === 0 || creating} onClick={onCreate}>
          {creating || accounts === null ? <Loader2 className="animate-spin" /> : <CircleDot />}
          {t('Create')}
          {count > 1 && <span className="rounded bg-primary-foreground/20 px-1.5 text-xs tabular-nums">{count}</span>}
        </Button>
      )}
    </div>
  )
}

function Avatar({ login, url }: { login: string; url: string }) {
  if (url) return <img src={url} alt="" className="size-5 rounded-full" />
  return <span className="flex size-5 items-center justify-center rounded-full bg-muted text-[10px] font-semibold uppercase">{login[0]}</span>
}
