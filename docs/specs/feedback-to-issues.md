---
type: Spec
title: Feedback becomes GitHub issues — the comment tool in the app, and an issue composer
description: The feedback overlay ships in the app as a developer tool the person turns on in Settings; after marking the screen, its issue composer turns the comments into one or more GitHub issues of Zomfy's repository, any comment in any issue, from the repository's issue template with each comment's screenshot and the environment filled in, created with the GitHub CLI as the account the person picks, and the images pushed to a branch of their own.
status: stable
x-zomfy-implementation: done
tags: [desktop, daemon, feedback, github, settings]
generated: { by: "claude-code/opus-5.5", at: "2026-12-07T00:00:00Z" }
sources:
  - { id: overlay, resource: "/specs/dev-feedback-overlay.md", title: "Spec: the dev feedback overlay" }
---

# Problem

Problems with Zomfy reach the repository as pull requests or as issues written by hand in the
browser, each screenshot pasted one by one. The person decided (2026-12-07) that problems are to be
reported as issues rather than pull requests, and asked for the way to be short: mark the screen
with the comment tool, then turn the comments into issues, several at once, a comment in as many
issues as it concerns (issue 1 from comments 1 and 2, issue 2 from 1 and 3, issue 3 from 4). The
comment tool exists only in the dev server today ([the dev feedback overlay](dev-feedback-overlay.md)),
so people using the installed app, who find most problems, cannot use it.

# What it does

## The tool in the app

- **Settings › General › Developer tools** has one switch, off by default. On, a button sits
  beside the Settings gear in the title bar; it toggles feedback mode, as the overlay's own
  floating button does in the dev server. Ctrl+Shift+. works whenever the tool is on.
- The overlay is the same as in the dev server (pins, drawings, comments, several screens; see
  [the overlay](dev-feedback-overlay.md)). Its code loads only once the switch is on.
- What a production build cannot know is left out: a pin there has its selector, text, box and
  styles, but no React component or `file:line`.
- In the dev server the tool is always there, as today.

## From comments to issues

The toolbar's Send gains a second action, **Issues** (an issue icon); in the installed app it is
the only one, since no chat asked for the feedback. It opens the **issue composer** over the app:

- **Left, the comments**: one card per mark, its number, the crop of its element (or of its view
  around a drawing) and its comment, editable.
- **Right, the issues**: one draft to start with, `+` adds another, × drops one. Each draft has
  - a title;
  - the template's sections to write (below);
  - a row of the comment numbers, each a toggle: pressed puts that comment in this issue. Any
    comment can be pressed in any number of drafts, so the cards show, under each, the drafts it
    is in;
  - the generated part, previewed as it will read: each pressed comment's image and text, then the
    environment.
- A comment in no draft is dimmed; a draft with no comment and no text cannot be created.
- **Create** creates every draft, in order. Each turns into its issue's number and link as it is
  made; a draft that fails stays with its error, to be fixed and created again. The bundle stays
  on disk until the composer is closed with every draft made.

## The issue body

The repository's template `.github/ISSUE_TEMPLATE/zomfy-feedback.md` (read from the default branch
when the composer opens) gives the title prefix, labels and the sections the person fills in. The
composer appends two sections it writes itself:

- **Screenshots and comments**: for each comment in the issue, its number, its image (none when its
  capture failed or took too long) and its text.
  The image is the crop (an element and a margin, or a drawing's view cut to its marks with a
  margin), never the full window, so what is published is what was marked; a toggle on the card
  switches that comment to its whole view when the context matters.
- **Environment**: Zomfy's version, the OS, the host kind, theme, window size, the page and the open
  layer, and in a dev build each pin's component and `file:line`.

A repository without the template gets the two generated sections under the title, nothing more.

## Images

The GitHub CLI cannot attach images to an issue, so the images are pushed to a branch kept for them
and linked from the body:

- In Zomfy's repository, branch `issue-assets`, when the signed-in account can push there.
- Otherwise in the account's fork (made with the CLI when there is none), branch `issue-assets`.
- Path `<yyyy-mm-dd>/<bundle id>/<comment number>.png`. The branch has no parent and holds only
  images; nothing is ever merged from it.
- The body links `https://raw.githubusercontent.com/<owner>/<repo>/issue-assets/<path>`, which
  GitHub shows inline.

Before Create, the composer shows exactly the images that will be published, at the size they will
have; that view is the check.

## The GitHub CLI

- Runs on the computer the window is on, through its daemon.
- **The account is picked** beside Create: a menu of the GitHub accounts `gh` is signed in to on
  this computer (`gh auth status`), each with its avatar and login; `Add account` opens a terminal
  tab with `gh auth login`. The first time, `gh`'s active account is picked; after that, the last
  one used (kept in Settings).
- Zomfy uses the picked account for its own commands only (`GH_TOKEN` from `gh auth token --user
  <login>`); it never switches `gh`'s active account, so terminals and agents keep theirs.
- Where the images go (the repository's branch or the account's fork) follows the picked account.
- Not installed, or no account signed in: the Create button shows the state in the error colour and
  opens a terminal tab with `gh auth login`.
- The target is Zomfy's own repository, `tsubasa-km/zomfy`, built into the app.

# How

- The overlay moves from `src/dev/feedback/` into a feature of the app, loaded on demand; the dev
  server's Vite plugin that saved bundles and sent the summary to a chat is replaced by daemon
  methods (save a bundle, send its summary to a chat), so the dev server and the installed app take
  one path.
- Daemon: a `github-issues` module that reads the template, pushes the images (contents API on the
  `issue-assets` branch, created orphan when missing; the fork made when needed) and creates the
  issues (`gh issue create --body-file`), each step reported back as it ends.
- Protocol: the methods for the bundle, the template, and creating one issue; one commit on its own.
- Settings: the switch, and the title bar button.

# Acceptance

- With the switch off, the installed app shows no button and loads none of the tool.
- Marks on two screens, then Issues: the composer shows a card per mark; issue 1 with comments 1
  and 2, issue 2 with 1 and 3, issue 3 with 4 are created, each with its images and comments under
  the template's sections and the environment.
- An account without push access gets the images on its fork's `issue-assets` branch, the fork made
  when missing; the owner's go to the repository's own branch.
- A failed draft stays with its error and is created on a second Create; the others are not made
  twice.
- No signed-in `gh`: Create shows the error state and opens `gh auth login` in a terminal tab.
- With two accounts signed in, the issues are made by the picked one, whichever `gh` has active,
  and `gh`'s active account is the same afterwards; the next composer starts with the last pick.
- In the dev server, Send to the chat still works, now through the daemon.
