---
type: Spec
title: Split work from any of the person's own chats
description: "split_work runs a large task's parts at the same time, each by a helper in a worktree of its own, and merges them back in order; it is offered to every person's own Claude chat in a project folder, and a folder that is not a git repository becomes one when the person approves the split. With worktrees: false the helpers share the chat's folder and leave the project's files alone."
status: stable
x-zomfy-implementation: done
tags: [split-work, helpers, worktrees, git, daemon, manager-tools]
generated: { by: "claude-code/opus-5.5", at: "2026-12-11T00:00:00Z" }
sources:
  - { id: split-work, resource: "repository file packages/daemon/src/split-work.ts", title: "split-work.ts: one split, from plan to report" }
  - { id: split-coordinator, resource: "repository file packages/daemon/src/split-coordinator.ts", title: "split-coordinator.ts: who may split, holds, recovery, tidy" }
  - { id: person-2026-12-11, resource: "decisions given by the person on 2026-12-11", title: "The person's request and choices, 2026-12-11" }
  - { id: person-2026-12-24, resource: "request given by the person on 2026-12-24", title: "The person's request, 2026-12-24" }
---

# Problem

A chat in `C:\dev\CCbenkyoki`, a folder that is not a git repository, was asked to "split the work
and build fast". `split_work` was not offered there: today it is offered only in a worktree of a git
project, never in a project's main checkout[^split-coordinator]. So the agent quietly used Claude
Code's in-process subagents instead. The person could not see them, and they stopped when the
chat's process restarted.

The person should not have to know that splitting needs git, or which folder of a project allows
it. Zomfy does the git setup itself[^person-2026-12-11].

# How split_work works today

