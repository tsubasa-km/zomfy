---
type: Spec
title: The phone app catches up with Zomfy, and gets easier to use
description: An audit of what the Android app does against Zomfy's current specs, a usability review of it on screen, and the changes agreed in the order to build them, each shippable on its own, with what stays desktop-only.
status: stable
x-zomfy-implementation: in-progress
tags: [mobile, app, ui, audit]
sources:
  - id: person
    resource: "the person's request of 2026-12-13"
    title: "I want to improve the phone app: match Zomfy's current specs, and make it easy to use."
  - id: code
    resource: https://github.com/tsubasa-km/zomfy/tree/development/apps/mobile
    title: apps/mobile/app and apps/mobile/src at 2026-12-13 (b48f920c)
  - id: allowlist
    resource: https://github.com/tsubasa-km/zomfy/blob/development/packages/protocol/src/remote-devices.ts
    title: The phone's method and notification allowlist (REMOTE_METHOD_SCOPES)
  - id: screen
    resource: /specs/mobile/catch-up-2026-12/
    title: Screenshots of the app's web build at 412x915, paired with a seeded preview daemon, 2026-12-13
  - id: specs
    resource: /specs/index.md
    title: Zomfy's specs as of 2026-12-13
  - id: decisions
    resource: "the person's answers of 2026-12-13"
    title: All nine open questions answered as recommended; push only as far as it needs no Firebase project
generated: { by: "claude-code/opus-5.5", at: "2026-12-13T15:00:00Z" }
---

# Problem

The desktop app has changed a lot since the phone app's shell (M1, M2, bots) was built. Since then the
phone has mostly had renames and the Next steps card.[^code] The person wants the phone to match what
Zomfy is today and to be easy to use.[^person] The phone stays a **companion to the desktop**: you
use it away from the desk to see what needs you, read a turn's result, answer, send the next prompt
and stop a turn. You do not set things up or build things on it.

