---
type: Spec
title: The Master in the desktop app
description: Settings → Master, the sidebar's Master row that opens the one conversation as a page beside the sidebar, Needs you, and talking to the Master from Zomfy itself with `@master`.
status: stable
x-zomfy-implementation: in-progress
tags: [master, desktop]
sources:
  - id: orca-bots
    resource: /research/orca-bots.md
    title: Orca Bots, and a self-hosted equivalent for Zomfy
  - id: orca-docs
    resource: https://orca.dev/docs/bots
    title: Orca Bots quickstart
generated: { by: "claude-code/opus-5.5", at: "2026-11-22T00:00:00Z" }
---

> Since [one Master](/specs/master/overview.md) (change 3, 2026-12-21) a person has one Master in place of bots: where this spec says "a bot", read the Master, which has no handle and is the relay's one default bot. The relay contract keeps its names (`bots[]`, `botId`). Since [one conversation](/specs/master/overview.md#one-conversation) (change 3b, 2026-12-22) the person has one conversation with it, and opening Master shows it at once.

# Problem

The person sets up bots, the relay and each source in Zomfy, talks to bots there, and answers what
bots ask. The first test path is Zomfy itself, so talking to a bot must work with no relay at all.

# Behaviour

## Talking to the Master from Zomfy

- The left sidebar's navigation (`SidebarNav`) has a **Master** row. It opens the person's one
  conversation with the Master straight away, with the composer focused: no list of chats, no New
  chat ([one conversation](overview.md#one-conversation)). Orca makes a new chat per
  job;[^orca-docs] Zomfy keeps one conversation that goes on, with the Master's memory files and
  Claude's compaction keeping it usable.
- The conversation is **a page beside the sidebar, never a tab** ([the page](#the-master-page)),
  as Automations is.
- The conversation is an ordinary chat (composer, transcript, approvals, Stop) under the page's
  bar: the Master's avatar, name and activity dot; **Earlier** (the person's other Master chats,
  with a mark for where each came from and its state); **Fresh start** (a two-click confirm, off
  while a turn runs); Settings; and, in a tinted box under the bar, access requests and notices.
- Any other Master chat (from Discord, Slack or an earlier chat) shows where it came from ("from
  Discord · #eng · asked by Alex", with a link that opens the thread in the browser) and **Back to**
  the conversation.
- The phone opens the same conversation from its Master row
  ([the Master in the phone app](../mobile/master.md)).
- Typing `@master` at the start of a prompt in any chat sends that prompt into the conversation as
  a turn, with a link back to the chat it came from, and opens the conversation.
- Bot chats and the workers they start have `origin: 'master'`; the normal project lists leave them
  out (the Bots page lists them); one waiting for the person shows there anyway
  ([threads-under-projects](../threads-under-projects.md)).

## The Master page

The person asked on 2026-12-24 for the Master not to open as a tab but to show as Automations does.

- The page covers the main area with the sidebar beside it, under the rules of
  [every sidebar page](../sidebar-pages.md): the Master row is highlighted while it is open and a
  second click closes it, one page shows at a time, and the tabs stay as they were underneath.
- Its bar is the other pages' bar: the close button first, then the Master, then its actions. Esc
  closes the page, but not while text is being composed (an input method's own Esc) or while
  something inside the page takes the key (the find bar, a menu). `Ctrl+W` closes a page that is
  open, and never a tab hidden under it.
- **Every Master chat shows on the page**, whatever opened it: the row, `@master`, Earlier, the
  Inbox, a notification, a thread link, the agent dashboard, a thread row in the sidebar. The page
  shows one at a time; an earlier or outside chat has Back to in the bar. Helpers the Master
  started, side chats and forks are ordinary threads and open as tabs.
- Asked for in another window (a pane window, the dashboard's own window), the page opens in the
  main window, which comes forward.
- Opening a thread or a file from the page (a helper's link, a path in a message) leaves the page
  for it, also when its tab was already the one in front.
- A Master chat that was a tab before this change is no tab any more: saved layouts drop it as
  they drop any tab that is gone.
- The chat under an open page is not being read: a turn that ends there leaves it unread, and its
  notification is shown. The chat on the page is, so its own is held back while the window has
  focus.
- **Ask in side chat** is not offered in a Master chat: a side chat lives in a tab's sidebar.

## What the app calls

The daemon side is built ([daemon](daemon.md#methods)); the app needs only these:

- The list: `_harness/master/get`, then `botsChanged {bots}` after every change.
- **Create bot**: `_harness/master/create {input}`; `input.homeWorkspaceId` or `input.homePath` picks
  an existing folder, neither makes `~/zomfy/master`. Then `update {id, patch}`, `pause {id,
  paused}`, `askers {id, source, askers}`, `delete {id, deleteHome?}`. Errors are readable messages
  (a bad or used handle).
- **Open INSTRUCTIONS.md / MEMORY.md / home folder**: files in the workspace `bot.homeWorkspaceId`.
- **The conversation** and `@master …`: `_harness/master/conversation {text?, fromSessionId?}` →
  `{sessionId}`, made once when there is none; with `text` the daemon queues it as a turn. Master
  chats are sessions with `origin: 'master'` and `masterFrom`; the conversation is
  `master.conversationId`. **Fresh start**: `_harness/master/fresh {}`.
- **Relay**: `connectorStatus`, `connectorPair {relayUrl, setupCode | invite, hostName?}`,
  `connectorUnpair`, and `connectorStatusChanged` for the live state.
- **Access requests**: `accessRequests`, `answerAccessRequest {id, allow}`, and
  `accessRequestsChanged {requests}`.

## Needs you

- Questions, approvals and access requests from bot chats appear in the existing inbox with the
  bot's avatar, as Orca's "Needs you"; answering one there clears the buttons in the source.
- An `unsupported` prompt is always in the inbox.

## Settings → Master

1. **Relay**: a one-line summary (state and sources) with **Relay settings**; pairing, what the
   relay serves, the sources' URLs and setup moved to Settings → Zomfy Relay
   ([relay settings](../relay-settings.md)). The same relay serves the phone
   ([pairing](../mobile/pairing.md)).
2. **Bots**: list, **Create bot** (name, handle, avatar, purpose, agent, model, permission mode,
   home: a new folder `~/zomfy/master` by default, or an existing repository), and per bot:
   - **Open INSTRUCTIONS.md**, **Open MEMORY.md** (opened in Zomfy's editor), Open home folder.
   - **Who can ask** per source: the owner's own id per source (with "how to find my id" help) and
     added members with roles; pending access requests.
   - Sources the bot answers on, schedules and triggers (a list of its automations, with **New
     schedule** and **New trigger** that open the automation editor with `botId` set).
   - Pause, Delete (with the home kept unless "also delete the folder" is ticked).
   - **Default bot**: at most one bot takes source messages that name no bot by handle; its
     `hello` entry sets `isDefault` ([contract](contract.md#bots-channel-daemon--hub)).

All new strings are English in the code with Japanese added to `apps/desktop/src/i18n/ja/`.

# Non-goals

- Editing `INSTRUCTIONS.md` in a special form; it is a Markdown file in the editor.
- A bot store or importing Orca bots (Orca's import page) in this work.

# Acceptance

- `bun test` in `apps/desktop`: the bots store reduces `botsChanged` and `connectorStatusChanged`;
  the `@handle` parser finds a bot handle only at the start of a prompt.
- In the running app (checked over CDP): create a bot with no relay configured, open its chat from
  the sidebar, send "what is in INSTRUCTIONS.md?", and get an answer quoting it.
- `@reviewer summarise this chat` in another chat opens a new chat under the bot with a link back.
- Pairing with a `wrangler dev` relay shows "connected" and the host id; Unpair returns to the form.
- A question from a Discord-started bot chat appears in the inbox; answering it there makes the
  fake Hub receive the answer and `prompt-cleared`.
- Bot chats are hidden from project lists unless they wait for the person.

# Built so far

Since change 3 of [one Master](overview.md), the code is `features/master` (`api/master-requests.ts`,
`model/master-store.ts`, `model/master-state.ts`), `components/master/`, `settings/MasterPane.tsx`,
`automations/MasterAutomationFields.tsx`, `app/master-chats.ts`, `lib/master-*.ts` and
`native-chat/ask-master.ts`, tested in `tests/master.test.ts`. The phases below are kept as they
were built, under the bots' names.

Change 3b, one conversation (on `feat/master-one-chat`): the Master page is gone; the sidebar row,
`@master` and every other way in call `openMaster` (`app/master-chats.ts`), which gets the
conversation from the daemon and opens it with the composer focused. `MasterChatHeader` carries
Earlier (`earlierMasterChats` in `lib/master-threads.ts`), Fresh start, Settings, access requests
and notices on the conversation, and Back to on other Master chats. The automation editor drops
Runs in; for the Master it also hides Effort and Permissions (a run is a turn of the conversation,
under its settings), and Results go to reads "The conversation". Checked in a preview with
migrated data of several chats: the row opened the adopted chat, Earlier listed the others,
Fresh start left its divider, a model change in Settings reached the conversation, and the header
stayed in view while scrolled.

The Master as a page (on `feat/master-page`): `components/master/MasterPage.tsx` with
`MasterChatHeader.tsx` as its bar; `app/master-page.ts` says which chat it shows (`master` in
`stores/app-overlay-store.ts`) and sends another window's request to the main one; `selectSession`
in `app/thread-navigation.ts` sends every Master chat there; `useTabs` leaves them out. Tested in
`tests/master-page.scenario.ts`; checked in a preview: the row, Esc, `Ctrl+W`, Automations and a
thread taking over, Earlier and Back to, `@master`, a file link (its tab new, and already in front),
a layout saved with the Master as a tab, unread under the page, the light theme and a narrow window.
Not checked: a request from a real second window, and a real agent turn.

Phase B1 (`apps/desktop`: `stores/master-store.ts`, `lib/bot-state.ts`, `lib/bot-mention.ts`,
`components/bots/`, `components/settings/MasterPane.tsx`; tested in `tests/bots.test.ts`):

- The **Bots** row in `SidebarNav` (hidden from its context menu or Settings → Appearance) opens the
  Bots page beside the sidebar: a row per bot with avatar, name, handle, a dot (running, waiting on
  you, paused) and its five newest chats; clicking the bot opens its newest chat or a new one;
  **New chat** and a settings button per row. The Bots row counts bots waiting on the person.
- **Create bot** / **Edit bot**: name, handle (from the name until edited), avatar (an emoji or an
  image URL), purpose, agent, model, permission mode (Ask for approval by
  default), home (`~/zomfy/master` or an existing folder path, with Browse in the app), and
  Default bot.
- A bot chat has a header: the bot, where it came from (a Zomfy chat with a link that brings it to
  the front; a Discord thread with a link that opens it in the browser), and **New chat**.
- `@handle …` at the start of a prompt in any chat's composer calls `chatCreate` with the text and
  `fromSessionId`, clears the composer and opens the new chat; an unknown handle is left as text. The
  New thread page does not take `@handle` yet.
- The thread list leaves bot chats out; a bot chat waiting for the person shows anyway. (The View
  options toggle that listed them all is gone.)
- The inbox shows a bot chat's approvals and questions with the bot's avatar and name, and access
  requests with Allow / Decline in Needs you; the status-bar count includes them.
- Settings → Master: Relay (Worker URL and setup code, Pair, state, host id, last hello, Unpair,
  Deploy to Cloudflare and `bun run deploy` links), Sources (a card per source with configured or
  not from the relay's `/health` sources, the Discord interactions URL with Copy, and a link to
  the source's spec), and Bots (list, Create bot, and per bot Open INSTRUCTIONS.md / MEMORY.md in the editor,
  Open home folder, Who can ask per source with the owner's id and members, pending access requests,
  Pause, Delete with "also delete the folder").
- Checked in a preview: a bot created with no relay answered "what is in INSTRUCTIONS.md?" quoting it;
  `@reviewer summarise this chat` opened a chat under the bot with a link back; pairing with a
  `wrangler dev` relay showed connected and the host id, and Unpair returned to the form.

Phase B2 (`lib/bot-automation.ts`, `lib/automation-draft.ts`,
`components/automations/BotAutomationFields.tsx`, `components/bots/BotNoticeRow.tsx`,
`components/bots/CopyField.tsx`; tested in `tests/bots.test.ts`):

- Settings → Master, per bot: **Schedules and triggers** lists its automations (trigger, on/off,
  click to edit) with **New schedule** and **New trigger**. The automation editor takes a bot: it
  hides host, workspace and agent (the bot's home and agent), and adds Runs in (a new chat each
  time, or one chat) and Results go to (its chat, the thread, nowhere, or a place's ref); a
  trigger picks the source, its event kinds, places, "only from" and "text contains".
- **New trigger → Webhook**: **Create webhook URL** mints a hook through the relay and shows the
  URL and key once, with Copy.
- Linear's Who can ask has a member search (`find` through the relay).
- Needs you shows bot notices (a webhook refused in a burst or at its cap) with Dismiss; they
  count with access requests.
- The Sources cards show the Slack, GitHub and Linear URLs with Copy.
- `@handle …` on the New thread page opens a bot chat, as in a chat's composer.
- A source's question answered in the inbox is answered for every side: the daemon clears it in
  the source ([daemon](daemon.md#built-so-far)).
- Checked in a preview: New schedule from a bot saved and listed under it (no relay paired).

Not yet: the end-to-end check of a question answered in the inbox against a relay.

# Decisions

Answered by the person on 2026-11-22: the bot list is a **Bots** entry in the left sidebar's
navigation, like Orca, not a section above the projects or a tab.

Asked by the person on 2026-12-24: the Master opens as a page like Automations, not as a tab
([the page](#the-master-page)). Chosen here, open to the person's word: earlier and outside Master
chats show on the same page, and the page does not come back by itself after a restart, as
Automations does not.

# Open questions

None for the person.

[^orca-docs]: Orca Bots quickstart
