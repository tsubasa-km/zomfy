---
type: Spec
title: The Master in the phone app
description: The phone's Master row on the Projects screen opens the host's one Master conversation straight away, with its composer ready.
status: stable
x-zomfy-implementation: done
tags: [mobile, app, master]
generated: { by: "claude-code/opus-5.5", at: "2026-11-25T00:00:00Z" }
---

> Since [one Master](/specs/master/overview.md) (change 3, 2026-12-21) a person has one Master in place of bots, and since [one conversation](/specs/master/overview.md#one-conversation) (change 3b, 2026-12-22) the person has one conversation with it. The relay contract keeps its names (`bots[]`, `botId`).

# Problem

From the phone the person can read and continue any chat, the Master's included (Master chats are
ordinary chats with `origin: 'master'`). Talking to the Master from the phone should not need
Discord or Slack, and opening it should show the one conversation at once: no page in between,
no list of chats, no New chat.

# Behaviour

## Scope

- `_harness/master/conversation {text?, fromSessionId?} → {sessionId}` is allowed for phones under
  **`chats:operate`**, the scope that already covers `_harness/sessions/create` and
  `session/prompt`: making the conversation on first need is creating a chat, so it needs no new
  power and no new scope. A phone without `chats:operate` is refused (`SCOPE_REFUSED_CODE`), on the
  direct route and through the relay alike, since both pass the gateway's one allowlist.
- Reading the Master stays `master:read` (`_harness/master/get`, `_harness/master/changed`).

## Master row

- The Projects screen shows a **Master** row while the connection has `master:read` and the host
  keeps a Master: avatar (an `http(s):` or `data:image/` URL as a picture, otherwise its first one
  or two characters, or the name's initial), name, and the conversation's state dot. A paused
  Master's row is faded.
- Tapping the row opens the conversation on the existing Chat screen, with its approval and
  question cards and the composer ready. With `chats:operate` the app asks the daemon for it
  (`_harness/master/conversation {}`), which makes it once when there is none; without that scope
  it opens `master.conversationId` when one exists. The row is off when neither works.
- The person's earlier Master chats are not listed on the phone (an open question in the
  overview, recommended as is); they stay readable on the desktop.

## Master chats in the lists

- In the Host screen's tree a chat with `origin: 'master'` shows the Master's small avatar before
  its title. The chat screen's title is unchanged.

## Text

Every string is in the app's i18n table (`src/lib/i18n.ts`), English as the key and Japanese.

# Non-goals

- Editing or pausing the Master from the phone; `@master …` in a phone chat's composer;
  attachments.
- Making the conversation while the host is offline.

# Acceptance

- The protocol table allows `_harness/master/conversation` under `chats:operate`.
- A daemon gateway test: a phone with `chats:operate` gets the conversation; one with only
  `chats:read` and `master:read` is refused.
- `bun test` in `apps/mobile`: the pure module (avatar text, the label of a Master chat, opening
  the conversation with and without `chats:operate`) and the connection's Master (loaded with
  `master:read`, followed on `_harness/master/changed`, absent without the scope).
- In `bun run web` against a preview daemon: the Master row opens the conversation with its
  composer.

# Implementation status

Built as above in change 3b of [one Master](../master/overview.md). `src/lib/master.ts` holds the
pure parts (avatar, `masterConversation`, `canOpen`); the connection loads `_harness/master/get` at
each connect when the device has `master:read` and follows `_harness/master/changed`, so
`HostConnectionState.master` is null without the scope or on a host that keeps no Master. The row
is `MasterRow` in `src/ui/ProjectCards.tsx`; the former Master screen (`app/master/[hostId].tsx`)
is gone.
