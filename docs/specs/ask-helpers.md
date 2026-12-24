---
type: Spec
title: Helpers without a worktree, for work that does not edit the project
description: "A chat can start several helper threads at once in its own folder, with no worktree, branch, merge or approval card, for research and other work that leaves the project's files alone; Zomfy refuses their edits to the project and brings every report back in one turn."
status: draft
x-zomfy-implementation: planned
tags: [helpers, threads, daemon, manager-tools]
generated: { by: "claude-code/opus-5.6", at: "2026-12-24T00:00:00Z" }
sources:
  - { id: person-2026-12-24, resource: "request given by the person on 2026-12-24", title: "The person's request, 2026-12-24" }
  - { id: manager-tools, resource: "repository file packages/protocol/src/manager-tools.ts", title: "manager-tools.ts: the harness tools as agents see them" }
  - { id: split-coordinator, resource: "repository file packages/daemon/src/split-coordinator.ts", title: "split-coordinator.ts: who may split, and what is refused" }
  - { id: child-reports, resource: "repository file packages/daemon/src/child-reports.ts", title: "child-reports.ts: how a helper's end reaches the chat that started it" }
  - { id: path-guard, resource: "repository file packages/daemon/src/step-path-guard.ts", title: "step-path-guard.ts: refusing a tool call by the path it changes" }
---

# Problem

The person wants subagents that work without being split into worktrees, mainly for research and
other tasks that do not edit the repository[^person-2026-12-24].

What a chat has today:

| Way | Why it does not fit |
| --- | --- |
| `split_work` | Every part gets a worktree and a branch, must own files, and is merged. It is refused with uncommitted changes, while another chat works in the folder, and in a project of several repositories; the person approves each split[^split-coordinator] |
| `create_session` in the chat's own folder | Works with no worktree and reports back, but nothing tells an agent to use it for this. Each call is one helper, needs a folder id, and asks the person. Nothing keeps the helper from editing the files the chat is working on, and its report is cut to 3000 characters[^manager-tools][^child-reports] |
| Claude's own subagents | The person cannot open them or talk to them, and they end when the chat's process does |

# What it does

## One tool: `ask_helpers`

A chat gives one to six tasks, each a title and a self-contained task. Zomfy starts a helper thread
for each **in the chat's own folder** and the tool returns at once.

- No worktree, branch, commit or merge, and no git needed. Helpers see the folder as it is,
  uncommitted changes included.
- **No approval card.** Nothing of the project can change, so there is nothing to agree to. What a
  helper does is asked for as it would be in the chat itself: a helper runs in the chat's
  permission mode, with its model and effort.
- The chat may go on working, or end its turn. When the last helper has stopped, Zomfy starts the
  chat's next turn with every report in one note.
- At most four helpers run at once on a host, counted together with `split_work`'s; the rest wait.

## The project's files are off limits

- A helper's file tools (Edit, Write, NotebookEdit) are refused inside the project: the chat's
  folder, the main checkout, every worktree of the project and its other repositories. The refusal
  tells the helper to put the change in its report instead. It is the guard that already keeps
  chats out of each other's worktrees[^path-guard].
- Outside the project they work as in the chat, so a helper can write a note elsewhere, use a
  browser or work in an outside service.
- Shell commands run as in the chat. A path cannot be read out of a command reliably, so here the
  helper's instructions carry the rule: do not change files of the project, commit, switch
  branches, install packages, or leave a server running.
- The rule belongs to the thread, not to the turn: it holds when the chat, or the person, prompts
  the helper again, and after a restart.

## What the person sees

- Helpers sit folded under their chat in the sidebar, as every helper does, and open as ordinary
  threads: read along, write to one, or stop it.
- They raise no notification of their own; one that needs the person asks in the chat
  ([child threads report home](child-threads-report-home.md)).
- They are archived when their work is over ([finished helpers](archive-finished-helpers.md)).

## The report

- One note, in the order the tasks were given: each helper's title, how it ended and its answer, up
  to 20,000 characters each. A longer one says so, and `read_session` gives the rest.
- A helper that failed or needs the person is reported without waiting for the others.
- **A restart** ends the helpers' turns. The chat's next turn says which ones were cut short, with
  the reports of those that had finished.

## Which chats, and when an agent uses it

- Offered to the person's own Claude chats, in a project or not. Not to helpers, side chats or
  workflow steps, so helpers never start helpers. The Manager and the Master keep `create_session`,
  which starts work in any project.
- The chat's instructions say in two lines when to use which: `ask_helpers` for reading,
  comparing, looking things up and checking, several at once; `split_work` for parts that change
  files. A single quick lookup stays with the chat or Claude's own subagent.

# Out of scope

- Helpers on another host or in another project (`create_session` does that).
- Other agents than Claude, as the chat or as a helper: their file tools cannot be refused by path.
- Blocking shell commands that write.

# Acceptance

- Daemon tests with fake helpers: three tasks start three threads in the caller's folder with no
  worktree made and no approval asked, also in a folder that is not a git repository and with
  uncommitted changes; the caller gets one turn with three reports in order; a failure is told at
  once; the shared limit of four holds with a split running; a restart is reported.
- Guard tests: Edit and Write are refused in the chat's folder, the main checkout and a sibling
  worktree, and pass outside the project; the same after `send_prompt` and after a restart.
- `ask_helpers` is not offered to helpers, side chats, workflow steps or other agents than Claude.
- In a preview, helpers show under their chat while it works, and their reports arrive in it.
- Run once with live Claude chats: a research task handed to two helpers comes back as one answer.

# Open questions

1. **Start without asking the person?** Recommended: yes. The alternative is a card, as
   `split_work` has.
2. **Refuse edits inside the project only?** Recommended: yes, so that writing a note or working in
   an outside service still works. The alternative is no file editing anywhere, which is stricter
   but rules those tasks out.

[^person-2026-12-24]: The person's request, 2026-12-24
[^manager-tools]: manager-tools.ts: the harness tools as agents see them
[^split-coordinator]: split-coordinator.ts: who may split, and what is refused
[^child-reports]: child-reports.ts: how a helper's end reaches the chat that started it
[^path-guard]: step-path-guard.ts: refusing a tool call by the path it changes