This spec has three parts: the gap audit, the usability review, and the changes in the order to
build them. Each change is small enough to ship and check on its own. The person agreed to it on
2026-12-13 (see [Decisions](#decisions)).

# What a one-handed phone user needs first

In this order:

1. **Jump to what needs me**: a question or approval, a failed turn, my turn.
2. **Read a turn's result**: the reply and its Next steps, without scrolling past the work.
3. **Answer** a question or approval with one tap, near the thumb.
4. **Send** the next prompt, or **Stop** a turn.
5. Everything else (starting a thread, workflows, computer use, the inbox) comes after these.

# Gap audit

The **Phone today** column comes from reading `apps/mobile` and from the app on screen; the specs are those listed in the index.[^code][^screen][^specs]
In **Phone should**, "yes" means the phone gets it (the change number is in the order below),
"desktop" means it stays desktop-only, and "-" means no client work is needed. A method marked
*(allowlist)* is not in the phone's allowlist yet.[^allowlist]

## Threads, turns and what needs the person

| Spec | Phone today | Gap | Phone should |
| --- | --- | --- | --- |
| [Turn-taking states](../turn-taking-states.md) | The five states are marks told apart by shape (`PhaseDot`), with a wake-up time beside the mark | **Never calls `_harness/sessions/markSeen`** (allowed under `chats:read`), so reading a thread on the phone leaves it on Your turn. No elapsed time while Working. No background-work line in the chat. Marks are 6-14 px. | yes, 1 and 2 |
| [Threads under projects](../threads-under-projects.md) | Host screen: project heading, then a card per folder, then rows by recency | No pins first, no helpers folded under their parent, no Archived shelf, no glow on rows that need the person, and empty projects are listed. Bot chats are listed in their projects; the desktop hides them unless they are waiting. | yes, 5 |
| [Child threads report home](../child-threads-report-home.md), [Finished helpers are archived](../archive-finished-helpers.md) | `parentId` is ignored, so helpers are top-level rows until the daemon archives them | Helpers should fold under their parent. A helper's ask shows on the parent. | yes, 5 |
| [Project icons](../project-icons.md) | "The phone app draws no project marks" | `Project.icon` is already in `_harness/state/get` | yes, 5 |
| [Projects across hosts](../projects-across-hosts.md) | One tree per host, reached through the Hosts screen | A project set up on two hosts shows twice, under two hosts | yes, 1 and 5 (one list across hosts) |
| [Push](push.md) | Planned, not built (M3) | No notification when the app is closed | yes, 4 |
| Inbox (`_harness/todos/*`) | None | `todos/*` not allowed *(allowlist)*. Add to Inbox is missing on Next steps. | yes, 12 |
| [Bots](../master/desktop.md) | Bots screen and Talk, per [the Master in the phone app](master.md) | Bot access requests and notices (`_harness/bots/accessRequests`, `notices`) are not allowed | later; not in this round |

## The chat

| Spec | Phone today | Gap | Phone should |
| --- | --- | --- | --- |
| [Next steps card](../next-steps-card.md) | The card has numbered actions, a command with Copy, and the agent's steps muted | The question's options are plain text (`Ship it · Wait`), not buttons that answer. The agent's steps have no "Ask to do this". No Add to Inbox. | yes, 3 (answers, Ask to do this), 12 (Inbox) |
| [Question card size](../question-card-size.md), [Waiting glow](../composer-waiting-glow.md) | The ask card is the last item of the transcript, under a heading ("エージェントからの質問" / "Approval needed"). No glow. | The card scrolls away from the thumb. A single-choice question takes two taps. The composer stays offered while a question waits. | yes, 3 |
| [Reliable Stop](../reliable-stop.md) | Stop is a button beside Send, of the same size; `session/cancel` is sent | No "Stopping…", no Stop again after 12 s, and a fresh send can flip back to Send before the host reports the turn | yes, 6 |
| [Stopped tool calls](../stopped-tool-calls.md) | Shows `failed` as a red ✗ | `harness/toolStopped` is not read, so a stopped call looks failed | yes, 2 |
| [Visible thinking](../visible-thinking.md) | Thinking is a collapsed row labelled "Thinking" | The spec leaves the phone out on purpose | phone rule, 2 (see open questions) |
| [Chat opens at the bottom](../fast-switching-and-chat-bottom.md) | `onContentSizeChange` scrolls to the end on every change | **Pulls the reader back down while a turn streams.** No stick and unstick rule. | yes, 2 |
| [Mention sigils](../mention-sigils.md), [thread and project mentions](../thread-and-project-mentions.md), [workflows in chat](../workflows-in-chat.md) | `zomfy://` links are read as plain sigil and label | A `#thread`, `#project` or `#run` cannot be tapped to open it | yes, 7 |
| Markdown in replies | Raw text: backticks, `**`, lists and tables shown as written | Replies are hard to read | yes, 2 |
| [Split work](../split-work.md) | A split's approval is a generic approval card (title and one input field) | The goal, parts, files and target branch (`zomfySplitFacts`) are not shown | yes, 3; starting a split stays agent-driven |
| [Computer use](../computer-use.md) | `SessionInfo.computerUse` is ignored | No activity mark, no Stop (`_harness/computerUse/stop` *(allowlist)*), and Deny is not put first for `harness/rejectFirst` asks | yes, 10 (see, Stop, answer); picking a window stays desktop |
| [Usage limits](../usage-limits-and-connector-icons.md), [auto-resume](../auto-resume-by-default.md) | A limit shows as a notice line | No "paused until" state on the row, and no auto-resume switch (`sessionSetAutoResume` *(allowlist)*) | yes, 11 |
| [Claude sign-in](../claude-sign-in.md) | The notice text shows | Sign in opens a terminal on the host | desktop; the phone shows the notice |
| [Background wake](../background-task-wake.md), [scheduled wake-ups](../scheduled-wake-ups.md) | The wake time shows beside the mark | No line naming the background task | yes, 2 (one line in the Working row) |
| [Rewind across compaction](../claude-rewind-across-compaction.md), [Codex fork](../codex-thread-fork.md) | None | `sessions/rewind` and `fork` are not allowed | desktop |
| [Long threads stay light](../light-long-threads.md) | Loads the whole replay with `session/load` | Paging (option C) is not built anywhere | later, with option C |
| [Turn reply after its updates](../turn-reply-after-its-updates.md), [agent secrets](../agent-secrets.md) | Transparent | - | - |

## Agents, models and new threads

| Spec | Phone today | Gap | Phone should |
| --- | --- | --- | --- |
| New thread | **Not possible** (only through a bot) | `_harness/sessions/create`, `catalog`, `chatAgents/list` and `setOptions` are already allowed | yes, 8 |
| [Per-agent settings](../per-agent-settings.md), [default models](../agent-default-models.md), [Command Code](../command-code-agent.md) and [its default model](../command-code-default-model.md), [Codex Fast mode](../codex-fast-mode.md), [effort](../composer-effort.md), [project thread defaults](../project-thread-defaults.md), [Codex/ACP parity](../codex-and-acp-parity.md) | Nothing shows which agent or model a chat uses | New thread picks the agent and model (Fast for Codex, effort); the open chat shows "Opus · High" and can change it. The settings pages stay desktop. | yes, 8 and 9 |
| [Skills and connectors in the composer](../composer-skills-and-connectors.md) | None | `chatStatus/mcp` not allowed | later: `/` commands from `availableCommands` only |
| [Workflows in chat](../workflows-in-chat.md), [workflows recover](../workflows-recover.md) | None | `_harness/workflowRuns/list`, `answer`, `stop`, `resume` and their change notification *(allowlist)* | yes, 7 (run sheet) |

## Desktop-only, and why

- **Panes, tabs and windows** ([project panes](../project-panes.md), [splitting](../splitting-panes.md),
  [drag to panes](../project-drag-to-panes.md), [pane sidebars](../pane-sidebars.md), the drawer,
  [new-tab pins](../new-tab-menu-and-pins.md), [new windows](../open-in-new-window.md),
  [sidebar pages](../sidebar-pages.md), [send and new thread](../send-and-new-thread.md)). A phone
  shows one thing at a time; a project opens as a list, not as a pane.
- **Setting up**: Settings (agents, secrets, relay, devices, title summaries, glow), adding,
  cloning and importing projects, project settings and icons, quick commands and
  [`.zomfy`](../repo-zomfy-folder.md), workflow authoring, bots setup. These are rare, sit-down tasks
  with long forms.
- **Files and terminals**: the editor, Explorer, [Run in terminal](../run-code-block-in-terminal.md),
  diffs. The phone keeps Copy for commands; terminals stay planned as M4 in
  [the overview](overview.md).
- **Rewind and fork, compact, Claude sign-in, picking a computer-use window**. They change a
  thread's history or need the host's screen.

# Usability review

The app's web build ran at 412x915, paired over the LAN route with a preview daemon seeded with five
projects. A real Claude turn was sent from the phone: a tool call, an `AskUserQuestion` answered on
the phone, and a reply with a `next-steps` block.[^screen] Not tried: an Android device or emulator
(gestures, the keyboard, the back button, the camera), push, the relay route, a plain approval card
on screen (the Write call was auto-allowed; the card was read in code), and light mode (the app is
dark only).

The findings below follow the human-first checklist, worst first.

1. **Jumping to what needs me is two screens deep and misses most of it.**
   - The first screen is Hosts. With one host it is a dead hop: the chats are one more tap away, and
     the row's text says only "接続中 · Wi-Fi" (![hosts](catch-up-2026-12/hosts.png)).
   - The 回答待ち tab counts only asks and `needs-you`. It was **empty while five threads were on
     Your turn and one had failed** (![needs you](catch-up-2026-12/needs-you-empty.png),
     ![states](catch-up-2026-12/host-tree-states.png)).
   - Its count is text in the label ("回答待ち (2)"), not a mark.
   - Reading a thread on the phone never clears its Your turn (no `markSeen`).
2. **A turn's result is buried under its work.**
   - After one short turn, six rows (thinking ×3, tool calls) came before a two-line reply
     (![result](catch-up-2026-12/chat-result.png)).
   - Markdown shows raw (backticks, `@note.txt`), and raw tool names show (`mcp__fastsh__run`).
   - While a turn streams, the list jumps to the end on every change, so the person cannot read
     earlier output.
3. **Answering is far from the thumb and takes extra taps.**
   - The question card is the last transcript item, under a word heading
     (![question](catch-up-2026-12/chat-question.png)). In a long turn it sits wherever the
     transcript ends.
   - A single-choice question needs a pick and then 回答する.
   - The composer and Send stay offered while a question waits, and nothing glows.
   - In 回答待ち, each card has an extra full-width "Open chat" button.
4. **The state of the open chat is hard to see.**
   - Working is a 10 px ring at the composer's left edge, with no elapsed time
     (![running](catch-up-2026-12/chat-running.png)).
   - Stop and Send sit side by side at the same size, so the main action while a turn runs (Stop)
     does not stand out.
   - No "Stopping…".
5. **The thread list repeats itself and hides state in small marks.**
   - Each project is an uppercase heading over a card that repeats its name ("ZOMFY" / "zomfy",
     "STOREFRONT" / "main"), and empty projects say "チャットはありません"
     (![host](catch-up-2026-12/host-tree.png)).
   - There is no project mark. Rows that need the person do not glow, and the marks are small at
     arm's length.
6. **No way to start a thread** except through a bot. A chat shows nothing of its agent or model
   (![empty chat](catch-up-2026-12/chat-empty.png)).
7. **The Next steps question cannot be answered from the card**: its options are a grey text line.
8. **Settings is a diagnostics page**: device id, scope names and route URLs as text. It is low
   priority, but it is the only other tab.

What works well: the turn-state marks are told apart by shape, live titles update, the question card
answered correctly, the Next steps card is headless and quiet for agent-only steps, and the Copy
button sits by each command.

# Proposed changes, in order

Each change ships alone, with `bun test` for its pure parts in `src/lib` and a check of the web build
against a preview daemon. New strings go into `src/lib/i18n.ts` (en and ja). Allowlist additions go
in one protocol commit before the change that uses them. Each uses the scope that already covers its
power (as `_harness/bots/chatCreate` did): reading under `chats:read`, acting under `chats:operate`.

1. **A "Now" home: everything that needs me, across hosts.**
   - The first tab becomes one list ordered by urgency, across all hosts:
     1. Needs your answer, with the question or approval card inline and answerable;
     2. failed turns;
     3. Your turn, unseen first;
     4. then Working, small and below.
   - A row is the thread's mark, its title, its project's mark, and a host mark only when there are
     several hosts.
   - Tapping a row opens the chat; the card's own buttons answer in place.
   - The tab's count is a badge mark.
   - Hosts and their connection move into Settings, with a coloured connection dot in the header
     while any host is offline.
   - Allowlist addition: `_harness/projectIcon/get` (`chats:read`), for the project's mark.
   - *Accept*: with the seeded preview, the five Your-turn threads and the failed one appear without
     opening a host.
2. **Read the result first.**
   - The phone calls `markSeen` when a chat is shown.
   - A finished turn's thinking and tool rows fold into one "N steps" row (its marks: ✓ count, ✗ if
     any failed), so the reply and the Next steps card come right after the prompt.
   - Replies render markdown: paragraphs, emphasis, inline and fenced code, lists, links, and simple
     tables as monospace.
   - Tool rows use the tool's title, not raw names.
   - Stopped calls read `harness/toolStopped` and show a grey ■.
   - The list follows the bottom only while the person is within a few px of it.
   - A Working row at the end shows a spinner, the elapsed time and the background task line.
   - Marks grow to 12-16 px.
3. **Answer near the thumb, in one tap.**
   - A waiting ask docks above the composer as a sheet, at most half the screen, folding to one line
     (as on the desktop). It glows once (accent pulse, about 2 s), then holds a static outline.
   - The word headings go: the card's colour and the question mark say what it is.
   - For a single-choice question, tapping an option answers it. Multi-choice and typed answers
     keep the Answer button.
   - While an ask waits, the composer folds behind it.
   - The Next steps question's options become buttons that send the option as the prompt (the
     pressed one stays marked). Agent steps get the "Ask to do this" play button.
   - Split approvals show the goal, the parts with their files, and the target branch. Plan
     approvals render their markdown.
   - `rejectFirst` asks put Deny first.
