---
type: Spec
title: A chat's shell code block runs in a terminal as written, as if pasted
description: A code block tagged with a shell language gets a Run button that opens a terminal under the block, in the chat's folder on the chat's host, and runs the block's command lines there as written — one bracketed paste and Enter when the shell has turned bracketed paste on, else each line typed with its own Enter — with no wrapper the person did not write.
status: stable
x-zomfy-implementation: done
tags: [desktop, daemon, chat, terminal]
generated: { by: "claude-code/opus-5.5", at: "2026-12-09T00:00:00Z" }
---

# Problem

An agent's reply often holds commands to run (`npm test`, a few setup lines). The chat's code
blocks tagged with a shell language carry a Run button that runs them in a terminal. A block of
several lines used to be wrapped in a group, `{ … }` (`. { … }` in PowerShell), so the shell parsed
all of it before running any line and a line that reads stdin could not take the lines after it as
its input. The wrapper showed in the terminal as lines the person never wrote, and the person asked
(2026-12-09) for the command to run as written, as if they had pasted it.

# What it does

## Which blocks run, and where

- A fence tagged `bash`, `sh`, `shell`, `zsh` (POSIX), `powershell`, `pwsh`, `ps1`, `ps`
  (PowerShell), `cmd`, `bat`, `batch` (Command Prompt), or a transcript tag (`console`,
  `shell-session`) shows a Run button, only in a chat's transcript.
- Transcripts (a transcript tag, or `$ ` / `PS …> ` prompts in the block) run only their prompted
  lines, with lines continued by `\` or a PowerShell backtick; output lines are left out. Blank lines
  at the block's start and end are fence padding and are left out.
- The shell is the host's own for the language: PowerShell 7 before Windows PowerShell, Command
  Prompt only on Windows, Git Bash for POSIX blocks on Windows and the login shell elsewhere. With
  no such shell the button is disabled and says why.
- Each Run opens a new terminal under the block, in the chat's folder on the chat's host, titled
  with the first command; the block's previous run is closed unless it was opened as a tab.

## What the terminal is sent

The block's lines go to the shell once it has drawn its prompt, exactly as written, the way a
terminal sends a paste:

| The shell | Sent | How it runs |
|---|---|---|
| Has turned bracketed paste on (bash, zsh, fish, Git Bash, WSL) | `ESC[200~` the lines, CR between them `ESC[201~`, then Enter | The line editor takes every line into one input and the shell runs them on Enter, in order |
| Has not (PowerShell and Windows PowerShell under ConPTY, Command Prompt) | Each line followed by Enter | As if the person typed each line |

Which applies is read from the shell's own output (its last `ESC[?2004h` or `ESC[?2004l`) when the
lines are sent, by the daemon, which is the one that sees it. The daemon sends them once the shell's
output has gone quiet; a POSIX shell's prompt, which turns bracketed paste on, can come well after
that (Git Bash runs its login scripts first), so for a POSIX shell it waits up to 3 seconds more for
bracketed paste to come on before typing the lines instead. Command Prompt's blank lines are left
out, since one only reprints the prompt. Nothing is added around the lines.

## A line that reads stdin

The lines after a line that reads stdin must stay commands, not become its input:

- **Bracketed paste**: the lines are already in the shell's input when the first one runs, so a
  program reading stdin (`read v`, a script's `input()`) waits for the person and the next lines
  still run after it. Checked with Git Bash and WSL bash.
- **Typed lines, PowerShell**: PSReadLine reads the typed lines ahead into its own queue, so
  `Read-Host` and a native program reading stdin wait for the person and do not get the next lines.
  Checked with PowerShell 7 and Windows PowerShell.
- **Typed lines, Command Prompt**: a line that reads stdin (`set /p`, a program reading it) does take
  the lines typed after it, as it would if the person pasted them there. Command Prompt has no way to
  take several typed lines as one input; this is how it ran before too.
- **Typed lines, a POSIX shell without bracketed paste** (an old bash, `sh`): a line that reads stdin
  can take the lines after it, as with a paste there.

## What the terminal keeps

A run's output can be moved to a tab (`Open as tab`), attached to the message (`Attach output to
message`) or shown again after the app restarts. None of these loses a line of it:

- The daemon keeps the terminal's recent output with the size each stretch was printed at. A program
  places text for its terminal's size, so the output is always drawn again at those sizes, one after
  the other: in a window that shows the terminal, in an attachment and in what `terminal_read` gives an
  agent.
- On Windows the console (ConPTY) draws its whole screen again after every resize, from the line that was
  on top, and scrolls out only what no longer fits. The window's terminal is resized by that same rule
  (`resizeAsConsole` in `packages/protocol/src/terminal-replay.ts`), and only when the console is, so
  the console never draws over lines that had scrolled off. This holds for every terminal, in a tab or a
  split pane too. A line half scrolled off when the terminal grows stays broken there, as the
  console knows only its rest.
- An attachment is named after the command, without the characters a file name cannot hold.

# What it does not do

- It does not wrap, join or rewrite the lines, or add `set -e`; a failing line does not stop the
  ones after it, as with a paste.
- It does not run code blocks outside a chat's transcript (skills, previews).

# Acceptance

- A run whose output is longer than its terminal keeps every line when opened as a tab, attached, or
  shown after a restart, and when the window changes size.
- A two-line PowerShell block run from a chat shows its two lines at the prompt and their output,
  with no `. {` or `}` lines.
- A two-line bash block runs as one paste in a shell that turned bracketed paste on; `read v`
  followed by `echo $v` waits for input and then echoes it.
- Tests: `packages/daemon/src/terminal-paste.test.ts` (what is sent, with and without bracketed paste)
  `apps/desktop/tests/native-chat-command-run.test.ts` (which lines are sent) and
  `packages/daemon/src/terminal-replay.test.ts` (no line lost or doubled as a real console changes size).
