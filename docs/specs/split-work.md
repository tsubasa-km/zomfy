---
type: Spec
title: Split work from any of the person's own chats
description: "split_work runs a large task's parts at the same time, each by a helper in a worktree of its own, and merges them back in order; it is offered to every person's own Claude chat in a project folder, and a folder that is not a git repository becomes one when the person approves the split."
status: draft
x-zomfy-implementation: planned
tags: [split-work, helpers, worktrees, git, daemon, manager-tools]
generated: { by: "claude-code/opus-5.5", at: "2026-12-11T00:00:00Z" }
sources:
  - { id: split-work, resource: "repository file packages/daemon/src/split-work.ts", title: "split-work.ts: one split, from plan to report" }
  - { id: split-coordinator, resource: "repository file packages/daemon/src/split-coordinator.ts", title: "split-coordinator.ts: who may split, holds, recovery, tidy" }
  - { id: person-2026-12-11, resource: "decisions given by the person on 2026-12-11", title: "The person's request and choices, 2026-12-11" }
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

# Open questions

Not decided by the person; each with a recommendation.

1. **Uncommitted changes in the main checkout when splitting.** In the main checkout they are often
   the person's own. *Recommendation:* keep today's refusal; the chat commits only changes it made
   itself, and asks the person about any others. Zomfy never stashes or commits them on its own.
2. **The person editing in the main checkout while parts merge.** Zomfy holds only chat turns; the
   person's editor and terminals keep writing. *Recommendation:* keep today's checks (no merge over
   tracked changes, git refuses to overwrite untracked files, a merge that fails is aborted). In the
   main checkout, the "commit first" turn must not commit changes the chat did not make: if they are
   there, nothing is merged and the report tells the chat to ask the person when to merge.
3. **Merging straight into `main` or `development`.** From the main checkout the parts land on
   whatever branch is checked out, perhaps a protected one. *Recommendation:* merge there anyway;
   it is where the person chose to work. The approval card names the branch the parts merge into.
4. **Several repositories.** A project with `repos`, or a non-git folder that holds git
   repositories (`nestedRepos`), would swallow them into a parent repository on `git init`.
   *Recommendation:* never `git init` a folder that holds a repository; such a project is offered
   `split_work` only once multi-repo splitting ([multi-repo-projects](multi-repo-projects.md)) is
   built, and until then the tool says why.
5. **Other hosts.** *Recommendation:* the project's own host runs every step, as for worktrees
   today. A host without git is not offered `split_work`, and the chat can say why when asked.
6. **What the approval card shows for a new repository.** *Recommendation:* one added line with a
   git mark, "This folder becomes a git repository", and when there are any, the files over 50 MB
   left out. No `.gitignore` listing on the card; the chat's report names what was left out.
7. **Ignored files the parts need.** The new `.gitignore` leaves `.env*` and the large files out of
   the parts' worktrees, so a part may not run there. *Recommendation:* copy the main checkout's
   ignored `.env*` files into each part's worktree, as `.claude/settings.local.json` is copied
   today; large files are not copied, and the helper prompt names them.
8. **Large files later.** Left out of the first commit only, they show as new files forever.
   *Recommendation:* add them to the new `.gitignore` under a comment saying Zomfy left them out
   for size.
9. **Git identity and branch name.** A host may have no `user.name` / `user.email`, and `git init`
   may name the branch `master`. *Recommendation:* use the person's `init.defaultBranch`, else
   `main`; when no identity is set, set a repository-local one (`Zomfy`, `zomfy@localhost`) and say
   so in the report, without touching the person's global config.
10. **New threads after the project becomes git.** In a git project a new thread may start in a
    worktree of its own, which would change how the person works there.
    *Recommendation:* a project made git by a split keeps starting new threads in its main checkout
    until the person changes it.
11. **A restart during the setup.** *Recommendation:* each step checks before it acts (`.git`
    there, `.gitignore` there, a commit there), so a split cut short reports it, and the next split
    picks up where the setup stopped.

[^split-work]: split-work.ts: one split, from plan to report
[^split-coordinator]: split-coordinator.ts: who may split, holds, recovery, tidy
[^person-2026-12-11]: The person's request and choices, 2026-12-11