4. **Push (M3, already specified in [push](push.md)).** Build it as specified. Tapping opens the chat
   with its ask docked. It runs in parallel with 1-3, up to what needs the person's Firebase project
   (decision 2).
5. **The project list, like the desktop's cards.**
   - A second tab lists project cards across hosts, newest activity first.
   - Each card shows the project's icon (`Project.icon`, else initials), pinned threads first, then
     recent ones; helpers fold under their parent; a folded card shows its most pressing mark.
   - Projects with no threads stay folded at the end. Worktree names become a small suffix on rows,
     not cards. Bot chats show only while waiting, as on the desktop. An Archived row sits at the
     end.
   - A long press on a row opens a sheet with Pin, Archive and Rename (all already allowed).
6. **Stop that tells the truth.**
   - While a turn runs, Stop takes Send's place. Send comes back when the composer has text, as a
     follow-up (decision 6).
   - Stop shows "Stopping…" and offers Stop again after 12 s.
   - A prompt just sent keeps the chat Working until the host reports the turn, as
     [reliable Stop](../reliable-stop.md) does on the desktop.
7. **Links that open things, and workflow runs.**
   - `#thread` and `#project` links in replies open the thread or the project card. `#run` opens a
     run sheet (steps, the waiting question with its answer box, Stop and Resume).
   - Live runs of the open chat sit as chips above the composer.
   - Allowlist additions: `_harness/workflowRuns/list` (`chats:read`); `answer`, `stop`, `resume`
     (`chats:operate`); and the runs-changed notification (`chats:read`).
8. **Start a thread from the phone.**
   - A "+" on the project list and on a project card opens New thread: the project (preselected),
     the host when the project is on several, and the agent (Claude Code, Codex, OpenCode, Command
     Code, Antigravity, as `_harness/chatAgents/list` reports them, with their icons).
   - The model comes from `_harness/sessions/catalog` with the project's and host's defaults
     preselected. Fast shows for Codex models that offer it, plus effort.
   - Then the first message. It uses `_harness/sessions/create` with `threadOptions`, all already
     allowed. Worktree choice follows the project's own new-thread setting.
9. **The open chat names its agent and model.**
   - A chip in the chat header shows the agent's icon and "Opus · High" (Fast when on).
   - Tapping it changes the model, effort or permission mode for the next turn through
     `_harness/sessions/setOptions` (allowed).
10. **Computer use: see it and stop it.**
    - A screen mark on rows and in the chat header while `computerUse.activity` is acting or asking.
    - A Stop in the chat that calls `_harness/computerUse/stop` *(allowlist, `chats:operate`)*.
    - Picking a window stays on the desktop.
11. **Usage limits.**
    - A limited chat's row shows the reset time beside its mark.
    - The chat shows the auto-resume switch (`_harness/sessions/setAutoResume` *(allowlist,
      `chats:operate`)*).
12. **Inbox.**
    - The Now tab gets the Inbox below the threads: open items with check-off, and an item's link
      opens its chat.
    - Next steps actions get Add to Inbox.
    - Allowlist additions: `_harness/todos/list` and `changed` under `chats:read`, `add` and
      `update` under `chats:operate`.
13. **Offline reading** (already in [the app spec](app.md), not built): cache the lists and the last
    transcript of recent chats.

# Non-goals

- Anything in "Desktop-only, and why" above.
- iOS, tablets, the Play Store (unchanged from [the overview](overview.md)).
- Composer chips and pickers for `@` files and `$` skills on the phone in this round.