**Who may split.** The person's own Claude chat in a worktree (not the main checkout) of a project
of kind `git`, with the project's `Agents can split work into parallel worktrees` switch on. Not a
manager, a side chat, a workflow step or chat, a helper, a scratch chat, or another agent than
Claude (helpers say whether their part is done through Claude's structured result). The chat hears
a hint about the tool in its instructions[^split-coordinator].

**The request.** A goal and 2 to 6 parts, each with a title, a task and the files and folders it
owns: literal paths relative to the repository root, no patterns, `..` or the whole repository.
Two parts may not own the same path or one inside the other (case ignored)[^split-work].

**Refused before anything starts**[^split-work][^split-coordinator]: a folder on a detached HEAD or
on another branch than Zomfy recorded; tracked uncommitted changes (new untracked files are allowed
and named in the result, since the parts start without them); a split already running from this
folder; another chat with a turn running in the folder; plan mode; a chat that moves to another
folder when its turn ends.

**The approval card.** Once the plan is workable the person is asked, in every permission mode, on
a card that shows the goal and each part with its files. A turn that stops, or 30 minutes without
an answer, counts as no. The approval is what lets the helpers edit without asking: their chats run
in `acceptEdits` where the chat is in `default`; commands still ask as the chat's do.

**Running.** The tool returns at once and the chat ends its turn with one line. Each part gets a
worktree named `<chat's folder>-<title>`, on a new branch from the chat's last commit, made one at a
time, with the project's setup hook and the chat's `.claude/settings.local.json` copied in when git
ignores it. Each part's helper is a child thread folded under the chat. At most 3 helpers of one
split, and 4 on the whole daemon, run at once. While parts run, every turn of the chat is told to
leave their files alone, keep nothing uncommitted, and not reset, amend or rebase its branch.
`manage_split` shows status, stops the parts, or tidies kept ones.

**Finishing a part.** A part counts as finished only when its helper's turn ended on its own and it
said `done: true`. Zomfy commits the owned files (helpers do not commit); changes the setup hook
made are put back; a part that changed or added files outside its own is kept, not merged.

**Merging.** Once every part has ended, Zomfy waits until no chat in the folder has a turn running,
gives the chat one turn to commit if it left tracked changes, then holds the folder (new turns
there wait) and merges the finished parts one at a time in the given order with `git merge --no-ff`.
Nothing is merged when the folder left its branch, its history no longer contains the start
commit, or it still has tracked changes. A merge that does not go through is aborted, and the part
is kept. Merged and empty worktrees are removed with their branches; kept ones wait for the chat to
bring them in and call `manage_split` with `tidy`.

**The report** starts the chat's next turn: per part, merged or why not, where kept work is, the
helper's own report, and what to do next (verify the combined result).

**A restart.** Splits and helpers are saved. After a restart Zomfy aborts a merge it had under way,
and starts a turn in the chat that says which parts were cut short and where their work is; a
report saved just before the restart is delivered instead.

# What changes

The person agreed to all three on 2026-12-11[^person-2026-12-11].

## 1. Offered to every person's own Claude chat in a project folder

`split_work` is offered in any folder of a project: git or not, main checkout or worktree. It is
still not offered to managers, side chats, workflow steps and chats, helpers, scratch chats or
other agents than Claude, and not where the project's switch is off. The switch shows for every
project, not only git ones.

## 2. A folder that is not a git repository becomes one

- The split's own approval card also says that the folder becomes a git repository. No other
  question is asked.
- Once approved, before the parts start, Zomfy in the project folder:
  1. runs `git init`;
  2. writes a `.gitignore` when there is none, leaving out common secrets and heavy outputs:
     `.env*`, `.venv/`, `venv/`, `node_modules/`, `__pycache__/`, build outputs (`dist/`, `build/`,
     `out/`, `target/`, `.next/`) and the like;
  3. leaves files over 50 MB out of the first commit;
  4. makes the first commit of everything else;
  5. turns the project into a git project (kind `git`) in Zomfy, its folder becoming the main
     checkout on the new branch.
- Then the split goes on as from a main checkout (3).
- When any step fails, nothing is split, and the chat is told what failed in plain words to tell
  the person; a half-made repository is left as it is, not deleted.

## 3. From the main checkout

The parts branch from the main checkout's last commit and are merged back into the branch checked
out there, so the result lands where the person runs the app. Everything else (refusals, approval,
helpers, the held folder, merges, report, recovery) is as in a worktree.

# Without worktrees

The person also wants helpers for work that does not edit the repository, research above all, and
asked for a choice between splitting into worktrees and not, rather than another
tool[^person-2026-12-24]. `split_work` takes `worktrees`, on unless it is `false`.

| | With worktrees | `worktrees: false` |
| --- | --- | --- |
| For | parts that change files | reading, comparing, looking things up, checking, work in outside services |
| Where a helper works | a worktree and branch of its own | the chat's own folder, uncommitted changes included |
| Git | needed: a folder without it becomes a repository, which the approval card says first | not needed |
| Parts | 2 to 6, each with the files it owns | 1 to 6, no files |
| The person is asked | once, on the approval card | not for the split; a helper's own commands ask as the chat's do |
| The project's files | the parts' own are changed and merged | may not be edited |
| While it runs | the chat leaves the parts' files alone | the chat works on as it likes |

- **Edits to the project are refused** for such a helper: Edit, Write and NotebookEdit in the chat's
  folder, the main checkout, every worktree of the project. The refusal tells it to put the change in
  its report. The rule belongs to the thread, so it holds when the person writes to the helper later
  and after a restart. Outside the project it may write files.
- **Shell commands** cannot be judged by path, so the helper's instructions carry the rule: change
  no file of the project, do not commit, switch branches, install packages or leave a server running.
- **Permission mode:** the chat's own. In plan mode, where a split into worktrees is refused, this
  one runs, its helpers in the default mode: finding things out is what a plan needs.
- **The report** has each helper's answer in the order given and starts the chat's next turn, as
  soon as the chat itself is idle.
- **One split at a time** per chat, of either kind, and the limit of four helpers on a host counts
  both. `manage_split` shows and stops these too.
- **A restart** ends the helpers' turns. The chat's next turn names those that had finished, whose
  answers `read_session` still gives, and those cut short.

Not covered: projects of several repositories, and other agents than Claude, as for every split.

# Out of scope

- Other agents than Claude as the splitting chat.
- Splitting from a chat of another kind (managers, side chats, workflow steps, helpers, scratch).
- Converting a folder to git outside a split.

# Acceptance

- A Claude chat in a non-git project folder is offered `split_work`; after the person approves the
  card, which says the folder becomes a git repository, the folder has a `.git`, a `.gitignore`
  (unless one was there), one commit without the ignored files and files over 50 MB, the project
  shows as a git project, and the parts run and merge into it.
- A Claude chat in a git project's main checkout is offered `split_work`; its finished parts are
  merged into the branch checked out there.
- Managers, side chats, workflow steps, helpers and scratch chats are not offered `split_work`
  anywhere; a project with the switch off is not offered it.
- A declined card leaves a non-git folder untouched.
- A folder that holds a repository, or lies inside one, is refused without being changed.
- A split cut short by a restart during the setup is reported, and the next split finishes the
  setup.
- New threads in a project made git by a split start in its main checkout until the person turns
  on `New threads get a worktree of their own`.

# Decisions

The person took every recommendation on 2026-12-11[^person-2026-12-11]:

1. **Uncommitted changes in the main checkout when splitting.** Today's refusal stays: the chat
   commits only changes it made itself, and asks the person about any others. Zomfy never stashes
   or commits them on its own.
2. **The person editing in the main checkout while parts merge.** Today's checks stay (no merge
   over tracked changes, git refuses to overwrite untracked files, a merge that fails is aborted).
   The "commit first" turn commits only changes the chat made; when others are left, nothing is
   merged and the report tells the chat to ask the person when to merge.
3. **Merging into whatever branch is checked out**, `main` or `development` included: it is where
   the person chose to work. The approval card names the branch the parts merge into.
