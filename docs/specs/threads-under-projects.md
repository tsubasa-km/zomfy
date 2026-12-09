---
type: Spec
title: The thread list is a stack of project cards
description: The left sidebar is a stack of cards, one per project and one for threads of no project, newest activity first, each holding its threads (pinned first, then most recent activity); rows keep their turn-taking marks, a thread that needs the person glows under the same rule as its composer, and a folded card glows when one of its threads does.
status: stable
x-zomfy-implementation: done
tags: [desktop, sidebar, chat]
generated: { by: "claude-code/opus-5.5", at: "2026-11-27T15:00:00Z" }
---

# Problem

The sidebar's thread list was one flat list cut by whose turn it is
([turn-taking-states](turn-taking-states.md)): Needs your answer, Your turn, Working, Quiet. With
several projects open the person looks for "the billing thread" by its project first, and a flat
list mixed every project in every group. A first version grouped the threads under plain project
header rows with an indented list; read on screen, the projects did not separate well, and a
thread waiting for the person was only a small mark among many.

# What it does

The list is a stack of **project cards**, each holding its threads. There is no grouping or
ordering by turn-taking state anywhere in the list, and no View options menu: what the list holds
is fixed (below).

From top to bottom:

1. One card per **project**, and a **No project** card for quick threads and other threads of no
   project (shown only when it has threads), stacked **newest first**: by the latest activity (a
   turn started or ended, else the thread made) among the card's threads and the threads under
   them. The No project card sorts among the projects the same way. Cards with no thread come
   after, in the project order the sidebar keeps (the person's drag order, `projectOrder`, else the
   hosts' order). Pinning a thread keeps it first inside its card; it does not lift the card.
   This replaces the first rule that cards kept a fixed order: the project being worked on now is
   the one the person looks for.
3. **Archived**, its own shelf (not a card), **fixed at the foot of the sidebar**, outside the
   scrolling list: only the cards scroll, and the shelf stays in place however long or short the
   list above is. Unfolded, the shelf scrolls on its own within at most 40% of the sidebar. A
   hairline across the sidebar's full width on the shelf's top edge, and a surface a shade
   recessed from the sidebar's, set the shelf apart from the cards: an archived row never reads as
   one of the threads above it (issue #45). No heading or words are added.

## A card

### Open in a pane

A card whose project has a workspace showing in a pane of the window (its set is the pane's, see
[panes-as-workspaces](panes-as-workspaces.md)) carries a bar along its left edge in the highlight
colour: solid for the focused pane's project, faint for a project another pane shows. Cards of
projects no pane shows have none. No words; the bar's tooltip is not needed, the panes show the
project's tabs.

- A contained region: a subtle surface (`--card`), a 1px border, rounded corners; cards stacked
  with a small gap, compact padding.
- Its top row: the fold chevron, the project's colour badge (its initials on the colour every row
  of that project used to carry; a hollow dashed square for No project), the project's name, its
  thread count, and on hover `+` (new thread in the project) and the project's actions.
- Inside, its threads (of all its workspaces, worktrees included): **pinned threads first**, in pin
  order, **then the rest by most recent activity** (when a turn last started or ended). Helpers and
  workflow steps stay folded under the thread they work for, as before. Pinning no longer moves a
  thread out of its card; the pin shows on the row.
- Each row keeps its turn-taking mark in its corner: the question bubble (Needs your answer, a red
  alert for a failed turn), the green dot with a halo (Your turn), the spinner (Working), the yellow
  Activity mark (Background work running), nothing on a Quiet row, which stays one grey line. No
  state is named in words; the name is the mark's tooltip.
- Rows do not repeat their project's name; a worktree's branch stays on its row.
- A card holds threads only. A worktree no thread works in has no row in the list: it is reached
  from the card's "…" menu, under Branches with no thread (a branch mark and each worktree's branch;
  choosing one opens it, its bin opens the usual Delete confirmation), which is absent when every
  worktree has a thread ([projects-across-hosts](projects-across-hosts.md)). A project with no
  thread is its card's header alone, with nothing under it.

### Hosts are the threads', not the cards'

A card is a project, not a project on a machine: a project set up on several hosts is **one card**
(one catalog project, [projects-across-hosts](projects-across-hosts.md) says when two host
projects are one), holding the threads of every host. The card shows no host name or badge.

Where a thread runs is the thread's: when the card's project is on more than one host (for No
project, when its threads run on more than one host), each row carries a small mark of its host
before its corner mark, the same machine icon as the New thread screen's host chip (monitor for
this computer, penguin for WSL or Linux, server for others), its tooltip the host's name. A card
on one host shows no host mark. The hover card beside a row still names its host when it is not
the default host.

## The thread that needs the person glows

A row glows exactly when its thread's composer or waiting card would
([composer-waiting-glow](composer-waiting-glow.md), one predicate for both): when a question, an
approval or a split confirmation waits in it (its own or a helper's under it), or when it is the
person's turn. The glow is the composer's (`data-waiting-glow`, the `chatWaitingGlow` setting:
Rainbow by default, Accent pulse, Static outline, Off), still under reduced motion. A failed turn
keeps its red alert and does not glow, as in the thread.

The two kinds stay told apart by the row's own mark, which the glow does not replace: the orange
question bubble for a waiting answer, the green dot for Your turn.

A **folded card** glows the same way when one of its threads glows, and its colour badge shows the
mark of its most pressing thread in the turn order (Needs your answer, Your turn, Working,
Background work running), the badge itself when every thread is quiet. Unfolded, the card does not
glow; its rows do.

## What the list holds

There is nothing to set. The list holds every thread of the window's hosts except:

- **Workflow steps** stay folded under the thread the run was started from, like helpers. A step
  thread with no such thread to sit under is left out (the Workflows page lists it), unless it
  waits for the person.
- **Bot chats** live on the Bots page; one waiting for the person shows in its card anyway.
- The floating panel's threads, which are that panel's.

This replaces the View options menu (Workflow threads, Show bot chats), whose defaults were these.

## Search, pinning, archive

- **Search** keeps only the cards with a matching thread (by title, project name or branch),
  unfolded, with the matching threads inside; a match under another thread shows beneath it,
  quieter, as before.
- A **pinned** thread sits at the top of its own card; an **archived** one only under Archived.

# What it does not do

- No moving of a card when a thread in it only changes state (a turn ending moves it, as activity).
- No groups or order by state inside a card.

# Acceptance

- With threads in several projects, each project is a card holding its threads, pinned first, then
  newest activity first, each with its turn mark; quick threads sit in their own card. The card
  with the newest activity is on top, the No project card included.
- A thread with a waiting question, and a Your turn thread, glow in the pattern Settings picks
  (none with Off), each keeping its own mark; a failed or quiet thread does not glow.
- Folding a card that holds a waiting thread makes the card glow, with the question bubble on its
  badge; a card whose most pressing thread is the person's turn glows with the green dot.
- A repository cloned by hand on this computer and in WSL is one card with no host badge; its
  rows carry the monitor or penguin mark. Detaching one copy makes it its own card again, and it
  stays so after a restart. A project on one host has no host marks.
- Search narrows the cards to those with a match; pinning puts a thread at the top of its card;
  archiving moves it to Archived.
- In light and dark, the Archived shelf's rows sit below a full-width hairline on a recessed
  surface, apart from the last card's threads, whether the list above is short or scrolls.
- `bun run typecheck` and the tests pass; the card grouping, its ordering and the glow rule have
  unit tests.