# Decisions

Taken by the person on 2026-12-13, all as recommended, with building to start from change 1:[^decisions]

1. **"Now" replaces Hosts as the first screen.** Hosts and their connection move into Settings. An
   offline host shows as a dot in the header.
2. **Push runs in parallel with 1-3, only as far as it needs no Firebase project or FCM
   credentials.** The person has not set those up, and no external account or project is created
   for this. The parts that can be built and tested now:
   - the daemon's push rules;
   - the Worker's sender against a mocked Expo API;
   - token registration on the daemon side;
   - the app's notification channels and its tap-to-open routing.

   The person must still provide:
   - a free Expo account with the app's EAS project (it exists, `owner: tsubasa-km`);
   - a free Firebase project with an Android app for `dev.zomfy.app`, and its `google-services.json`;
   - the FCM v1 service-account key uploaded to the Expo project;
   - a development build (`eas build --profile development`) installed on the phone.

   The app can get an Expo push token only after all of this.
3. **Thinking on the phone folds into the "N steps" row.** The desktop's thinking setting does not
   apply to the phone.
4. **Markdown uses a small renderer in `src/ui`**, with no new dependency, for the subset in
   change 2.
5. **New phone methods join the allowlist under the existing scopes**: reading under `chats:read`,
   acting under `chats:operate`. Phones paired before keep working without pairing again.
6. **Send while a turn runs**: Stop takes Send's place while the composer is empty. With text, Send
   stays and sends a follow-up the way the desktop does.
7. **Pin and archive use a long-press sheet first.** Swipe may come later.
8. **Glow on the phone is one accent pulse of about 2 s, then a static outline**, with no setting on
   the phone.
9. **Terminals (M4) stay deferred.**
10. **One card per host project for now** (2026-12-14, taken provisionally on the recommendation,
    to be confirmed with the person). The same project on two hosts shows as two cards, each with
    its host's name. Merging them needs the desktop daemon's project catalog on the phone, with its
    host ids mapped to the phone's paired hosts. Revisit when phones reach WSL or SSH hosts through
    the desktop.

As built for change 1: until change 5, the second tab, **Projects**, shows the host tree that the Host
screen showed, opening it directly when there is one host. Showing the project's mark needs
`_harness/projectIcon/get` on the allowlist under `chats:read` (decision 5).

# Implementation status

- **Change 1, the Now home: done** on `feat/mobile-now-home`.
  - `src/lib/now-list.ts` orders the list and computes the tab's badge. Helpers fold into the thread
    that started them, with `foldedTurnPhase`.
  - `src/lib/project-icons.ts` gives the initials and colour, and caches icons per host, project and
    icon choice.
  - Screens: `app/index.tsx` (Now), `app/projects.tsx` (Projects), Settings with `src/ui/HostStatus.tsx`.
    `src/ui/HostTree.tsx` is shared by Projects and the Host screen. `app/needs-you.tsx` is gone.
  - The protocol allows `_harness/projectIcon/get` for phones only without a `choice`
    (`REMOTE_METHOD_PARAMS`, [pairing](pairing.md)).
  - Checked in the web build against the seeded preview:
    - the failed thread, five Your-turn threads and a background thread showed without opening a
      host ([now](catch-up-2026-12/now.png));
    - a live question showed at the top under its thread's row, with the badge at 2, and was answered
      in place ([now-ask](catch-up-2026-12/now-ask.png));
    - the playground's own icon showed as its mark;
    - with the phone listener off, the header showed the offline dot
      ([now-offline](catch-up-2026-12/now-offline.png)), and Settings showed the host offline with
      Retry now.
  - Not checked: several hosts (the host name on rows and the Projects host list), and a real phone.
  - With the host offline, Now is empty, because the lists are not cached yet (change 13).
- **Change 2, read the result first: done** on `feat/mobile-read-result`, built on change 1.
  - The chat calls `_harness/sessions/markSeen` when shown (`needsMarkSeen`, as the desktop's
    `noteChatSeen`).
  - `shownItems` folds a finished turn's thinking and tool calls into one steps row where the first
    was. The row shows ✓, ✗, ■ and ∴ with counts and opens to the steps.
  - `src/lib/markdown.ts` and `src/ui/Markdown.tsx` draw the subset. Only http(s) and mailto links
    open.
  - MCP tools read as "server · tool". `harness/toolStopped` reads as a grey ■.
  - `workingLine` shows a spinner with the elapsed time, or the background task.
  - `src/lib/follow-bottom.ts`: the chat follows its end while the person is within 24 px of it, stops
    only when they scroll up, and follows again when they send. It jumps past the end, which the
    scroll view clamps, instead of using `scrollToEnd`: on screen `scrollToEnd` landed short and
    sometimes above where the list was, because the list's own measure of its length lags.
  - Marks are 12-16 px.
  - Checked in the web build against the seeded preview:
    - after opening a Your-turn thread, Now showed it seen: no longer bold, and after the unseen ones
      ([now-after-seen](catch-up-2026-12/now-after-seen.png));
    - a reply with a heading, a list, inline code and a code block rendered, under a "✓ 2 ∴ 1" steps
      row ([read-result](catch-up-2026-12/read-result.png)), which opened to its steps
      ([read-steps-open](catch-up-2026-12/read-steps-open.png));
    - the Working line showed a spinner and 0:05 ([read-working](catch-up-2026-12/read-working.png));
    - a `sleep 90` stopped from the phone showed ■ 1 ([read-stopped](catch-up-2026-12/read-stopped.png));
    - measured scroll positions: opened at the end (704/704), followed a turn (777/777), stayed at the
      top when scrolled up during a turn (0/1322), and came back to the end on send (1002/1002).
  - Not checked: Android's own scroll view (the clamp past the end is Android ScrollView's
    behaviour, not yet seen on a device), and long replies with tables on a narrow screen.
