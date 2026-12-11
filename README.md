# Zomfy

A comfy desktop for running coding agents. Zomfy keeps chats, terminals and editors for every
project in one window, on this computer, inside WSL, or on SSH hosts, so you steer the work
without juggling windows and contexts.

- **Windows, WSL and SSH as real hosts**: a repository inside WSL or on an SSH host is worked on
  where it lives, not through a slow network drive. A small daemon runs next to the files on each
  host and outlives the app, so a crash or an update never loses a running chat or terminal.
- **One thread, the harness does the rest**: a new thread in a git project gets a worktree of its
  own, so threads working at once never edit the same checkout. When a request is large, the
  thread splits it into parts that run in parallel worktrees and merges them back one by one
  (`split_work`, which you approve once); you keep talking to one thread, and a part's questions
  show up there too. Gitignored files a worktree needs, such as `.env`,
  are copied in from the main checkout when the repository lists them in `.worktreeinclude`.
- **Chats with Claude Code** (and other ACP agents): fork a chat, continue after an interruption,
  resume automatically once a usage limit resets, keep a markdown memo beside the chat.
- **Continue in Terminal**: a thread's menu runs its conversation in the `claude` CLI, which has
  been reported to use less of the usage limit than a chat does for the same work
  (anthropics/claude-code#97074); the thread waits while that terminal runs and picks the
  conversation up again afterwards.
- **Side chat**: select text in a reply and ask about it in a side chat without disturbing the
  main conversation.
- **Run commands from the chat**: shell code blocks get a Run button; the output appears under the
  block and reaches the agent only when you attach it.
- **Mentions**: attach a file, another chat or a terminal snapshot from the + menu or by dragging a
  tab onto the composer; the agent reads it on demand.
- **Workspaces**: git worktrees or plain folders, split views, a floating workspace, a manager
  agent across projects, tasks, automations and an agent dashboard.

Zomfy started as a port of [Orca](https://github.com/stablyai/orca)'s interface (MIT); see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Install (Windows)

1. Install [Claude Code](https://docs.claude.com/en/docs/claude-code) and sign in once with
   `claude`. Zomfy runs the `claude` CLI on each host, so it uses that login and settings.
2. Download `Zomfy_<version>_x64-setup.exe` from
   [Releases](https://github.com/tsubasa-km/zomfy/releases) and run it.
   The installer is not code-signed yet, so Windows SmartScreen asks first: choose
   **More info → Run anyway**.
3. Optional: WSL distros show up by themselves; add SSH hosts from the sidebar (Zomfy uses your
   system `ssh` and `~/.ssh/config`, and copies its daemon to `~/.zomfy/bin` on the host).

## How it fits together

```
apps/desktop      Tauri + React UI  ──ws://127.0.0.1:<port>/acp──┐
packages/daemon   Bun ACP agent: Claude Agent SDK behind it  <───┘  (one per host)
packages/protocol The `_harness/*` methods both sides share
```

## Develop

```bash
bun install
cd apps/desktop && bun run tauri dev   # builds the daemon binaries, then opens the app
```

The app starts the daemons itself and stops the ones it used when it quits. They run detached from
the app's process tree, so a crash or a dev rebuild of the app leaves them (and their terminals)
running, and the next launch reconnects:

- This computer: `packages/daemon/dist` is copied to `%LOCALAPPDATA%\zomfy\bin` and run from
  there on 127.0.0.1:7801. A daemon that answers with the same build is reused; a different build
  is replaced.
- WSL: the Linux binary is copied to `~/.zomfy/bin` in the distro and started through a
  detached `wsl.exe` on 127.0.0.1:7811, which also keeps the distro awake.

`bun run build` in `packages/daemon` only rewrites a binary whose bytes changed, so an unchanged
rebuild never restarts a daemon. Each daemon writes its URL and a random token to
`~/.zomfy/daemon.json`; connections without that token, or from another origin, are refused.
`bun run daemon` still runs one from source by hand.

Builds before the rename to Zomfy used the legacy name acp-harness for all of this. On each host
the first start under the new name stops a daemon still running under the legacy name and moves its
`~/.acp-harness` home to `~/.zomfy`, leaving a link at the legacy path; a home that cannot be renamed
is copied and marked with `MOVED-TO-ZOMFY.txt`. Environment variables are read by their `ZOMFY_*` names
only and hooks from `zomfy.yaml` (or Orca's `orca.yaml`) only; the legacy `ACP_HARNESS_*` names and
`acp-harness.yaml` are no longer read, nor are the window's storage keys under the legacy
`acp-harness.` prefix. New worktrees go under `~/zomfy/workspaces`; existing ones stay where their
records point (including the legacy `~/acp-harness/workspaces`). `scripts/rename-to-zomfy.ts` is the
codemod that did the rename, safe to re-run after merging a branch that still uses the legacy name.

Claude runs from the `claude` CLI on PATH (override with `HARNESS_CLAUDE_PATH`), so it uses that
CLI's login and settings.

## Inspect and drive the app (for agents and debugging)

```bash
cd apps/desktop
bun run tauri:debug                                   # app with WebView2 DevTools on 127.0.0.1:9223
bun run cdp screenshot shot.png                       # capture the window
bun run cdp logs 3000                                 # reload and print console output + exceptions
NEW_SESSION=1 AUTO_ALLOW=1 scripts/smoke-ui.sh "Reply with: pong"   # in C:\dev\harness-playground
TARGET=floating NEW_SESSION=1 scripts/smoke-ui.sh "Reply with: pong"       # in the floating workspace
```

In dev builds `window.__harness` (`createSession`, `harnessRequest`, `state`) stands in for the
native folder dialog, which DevTools cannot click.

Tests run against a dedicated repository, `C:\dev\harness-playground`
(`bun packages/daemon/scripts/ensure-playground.ts` creates and registers it), so real projects
are never touched.

## Other entry points

- `bun packages/daemon/src/main.ts --stdio` — ACP over stdio for clients that spawn agents (Zed, Orca).
- `bun packages/daemon/scripts/acp-smoke-client.ts [--ws] "prompt" [cwd]` — drive the agent without a UI.
- `bun run typecheck` — typecheck every package.
