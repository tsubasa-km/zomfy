---
type: Spec
title: The Master in the phone app
description: A Master screen in the Android app for the host's one Master, with its avatar, Talk to start a chat from a first message, and its recent chats.
status: stable
x-zomfy-implementation: done
tags: [mobile, app, master]
generated: { by: "claude-code/opus-5.5", at: "2026-11-25T00:00:00Z" }
---

> Since [one Master](/specs/master/overview.md) (change 3, 2026-12-21) a person has one Master in place of bots: where this spec says "a bot", read the Master, which has no handle and is the relay's one default bot. The relay contract keeps its names (`bots[]`, `botId`).

# Problem

From the phone the person can read and continue a chat a bot already has (bot chats are ordinary
chats with `origin: 'master'`), but cannot start one: the phone may list bots but not call
`_harness/master/chatCreate`. Talking to a bot from the phone should not need Discord or Slack.

# Behaviour

## Scope

- `_harness/master/chatCreate {id, text?, fromSessionId?} → {sessionId}` is allowed for phones under
  **`chats:operate`**, the scope that already covers `_harness/sessions/create` and
  `session/prompt`: starting a bot chat is creating a chat and sending its first prompt, so it needs
  no new power and no new scope. Phones paired before keep working without pairing again; a phone
  without `chats:operate` is refused (`SCOPE_REFUSED_CODE`), on the direct route and through the
  relay alike, since both pass the gateway's one allowlist.
- Listing bots stays `master:read` (`_harness/master/get`, `_harness/master/changed`).

## Bots screen

- The Host screen gets a **Bots** row while the connection has `master:read` and the host has at
  least one bot; it opens the Bots screen for that host.
- One card per bot: avatar (an `http(s):` or `data:image/` URL as a picture, otherwise its first
  one or two characters, or the name's initial), name, `@handle`, and **Paused** when paused.
- **Talk** (hidden while paused, or without `chats:operate`) opens a composer under the bot. Send
  calls `chatCreate` with the text; the daemon runs it as the chat's first turn, and the app opens
  the new chat on the existing Chat screen, with its approval and question cards. A failure keeps
  the text and shows the error. Not connected: Send is off (a bot chat cannot be queued, since the
  chat does not exist yet).
- Under each bot, its recent chats (up to five, newest first, archived ones left out), each opening
  the chat.

## Bot chats in the lists

- In the Host screen's tree a chat with `origin: 'master'` shows the bot's small avatar and `@handle`
  before its title. The chat screen's title is unchanged.

## Text

Every string is in the app's i18n table (`src/lib/i18n.ts`), English as the key and Japanese.

# Non-goals

- Creating, editing, pausing or deleting bots from the phone; `@handle …` in a phone chat's
  composer; attachments in the first message.
- Queuing a first message for a bot while the host is offline.

# Acceptance

- The protocol table allows `_harness/master/chatCreate` under `chats:operate`.
- A daemon gateway test: a phone with `chats:operate` creates a bot chat; one with only
  `chats:read` and `master:read` is refused.
- `bun test` in `apps/mobile`: the pure module that pairs bots with their chats (recent chats,
  avatar text, the label of a bot chat) and the connection's bot list (loaded with `master:read`,
  followed on `_harness/master/changed`, absent without the scope).
- In `bun run web` against a preview daemon: the Bots screen lists a bot, Talk opens a chat.

# Implementation status

Built as above, renamed from the Bots screen in change 3 of [one Master](../master/overview.md).
`src/lib/master.ts` holds the pure parts (avatar, recent chats, `canTalk`, starting a Master chat);
the connection loads `_harness/master/get` at each connect when the device has `master:read` and
follows `_harness/master/changed`, so `HostConnectionState.master` is null without the scope or on a
host that keeps no Master (the connect still succeeds). The screen is `app/master/[hostId].tsx`;
the Host screen shows the Master row and marks Master chats. Talk lists up to ten recent chats.