- **Change 3, answer near the thumb: done** on `feat/mobile-answer-near-thumb`.
  - `src/ui/AskDock.tsx` docks a chat's waiting asks above the composer, at most half the screen.
    The first ask glows (`src/ui/Glow.tsx`: two pulses in about 2 s, then a static accent outline).
  - A grip folds the dock to one line in the question colour (a "?" mark, the question, "1/N"). The
    composer is hidden while the dock is open and comes back when it is folded. A new ask unfolds it.
  - `src/ui/AskCard.tsx` has no heading words. `src/lib/ask-view.ts` orders options allow first, or
    reject first for `rejectFirst`.
  - A split shows "Split this work into N parts?" with ⎇ its branch, the new-repository flag, the
    files left out, the goal and each part with its files. A plan approval renders its Markdown.
  - A single-choice question answers on a tap. Typing an answer, or a multi-choice question, brings
    back the Answer button.
  - The Next steps question's options are buttons that send the option as the prompt. The answer
    stays marked, and the card's `followUp` (the next prompt) marks it after a reload. The agent's
    steps get "Ask to do this" (▶, then ✓) when nothing waits on the person, sending the desktop's
    prompt.
  - Found on screen and fixed: a turn waiting on a question has status `needs-you`, not `working`,
    so its steps folded into an empty row. A waiting turn now stays open, and open calls count as
    "…" in a steps row.
  - Checked in the web build against the seeded preview, with real Claude turns:
    - the dock above a hidden composer ([answer-dock](catch-up-2026-12/answer-dock.png)), folded
      with the composer back ([answer-dock-folded](catch-up-2026-12/answer-dock-folded.png));
    - "Pro" answered with one tap, and the turn went on;
    - a Next steps answer sent "Ship it" and stayed marked
      ([answer-next-steps](catch-up-2026-12/answer-next-steps.png));
    - "Ask to do this" sent its prompt and turned to ✓ ([answer-ask-to-do](catch-up-2026-12/answer-ask-to-do.png));
    - a real split_work approval with its branch, the new-repository flag and two parts
      ([answer-split](catch-up-2026-12/answer-split.png)), declined with Don't split.
  - Not checked on screen: a `rejectFirst` ask (only computer use's password typing sends one; the
    order is covered by tests), a plan approval, the glow's shadow on Android, and the dock with the
    keyboard open on a device.
