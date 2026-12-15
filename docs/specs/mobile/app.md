---
type: Spec
title: The Android app
description: Screens, Expo stack, connection and offline behaviour, and how the APK is built and installed.
status: stable
x-zomfy-implementation: in-progress
tags: [mobile, app]
sources:
  - id: mobile-app
    resource: /research/mobile-app.md
    title: A phone app for Zomfy
  - id: t3-conn
    resource: https://github.com/pingdotgg/t3code/blob/main/docs/internals/connection-runtime.md
    title: T3 Code connection runtime
  - id: t3-composer
    resource: https://github.com/pingdotgg/t3code/blob/main/docs/user/composer.md
    title: T3 Code composer
  - id: expo-apk
    resource: https://docs.expo.dev/build-reference/apk/
    title: Expo — build APKs for Android
generated: { by: "claude-code/opus-5.5", at: "2026-11-22T12:00:00Z" }
---

# Problem

The phone needs a fast, thin client for the chats on the person's hosts, which keeps working through
flaky networks and backgrounding — the things T3 Code's app is praised for and Orca's is criticised
for.[^mobile-app]

# Behaviour

## Stack

- `apps/mobile`: Expo (current SDK), React Native, TypeScript, expo-router, TanStack Query with
  persistence, zod, expo-secure-store (keys), expo-camera (QR), expo-notifications, i18n with en and
  ja, `react-native-webview` + xterm.js for terminals (M4), libsodium for E2EE.
- It imports `packages/protocol` and the ACP SDK types as workspace packages, so phone and desktop
  cannot drift. It runs as a **development build**, not Expo Go, because Android push needs one.

## Screens

| Screen | Content |
| --- | --- |
| Pair | Scan QR or paste link; name the phone |
| Now | The first tab: everything that needs the person across hosts, most urgent first (asks answerable in place, waiting, failed, Your turn, then working), with a badge on its tab and a header dot while a host is offline ([catch-up, change 1](catch-up-2026-12.md)) |
| Projects | The second tab: a card per project across every paired host, newest first, pinned threads first, helpers under their thread, a long press for Pin, Archive and Rename, the Bots row and the Archived shelf ([catch-up, change 5](catch-up-2026-12.md)) |
| Host | The same cards for one host, opened from Settings |
| Chat | Transcript from ACP `session/update` (messages, tool calls collapsed, plans), approval and question cards, composer with Send and Stop, queued-message chips |
| Settings | The paired hosts with their route and state (Retry now, Pair again, each opening its Host screen), Pair a host, notifications per event kind, scopes shown, unpair, app version |

## Connection

After T3 Code's runtime: each host has an **ordered route list** (LAN, tailnet, relay); the app uses
the first that answers, keeps probing a preferred one and moves back when it recovers;
jittered backoff capped at 5 minutes; re-probe on foreground and network change. One connection
owner per host.[^t3-conn] On reconnect the app replays the open chat with `session/load` and
merges.

## Offline

Drafts and queued prompts survive restarts and are sent in order on reconnect; a queued prompt
shows as a chip that can be removed before it goes.[^t3-composer] Cached host, workspace and chat
lists and the last transcript of recently opened chats are readable offline.

## Build

- `bun run mobile:apk` runs `eas build -p android --profile preview` with `buildType: apk`
  on **EAS's cloud (free tier)**; the APK is attached to a GitHub
  release `android-v<version>` and installed by opening it on the phone.[^expo-apk]
- The app's package id is `dev.zomfy.app`; the APK is signed with a keystore kept by EAS (or a
  local one for local builds). An in-app check tells the person when a newer `android-v*` release
  exists.

## Implementation status

The M1 shell is in `apps/mobile` (Expo SDK 58): the Pair, Hosts, Needs you, Host, Chat and Settings
screens on the direct route. Differences from the plan above, for M1:

- It runs in **Expo Go** as well as in a build: M1 uses no native module Expo Go lacks. Push (M3)
  is when it needs a development build.
- TanStack Query, zod and cached lists are not in; the route chooser picks the first live route and
  moves back to a preferred one.
- `@noble/curves` makes the Ed25519 and X25519 keys, kept in expo-secure-store.
- `eas.json` has the `preview` profile with `buildType: apk`; `bun run mobile:apk` runs it once
  the person has signed in to EAS. The APK allows cleartext `http`/`ws` for LAN routes.
- No in-app check for newer `android-v*` releases yet.

M2 (relay, connection and offline):

- Routes are LAN → tailnet → relay, as the offer lists them. The relay route
  (`src/lib/relay-client.ts`) keeps one socket per host across `host-offline` / `host-online` and
  starts a new end-to-end channel on it when the host comes back; `host-online` also connects at
  once instead of waiting for the next retry. Off the relay its socket is closed.
- Wakeups after T3 Code's: coming to the front and a network change (expo-network) reset the backoff
  for an offline host, probe the better routes now, and check that a connected route still answers,
  dropping it at once when it does not.
- The offline queue (`src/lib/prompt-queue.ts`) and drafts live in a file (expo-file-system), not in
  secure storage. A queued prompt shows as a chip that removes it; on each connect the queue is sent
  in order, one turn at a time. A prompt leaves the queue as it is sent, so a connection lost
  mid-turn never sends it twice (at most once); one that surely did not leave goes back first in line.
- Bots ([bots in the phone app](bots.md)): the Host screen's Bots row opens a Bots screen that
  starts a bot chat from a first message; bot chats show their bot in the host tree.
- Offline reading ([catch-up, change 13](catch-up-2026-12.md)): each host's lists and the last
  transcript of the ten most recently opened chats are kept in files (`src/lib/offline-cache.ts`),
  shown after a cold start until the host answers, faded while it does not. A reconnect still
  replays the open chat with `session/load`. Not yet tried on a phone switching from Wi-Fi to
  mobile data.

# Non-goals

- iOS, tablets, the Play Store; Expo Go support; editing files; a host-served UI bundle.

# Acceptance

- `bun test` in `apps/mobile`: the transcript reducer turns recorded `session/update` streams into
  the expected items; the route chooser picks the first live route and returns to the preferred one;
  the queue sends in order once and survives a reload.
- On the Android Emulator: pair from a QR code shown by Zomfy on the same machine, open a chat, send
  a prompt, press Stop, answer an approval and a question.
- On a real phone: switch from Wi-Fi to mobile data during a running turn; the chat keeps updating
  within 10 s through the relay (M2).
- `bun run mobile:apk` produces an installable APK; installing a newer one keeps the pairing.

# Decisions

Answered by the person on 2026-11-22: the APK is built on EAS's cloud (free tier), with the
person's free Expo account.

# Open questions

None for the person.

[^mobile-app]: A phone app for Zomfy, §2 and §4
[^t3-conn]: T3 Code's `connection-runtime.md`
[^t3-composer]: T3 Code's `composer.md`
[^expo-apk]: Expo's APK build reference
