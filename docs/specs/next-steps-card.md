---
type: Spec
title: The Next steps card
description: The card a turn ends with, written by the agent as a next-steps YAML block at the end of its reply, holds only what comes next - the person's own next actions, numbered and strong, the agent's question as buttons, and the agent's own next steps small and faint behind its icon, with no headings.
status: stable
x-zomfy-implementation: in-progress
tags: [chat, desktop, mobile, next-steps, inbox, todos]
generated: { by: "claude-code/opus-5.5", at: "2026-12-07T00:00:00Z" }
---

# What it is

A turn's Next steps card (`NativeChatNextStepsCard.tsx`) comes from one place: a fenced
`next-steps` block the agent writes as the last thing in its reply. It needs no tool and no order of
calls, so it works the same for Claude, Codex and ACP agents.

The person looks at it to learn what **they** should do next. So it holds only what comes next:

1. **The person's next actions**, the headline: concrete instructions to the person ("Update the
   app to 0.2.60", "Decide whether to ship on Friday", "Try the export in Settings → Data"), most
   important first.
2. **The agent's question**, when the person's first action is a decision: its answers as buttons.
3. **The agent's own next steps**, secondary: smaller, fainter lines behind the agent's icon, with
   no label.

The card has no headings ([ui-principles.md](ui-principles.md)): whose step it is shows by weight
and by the agent's icon.

What was done and what was checked is not on the card: it belongs in the reply, before the block.

# The block

````markdown
The export works again; the tests pass.

```next-steps
you:
  - Try the export in Settings → Data
  - text: Install the fix
    run: winget upgrade Zomfy
agent:
  - Watch the CI run
ask: Ship it on Friday?
options: [Ship it, Wait]
```
````

Every key is optional:

| Key | |
|---|---|
| `you` | What the person should do next, most important first, about five at most. Each is a string, or `{ text, run, shell }` when the step is to run a command: `run` is the command (several lines with `\|`), `shell` one of `powershell`, `pwsh`, `bash`, `sh`, `zsh`, `cmd` (PowerShell when left out: the person's machine is Windows). `text` says what it is for; the command is not repeated in it. Without `text`, the command's first line names it. |
| `agent` | What the agent will do next: short strings, about three at most. |
| `ask` | One question, only when the person's first action is a decision. |
| `options` | Its answers as buttons, two to four. |

## Which block is the card

- Only a block at the very end of the turn's last reply (blank lines may follow it). The same block
  anywhere else, in an earlier reply of the turn, or inside another fence is ordinary text.
- The fence is Markdown's: three or more backticks or tildes, tagged `next-steps`. When the turn has
  ended, a fence never closed counts as closed at the reply's end.

## Reading it

One reader, in `packages/protocol/src/next-steps.ts` and `next-steps-yaml.ts`, is used by the
daemon, the desktop and the phone. It reads the small part of YAML this block needs, and is lenient
where the meaning is clear: one string for a list, text with a colon, a `#`, or Markdown in it
unquoted, full-width colons, `、` between options, tabs, `\r\n`, a command written under an unmarked
action, unescaped Windows paths in double quotes.

It is not a YAML library on purpose. A strict one rejects just what has to be accepted here (an
unquoted colon, `- **bold**`, a tab), and cuts `Merge PR #12` at the `#` as a comment.

- **Nothing is lost.** A block that cannot be read (an unknown key, prose in it, `options` without
  `ask`, an `ask` without options or with more than four, a command without `|` that runs over
  several lines) stays in the reply as the code block it is. An empty block is dropped.
- **Untrusted input.** Anchors, aliases and tags are only text; keys are matched against the known
  ones and never become object properties; a block over 16,000 characters is not read.

## While it streams

The block is hidden from the first characters of its fence, so it never flashes as code. The card
shows once the turn ends. Text that comes after the block makes it ordinary text, shown again.

## What agents are told

`NEXT_STEPS_HINT` shows the block by example and says: only after a turn with work, last, after the
answer in full, and not repeated in prose. It is in every turn's context, so it stays short. Chats get
it; workflow steps and split helpers do not, as their turns end with whoever started them.

# Behaviour

## The headline

- With actions: the numbered actions are the card's top, strong. Each has an icon button (a list
  with a plus, tooltip "Add to Inbox") that shows on hover or focus and adds it to the To do list in
  Zomfy's Inbox, linked back to this chat. A toast confirms "Added to Inbox" with "Open Inbox". An
  action already in the To do list (open or done, matched by text) keeps a green checked-list icon
  in place (tooltip "In Inbox") that opens the Inbox at To do. A failed add shows an error toast.
- An action with a command shows it under its text as the transcript's code block
  (`NativeChatCodeBlock`), tagged with its shell: copy, wrap, and **Run** (the
  same button, with the same rules: only in a chat's transcript, only for a shell the host has).
  Run starts a terminal under the block in the chat's workspace, on the chat's host, which "Open as
  tab" turns into an ordinary tab. A command in an unknown shell is still shown and copyable.
- With nothing for the person and no question: the card steps back to a faint box holding only the
  agent's steps. With nothing at all (no actions, question or steps) no card is
  drawn.

## The question

- Under the actions: the question and its answers. Pressing one sends it as the next prompt; the
  pressed answer stays marked.
- When it is the person's turn and the thread's last card has an unanswered question, the question
  block (`data-next-steps-question`) is what glows ([the glow](composer-waiting-glow.md)).

## The agent's next steps

- Below a rule when the person has something above, in smaller, fainter text behind the agent's
  icon (Claude's, Codex's…), one line per step. The accessible name says "Next, {agent} will:".
- "Ask to do this" is a play icon button on the step's line, shown on hover (tooltip "Ask to do
  this"; a green check, "Asked", once sent). It sends the chat a prompt asking the agent to go
  ahead with that step, and exists only when the person has no actions and no question: that is
  when the person's next move is to let the agent go on.

# Where else a reply's text goes

Nothing else shows the block.

- **Stripped**: copying the reply, the chat's find, the dashboard's and the Inbox's excerpt, a side
  chat's "Send last answer to main thread", a thread mention's excerpt, the thread's title summary, a
  bot's posts, a workflow step's or split helper's result.
- **Read as one plain line** ("Next steps: …", `nextStepsLine`), for agents that need to know what was
  asked: the report to the chat that launched a helper (`child-reports.ts`), `wait_for_session` and
  `read_session`, an agent handoff, a side chat's context, an attached thread.
- **Kept as written**: the transcript itself, so forks, rewinds and imports draw the card again, and
  the tail of its own reply an interrupted agent is shown to go on from.

Notifications show no reply text.

# On the phone

The phone app (`apps/mobile`) shows the block as a small Next steps block under the reply, without
headings: the person's actions first, numbered and strong, then the question, then the agent's steps
small and muted behind an arrow. An action's command shows under it as a code block with a copy
button; the phone does not run it. The block is hidden as it streams there too.

# Saved chats

Older chats ended a turn with a `wrap_up` tool call or a "### ネクストステップ" list. Those now show as
an ordinary tool row and as text; nothing reads them.

# Acceptance

- Tests cover the reader: the forms above, sloppy ones, broken ones (kept as text) and hostile ones.
- Tests cover the transcript: the card under the reply, a block in the middle, a turn with several
  replies, streaming (hidden from the fence's first characters), a reply that is only the block.
- A card with actions, a command and a question, and one with only the agent's steps, render as
  above, in light and dark, with no headings. Copying the reply gives it without the block.
- The daemon's readers in "Where else a reply's text goes" give no block.