- **Change 4, push: built up to the Firebase setup** on `feat/mobile-push-groundwork`. What was
  built and checked, and what the person must provide before a phone gets its first push, are in
  [push](push.md#implementation-status).
- **Change 5, project cards: done** on `feat/mobile-project-cards`.
  - `src/lib/project-cards.ts` makes one list of cards across every paired host, a card per host
    project plus one per host for chats in no project:
    - newest activity first, with projects that have no threads at the end, folded;
    - in a card, pinned threads first in the order they were pinned, then the most recent;
    - helpers as rows under the thread that started them, lifting its mark;
    - a worktree's name as a muted suffix on the row;
    - bot chats only while they need the person, and no workflow steps;
    - one Archived shelf at the end, across hosts.
  - `src/ui/ProjectCards.tsx` draws it for the Projects tab, and for one host on the Host screen.
    - A card's header folds it; folded, it shows the mark of its most pressing thread, with the
      same shape as that thread's row (`PhaseDot` with the lifted phase).
    - The host's name shows on a card only when there are several hosts.
    - A host that is not connected shows its status card with Retry now at the top. The Bots row
      follows the cards.
  - A long press on a row opens `src/ui/ThreadSheet.tsx`: Pin or Unpin, Archive or Unarchive, and
    Rename. These use `_harness/sessions/setPinned`, `setArchived` and `rename`, already allowed
    under `chats:operate`.
  - `src/ui/HostTree.tsx` and `hostTree()` are gone.
  - Checked in the web build against the seeded preview:
    - the cards, newest first, with the empty project folded and Bots and Archived at the end
      ([cards](catch-up-2026-12/cards.png), [cards-end](catch-up-2026-12/cards-end.png));
    - a long press opening the sheet ([cards-sheet](catch-up-2026-12/cards-sheet.png)) and pinning
      a thread to its card's top;
    - a folded card showing its failed thread's red square
      ([cards-folded-pinned](catch-up-2026-12/cards-folded-pinned.png));
    - archiving moving a thread to the shelf ([cards-archived](catch-up-2026-12/cards-archived.png));
    - a rename saved on the host.
  - **As built, not across hosts as one card.** The same project on two hosts is still two cards,
    each with its host's name. The desktop knows which host projects are one project from its
    project catalog. Only the desktop's own daemon keeps that catalog, keyed by the desktop's names
    for its hosts. A phone pairs with each daemon on its own, and `_harness/projectCatalog/list` is
    not on its allowlist. Merging would need that method for phones, plus a way to match the
    catalog's host ids to the phone's paired hosts. Decided provisionally on 2026-12-14: one card
    per host project for now (decision 10).
  - Not checked: several paired hosts on screen (the merge and host-name logic is covered by
    tests), and a long press on a device.
- **Change 6, Stop that tells the truth: done** on `feat/mobile-reliable-stop`.
  - `src/lib/turn-control.ts` holds the rules:
    - a prompt this phone sent shows the chat working until the host reports the turn, or the
      request settles, so Stop does not flip back to Send;
    - Stop says "Stopping…" until the turn ends, and offers Stop again after 12 s;
    - while a turn is on, Stop takes Send's place, and with something written the send button reads
      Queue;
    - queued follow-ups go out when the turn ends by itself, and back to the composer, ahead of what
      is written there, when it is stopped or fails.
  - The app model owns that state (`turns`, `stop()`, `givenBackTexts`). `PromptQueue.flush` skips a
    chat whose turn is on, and `take` returns a chat's queued prompts.
  - **Fixed on the way:** before this, a message sent during a running turn went out at once as
    `session/prompt`. The daemon replaces the running turn for such a prompt (as the desktop's
    "send now" does), so a follow-up from the phone cut the turn short. It is now queued behind the
    turn, as on the desktop.
  - Checked in the web build against the seeded preview, with real turns:
    - Stop alone while the composer was empty ([stop-only](catch-up-2026-12/stop-only.png));
    - Stop and Queue with text written ([stop-and-queue](catch-up-2026-12/stop-and-queue.png));
    - the queued chip ([stop-queued](catch-up-2026-12/stop-queued.png)), sent by itself when the
      turn ended ([stop-follow-up-sent](catch-up-2026-12/stop-follow-up-sent.png));
    - Stop with a follow-up queued, which came back into the composer once
      ([stop-given-back](catch-up-2026-12/stop-given-back.png));
    - "停止中…" (Stopping…) recorded on the button after Stop. Claude's turn ends within a fraction
      of a second, too fast for a screenshot.
  - Not checked on screen: the 12 s "Stop again" (covered by tests), and an agent slow to wind down.
- **Change 7, links that open things, and workflow runs: done** on `feat/mobile-links-and-runs`.
  - **Protocol.** Phones may call `_harness/workflowRuns/list` and hear `_harness/workflowRuns/changed`
    under `chats:read`, and call `answer`, `stop` and `resume` under `chats:operate`. Starting, saving
    and merging runs stay on the desktop.
  - **Links.** `src/lib/markdown.ts` reads a `[label](zomfy://<kind>/<ref>)` mention in a reply or a
    Next steps card as its sigil and label and keeps what it names.
    - `src/ui/Markdown.tsx` draws it as an accent chip, tappable where the chat can open it
      (`MentionContext`): a thread of this host opens its chat; a project opens Projects with that
      card open, outlined and scrolled into view (`cardNamed`); a run opens its sheet.
    - Other kinds (files, branches, skills…) are drawn but not tappable.
  - **Runs.**
    - `src/lib/workflow-runs.ts` gives a run's mark (running, trying again, waiting, done, failed,
      stopped, as on the desktop's run chip), its steps, and what the person can do. It also lists a
      chat's live runs.
    - The host connection keeps the runs it loaded (the chat's project, at each connect) and each one
      it hears change.
    - `src/ui/RunSheet.tsx` has the chip and the sheet: the steps, the waiting question with an
      answer box, Stop, and Resume when `runResumable`.
    - A chat's live runs sit as chips above the dock and composer; a waiting run's chip is filled in
      the question colour.
    - The notice a chat gets when it starts a run carries a live chip of that run.
  - Checked in the web build against the seeded preview, with a workflow of a single human step
    saved and started from a chat through the preview daemon:
    - the notice's chip and the live chip above the composer ([runs-chips](catch-up-2026-12/runs-chips.png));
    - the sheet with the run's question, answered there ([runs-sheet-question](catch-up-2026-12/runs-sheet-question.png)),
      after which the run was done, its step "answered" and the live chip gone
      ([runs-sheet-done](catch-up-2026-12/runs-sheet-done.png));
    - a second run stopped from the sheet, showing the grey ring and Resume
      ([runs-stopped](catch-up-2026-12/runs-stopped.png)), and resumed back to its question;
    - a reply with a run, a project and a thread link drawn as chips
      ([links-in-reply](catch-up-2026-12/links-in-reply.png)): the project link opened its card
      ([links-project-card](catch-up-2026-12/links-project-card.png)), the run link its sheet, and
      the thread link its chat.
  - Not checked: a run with agent steps (live steps and "trying again") on screen, and a link to a
    run of another project of the host. The sheet then loads each project's runs until it finds it;
    no test covers that path.
- **Change 8, start a thread from the phone: done** on `feat/mobile-new-thread`.
  - **Protocol.** Phones may read `_harness/projects/threadCatalog` under `chats:read`. Creating the
    thread (`_harness/sessions/create`, `chats:operate`) and its worktree (`_harness/folders/create`,
    `folders:operate`) use methods phones already had.
  - **Where it opens.** Each project card has a "+", and the Projects header has a "+" that first
    lists the connected hosts' projects. Both open `app/new-thread.tsx`.
  - **What it offers.** `src/lib/new-thread.ts`:
    - the host's ready agents, Claude first, with the one last started with on that host picked;
    - the models: Claude's and Codex's from the project's thread catalog (with efforts, and a Fast
      switch for a model whose catalog offers Fast `on`); the others' from their probed list;
    - the project's defaults (or, for other agents, the host's default model) preselected, with
      Default for the agent's own;
    - where it starts, as on the desktop: a worktree of its own in a git project unless the project
      keeps new threads in its main checkout, else the main checkout.
  - **What is sent.** Thread options go only when the person changed something, so an untouched pick
    lets the host apply its defaults. The first message goes through the same send path as the chat
    (`sendOrQueue`), and the new chat opens.
  - A catalog that cannot be read (an agent not signed in) shows its error, and the thread can still
    start on the agent's defaults.
  - **As built.**
    - Agents show by name. The desktop's agent icons are SVGs in the desktop app; the phone has none
      yet.
    - Worktrees made from the phone were first named `phone-<MMDD>-<HHMMSS>`. Since change 9 they use
      the desktop's rule, shared in `packages/protocol` (`folder-names.ts`): an unused sea creature
      among every connected host's folders.
  - Checked in the web build against the seeded preview, with real threads:
    - the card "+" ([new-thread-plus](catch-up-2026-12/new-thread-plus.png)) and the header "+" with
      its project chooser ([new-thread-chooser](catch-up-2026-12/new-thread-chooser.png));
    - Claude's models and efforts ([new-thread-claude](catch-up-2026-12/new-thread-claude.png));
    - Codex's catalog error on a host where Codex is not signed in
      ([new-thread-codex-error](catch-up-2026-12/new-thread-codex-error.png));
    - a thread started on Haiku 4.5 ([new-thread-picked](catch-up-2026-12/new-thread-picked.png))
      that answered. The daemon reported its model as `claude-haiku-4-5-20251001`, in the
      playground's own folder (not a git project).
    - a thread with effort `low` on the default model (the daemon reported `effort: low`);
    - a thread in the git project storefront, which got a worktree of its own
      (`zenk-t-suzuki/phone-1214-034011`, shown as its row's suffix).
  - Not checked on screen: the Fast switch (Codex is not signed in on this machine; covered by tests),
    and agents other than Claude actually starting.
- **Change 9, the open chat names its agent and model: done** on `feat/mobile-chat-model-chip`.
  - **Protocol.** Phones may call `_harness/sessions/setAgentOption` under `chats:operate`, beside
    `setOptions`. Changing the agent behind a chat stays on the desktop.
  - **The chip.** The chat's header has a chip with the agent's mark and what it runs with
    (`src/lib/chat-options.ts`):
    - a Claude chat: the model from its folder's catalog, then the effort picked, or the model's
      default effort marked "(default)". Claude's default entry reads just "Default", to keep the
      chip short;
    - a Codex or ACP chat: its agent's own options, model, effort, then "Fast" while on.
  - **The sheet.** Tapping the chip opens `src/ui/ChatOptions.tsx`:
    - Claude: model and effort through `setOptions`;
    - Codex and ACP agents: model, effort and the Fast switch through `setAgentOption`;
    - every agent: the permission modes through `setOptions`, least access first, Auto only for a
      Claude model that supports it, an agent's modes from `agentPermissionModes`.
    - Changes apply from the next turn, as on the desktop.
  - **Shared with the desktop.** The worktree-name rule moved to `packages/protocol`
    (`folder-names.ts`). The desktop's `suggestFolderName` keeps its own folders and calls it, and the
    phone's new thread uses it.
  - **Not shared.** The agent icons are browser SVG drawings and PNGs the desktop's bundler imports.
    Drawing them on the phone would need an SVG dependency (or a conversion of each icon), so the
    chip shows the agent's first letter on its mark (Claude's in Claude's colour) instead.
  - Checked in the web build against the seeded preview:
    - the sheet with Claude's models, efforts and five permission modes
      ([chip-sheet](catch-up-2026-12/chip-sheet.png));
    - picking Haiku 4.5 and Plan. The chip read "Haiku 4.5", the sheet dropped the effort row and
      Auto, which Haiku lacks ([chip-changed](catch-up-2026-12/chip-changed.png)), and the daemon
      reported `model: claude-haiku-4-5-20251001, permissionMode: plan`;
    - a new thread on defaults whose chip read "既定 · 中（既定）" ([chip-default](catch-up-2026-12/chip-default.png)),
      in a storefront worktree named `stargazer` by the shared rule.
  - Not checked on screen: a Codex or ACP chat's chip and sheet (Codex is not signed in on this
    machine; covered by tests).