4. **Several repositories.** Zomfy never runs `git init` in a folder that holds a repository, or
   in one inside a repository. A project with `repos` is not offered `split_work` until multi-repo
   splitting ([multi-repo-projects](multi-repo-projects.md)) is built; a folder holding
   repositories is refused with the reason.
5. **Other hosts.** The project's own host runs every step, as for worktrees. Where git is missing
   the split is refused with that reason.
6. **The approval card** adds one line with a git mark, "This folder becomes a git repository", and
   the files over 50 MB left out, when there are any. The `.gitignore` is not listed on the card;
   the chat's report names what was left out.
7. **Ignored files the parts need.** The folder's ignored `.env*` files are copied into each part's
   worktree, as `.claude/settings.local.json` is; large files are not copied, and the helper's
   prompt names them.
8. **Large files later** are added to the `.gitignore` under a comment saying Zomfy left them out
   for size, so they do not show as new files forever.
9. **Git identity and branch name.** The branch is the person's `init.defaultBranch`, else `main`.
   When no `user.name` / `user.email` is set, the repository gets a local one (`Zomfy`,
   `zomfy@localhost`), and the report says so; the person's global config is not touched.
10. **New threads after the project becomes git.** A project made git by a split keeps starting new
    threads in its main checkout. Project Settings has a switch for it on every git project
    (`New threads get a worktree of their own`), off for such a project and on for the others.
11. **A restart during the setup.** Each step checks before it acts (`.git` there, `.gitignore`
    there, a first commit there), so a split cut short by a restart says so, and the next split
    picks up where the setup stopped.
12. **The project's split switch** (`Agents can split work into parallel worktrees`) shows in
    Project Settings and the project panel for every project, not only git ones.

# As built

Built on `feat/split-work-anywhere` (2026-12-11).

- **Where it lives.** `split-setup.ts` checks a split in any folder before the card and readies its
  plan after it; `split-repository.ts` makes a folder a repository; `part-worktree-files.ts` copies
  the ignored files a part needs (the person's `.claude/settings.local.json`, moved there from the
  coordinator, and the folder's `.env*`); `ProjectRegistry.becomeGit` turns the project git and sets
  `newThreadWorktrees: false`. `listWorktrees` and `gitUserName` moved from the registry into
  `git-cli.ts` with the other git queries. The card's facts travel in the request's input under
  `zomfySplitFacts` (`SplitApprovalFacts` in the protocol).
- **One refusal more than decided:** a home folder or the root of a drive is never made a
  repository; the chat is told to move the work into a folder of its own.
- **`.gitignore`.** Zomfy's own starts with a line saying Zomfy wrote it; `.env.example` stays
  tracked. Files over 50 MB are listed under Zomfy's heading in it, appended to the person's own
  `.gitignore` when there was one. The card's preview of them looks through the folder before git
  exists, skipping the folders the new `.gitignore` leaves out.
- **Where the switches are.** `Agents can split work into parallel worktrees` shows in Project
  Settings and the project panel for every project. `New threads get a worktree of their own` sits
  in Project Settings for git projects only, and the panel's worktree section shows where new
  threads start. It governs threads the person starts from New thread; threads agents start
  (`create_session`, `create_worktree`) are as before.
- **Checked:** tests with real git in temporary folders (making a repository, its `.gitignore`,
  large files, identity and branch, refusals, a restart midway; splitting from the main checkout and
  from a non-git folder, merging back, the person's edits left unmerged) and fake helpers; on screen
  in a preview, the card for a new repository and for a main checkout (dark and light), the project
  panel, and Project Settings for a git and a folder project, the folder project's switch saved off.
  **Not checked:** a split run end to end by a live Claude chat, and other hosts (WSL, SSH).

Without worktrees, built on `feat/ask-helpers` (2026-12-24).

- **Where it lives.** `split-in-folder.ts` reads the request, writes the helpers' instructions and
  the report; `SplitCoordinator` runs it beside the other splits, under the chat instead of the
  folder. `WorktreeClaims.guards` refuses the edits, for the threads `splits.json` lists as `readers`.
- `split-kept-parts.ts`, `split-notes.ts` and `manager-split-tools.ts` were taken out of the files
  they had outgrown, unchanged.
- **Checked:** tests with fake helpers in a folder that is not a repository, and in a preview with
  live Claude chats in such a folder: two helpers started with no approval, tried an edit each, were
  refused and said so, and the chat's next turn compared their answers; the folder was unchanged.
  **Not checked:** other hosts (WSL, SSH), and a real restart while helpers run (tests only).

[^split-work]: split-work.ts: one split, from plan to report
[^split-coordinator]: split-coordinator.ts: who may split, holds, recovery, tidy
[^person-2026-12-11]: The person's request and choices, 2026-12-11
[^person-2026-12-24]: The person's request, 2026-12-24