- **Change 10, computer use: see it and stop it: done** on `feat/mobile-computer-use`.
  - **Protocol.** Phones may call `_harness/computerUse/stop` under `chats:operate`, and only with a
    `sessionId` (`REMOTE_METHOD_PARAMS`): without one the daemon stops every chat on the host.
    Picking a window, turning computer use on in a chat and the host's settings stay on the desktop.
  - **The mark.** `src/lib/computer-use.ts` says when a chat operates (`computerUse.activity` acting
    or asking) and names its target (the window's title, else its program). `src/ui/ComputerUse.tsx`
    draws the screen mark as the desktop does: an outline pulsing in the working blue while a call
    runs (still when the system asks for reduced motion), a filled screen in the question colour
    while a card waits. It sits at the end of the chat's row on Now and on its project card, helpers
    included, and at the front of the header's model chip (alone where the phone may not operate).
  - **Stop.** Above the composer, while the chat operates: a pill with the mark and the target's
    name, and a stop square beside it that calls `_harness/computerUse/stop` for this chat. The
    square greys out until the call ends, and is offered again after 12 s, as the turn's Stop is.
    The computer-use card itself is a permission ask, already answered in the dock (change 3).
  - **No single window** (2026-12-16): a chat the person gave [the whole screen](../computer-use.md#the-whole-screen)
    has no target; the pill says *Whole screen* and the mark's label *Operating the whole screen*.
    Covered by a test, not looked at on screen. Giving it stays on the desktop.
  - Checked in the web build against the seeded preview. No real window was driven: a test script
    in the browser added a made-up `computerUse` state (a `notepad.exe` target that does not exist)
    to one chat's frames from the daemon.
    - the mark on Now ([computer-use-now](catch-up-2026-12/computer-use-now.png)) and on the project
      card ([computer-use-cards](catch-up-2026-12/computer-use-cards.png));
    - the chat while acting ([computer-use-acting](catch-up-2026-12/computer-use-acting.png)) and
      asking ([computer-use-asking](catch-up-2026-12/computer-use-asking.png));
    - Stop sent `_harness/computerUse/stop {sessionId}` through the gateway. The daemon answered
      `{stopped: []}`, since no call ran, and the square greyed
      ([computer-use-stopping](catch-up-2026-12/computer-use-stopping.png)) and came back after 12 s.
    - Found on screen and fixed: beside the chip, the mark ran into a long title, so it moved into
      the chip.
  - Not checked on screen: a real driver call ending on Stop (covered by the daemon's computer-use
    tests), and the pulse on Android.
- **Change 11, usage limits: done** on `feat/mobile-usage-limits`.
  - **Protocol.** Phones may call `_harness/sessions/setAutoResume` under `chats:operate`.
  - **The transcript** keeps a notice's turn-end marker (`harness/turnEnd`), so the chat knows its
    last turn stopped on a usage limit and when that limit resets (`src/lib/transcript.ts`).
  - **The row.** While the daemon will resume a chat (`SessionInfo.autoResume`), its row on Now and
    on its project card shows when, beside its mark, as a wake-up's time is shown. The time has "~" in
    front when the limit gave no reset and the daemon only tries again then
    (`resumeValue`, `src/lib/usage-limit.ts`).
  - **The chat.** Above the composer, while the chat is stopped by a limit or will be resumed
    (`src/ui/UsageLimitBar.tsx`, the desktop's banner):
    - an hourglass while the daemon will resume it, a pause mark while it will not;
    - the desktop's line: "resuming automatically in 2h 05m", "resets at 17:00 (in 2h 04m)",
      "trying again in …" or that the agent did not say;
    - the switch "Resume automatically when the limit resets", which calls `setAutoResume` with the
      limit's reset from the transcript. It reads the daemon's state, so the person's choice also
      sticks for the chat's later limits, as on the desktop.
  - **As built, not on every row.** A row shows the time only while auto-resume is on. A chat whose
    person turned it off keeps its reset only in its transcript notice, which the phone does not
    load for rows. Its row shows the failed turn's red square, as on the desktop. Showing the reset
    there too would need the daemon to put it on `SessionInfo`.
  - Checked in the web build against the preview. A test script wrote two limited chats into the
    preview's own home (a session record and a limit notice): one to be resumed in 2 h 05 min, one
    with auto-resume turned off.
    - the resume time on Now ([limit-now](catch-up-2026-12/limit-now.png)) and on the project card
      ([limit-cards](catch-up-2026-12/limit-cards.png));
    - the chat with auto-resume on ([limit-chat-on](catch-up-2026-12/limit-chat-on.png)).
      Switching it off reached the daemon, which recorded `autoResume: null, autoResumeOff: true`,
      and the line turned to the reset time ([limit-chat-off](catch-up-2026-12/limit-chat-off.png)).
      Switching it on again scheduled the resume again.
    - the chat that was off from the start showed its reset time, three hours on.
  - Not checked on screen: a real limit from an agent, the daemon resuming the chat at the reset
    (covered by the daemon's auto-resume tests), and the switch's colours on Android.
  - The row gap stays as built for now (2026-12-14, provisional).
- **Change 12, Inbox: done** on `feat/mobile-inbox`.
  - **Protocol.** Phones may call `_harness/todos/list` and hear `_harness/todos/changed` under
    `chats:read`, and call `_harness/todos/add` and `update` under `chats:operate`. Removing an item
    stays on the desktop.
  - **Whose list.** Each daemon keeps its own To do list, and the desktop shows its own daemon's.
    The phone loads the list of every host it is paired with when it connects, and keeps it
    current from the change notification (`HostConnectionState.todos`; null on a host that does not
    share it).
  - **On Now** (`src/lib/inbox.ts`, `src/ui/Inbox.tsx`): below the threads, set apart by a rule as
    the groups are:
    - the open items, newest first, each with a ring that checks it off;
    - an item checked off stays two minutes, struck through with a green check, so a slip can be
      taken back;
    - an item linked to a chat ends in an accent "›" and opens that chat. The host's name shows
      when several hosts are paired.
  - **Links.** The desktop links an item to a chat by its own host names: `local` for its daemon,
    `wsl:…` or `ssh:…` for others. On the phone a `local` link opens the chat on the host whose list
    holds the item, when that chat is there. A link to another of the desktop's hosts does not open
    anything, because the phone cannot tell which of its paired hosts that is (as with decision 10).
  - **Add to Inbox.** Each action on a Next steps card has the desktop's mark: a list with a plus,
    which adds the action to the chat's host's list, linked back to the chat (`local`, its folder,
    the chat). Once the action is in the list (open or done, matched by text), the mark turns to a
    green list with a check; after a failed add it turns red. Only where the person may operate the
    chat and the host shares its list.
  - Checked in the web build against the preview. A test script gave a seeded chat a reply with a
    Next steps card and added three items through the preview daemon's own API: one unlinked, one
    linked to a seeded chat, one linked to a remote host.
    - the Inbox under the threads ([inbox-now](catch-up-2026-12/inbox-now.png));
    - an item checked off and struck through ([inbox-checked](catch-up-2026-12/inbox-checked.png)).
      The daemon recorded it done, and unchecking took it back;
    - the linked item opened its chat; the remote host's item opened nothing;
    - Add to Inbox on a Next steps action turned the mark green
      ([inbox-added](catch-up-2026-12/inbox-added.png)). The daemon's list gained the item linked
      to the chat, and it showed on Now with its "›".
  - Not checked on screen: several paired hosts' lists at once (covered by tests), and a failed add.
- **Change 13, offline reading: done** on `feat/mobile-offline-reading`.
  - `src/lib/offline-cache.ts` keeps, in files (`src/ui/offline-storage.ts`: a folder in the app's
    documents, localStorage in the web build):
    - each host's lists as the host last reported them: projects and folders, chats, the Inbox;
    - the last transcript of the ten chats opened most recently: their newest 300 items, a tool
      call's output cut at 4,000 characters.
  - Each is written 3 s after its last change, so a busy chat is not written on every update.
    Unpairing a host removes its lists and transcripts. A broken file reads as nothing kept.
  - **After a cold start** each connection starts from its host's kept lists (`cached` in its
    deps), so Now, the project cards and the Inbox show at once, before any host answers. The
    host's own lists replace them when it connects.
  - **An opened chat** shows its kept transcript until the host's load replaces it, with no
    "Loading…" over it (`ChatSession.showCached`).
  - **What is as last seen** is shown by place and fading, not words. Rows, cards and Inbox items of
    a host that is not connected are faded. The header's offline dot and the host's status card
    (Retry now) say why.
  - Asks are not kept: an ask is a live request that ends with its connection.
  - Checked in the web build against the preview:
    - with the host up, Now and a chat were opened, and the lists and that chat's transcript were
      written;
    - the preview's daemon stopped, the app reloaded cold: Now showed the kept rows faded with the
      offline dot ([offline-now](catch-up-2026-12/offline-now.png)), and the project cards under
      the host's offline card ([offline-cards](catch-up-2026-12/offline-cards.png));
    - the chat showed its kept transcript, Next steps card included, while connecting
      ([offline-chat](catch-up-2026-12/offline-chat.png));
    - the daemon started again: the rows came back at full strength
      ([offline-back](catch-up-2026-12/offline-back.png)).
  - Not checked: a phone with no network at all (only the host was stopped), and the files on a
    device.

# Open questions

The thirteen changes are built. The person decided on 2026-12-15:

- **1 and 3 go to a plan of their own:** [one host id for the desktop and the phone](../shared-host-identity.md).
  Its changes replace decision 10 and the `local`-only Inbox links. They stay open here until that
  plan's change 3 ships.
- **2 and 7 stay as built.**

What is left to decide or check:

1. **One card per host project** (decision 10, provisional). The same project on two hosts is two
   cards. Merging them needs the desktop daemon's project catalog on the phone's allowlist, and a
   way to match the catalog's host ids to the phone's paired hosts. *Planned in
   [shared-host-identity](../shared-host-identity.md).*
2. **The usage-limit row gap** (change 11). A chat whose person turned auto-resume off shows no
   reset time on its row, because that time is only in its transcript. Showing it needs the daemon
   to put the reset on `SessionInfo`, which the desktop's rows would get too. *Decided 2026-12-15:
   stays as built.*
3. **Host names between the desktop and the phone** (change 12, and the same root as 1). The
   desktop names hosts `local`, `wsl:…` and `ssh:…`; the phone knows its paired hosts by their own
   ids. So an Inbox item linked to a chat on one of the desktop's other hosts opens nothing on the
   phone. *Planned in [shared-host-identity](../shared-host-identity.md), together with pairing the
   phone with those hosts.*
4. **Push** (change 4). It is built up to what needs the person's Firebase project. The list of what
   they provide is in [push](push.md#what-the-person-provides): the Firebase Android app and its
   `google-services.json`, the FCM v1 key uploaded to Expo, a build, and the relay redeployed. Then
   a push is checked on a device.
5. **Checks only a device can do.** Everything so far was checked in the web build:
   - Android's own scroll view (following the end, the clamp past it);
   - long presses (the thread sheet);
   - the answer dock with the keyboard open, and the dock's glow shadow;
   - the computer-use pulse and the auto-resume switch's colours;
   - the offline files, and a phone with no network;
   - several paired hosts at once.
6. **Agents this machine could not run.** Codex is not signed in here, so a Codex or ACP chat's
   chip, sheet and Fast switch, and the new thread's Fast, are covered by tests only. A real
   computer-use call, and a real usage limit from an agent, were not run either.
7. **Not shared with the desktop: the agent icons.** Drawing them on the phone needs an SVG
   dependency, so the phone shows the agent's first letter instead (change 9). *Decided 2026-12-15:
   stays as built.*

# Acceptance

- Each change meets its own *Accept* line, or its checks in the change's commit, and is checked on
  screen in the web build against a preview daemon.
- `python .claude/skills/okf-generate/scripts/validate.py docs` passes.

[^person]: The person's request of 2026-12-13
[^code]: apps/mobile at b48f920c
[^allowlist]: packages/protocol/src/remote-devices.ts, REMOTE_METHOD_SCOPES
[^screen]: The web build checked on 2026-12-13, screenshots in catch-up-2026-12/
[^specs]: docs/specs/index.md
[^decisions]: The person's answers of 2026-12-13
