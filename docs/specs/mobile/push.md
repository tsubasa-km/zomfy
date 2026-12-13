---
type: Spec
title: Push notifications on the phone
description: When the daemon notifies a paired phone, and how Zomfy Relay sends it through Expo's free push service.
status: stable
x-zomfy-implementation: in-progress
tags: [mobile, relay, notifications]
sources:
  - id: mobile-app
    resource: /research/mobile-app.md
    title: A phone app for Zomfy
  - id: expo-push
    resource: https://docs.expo.dev/push-notifications/sending-notifications/
    title: Expo — sending notifications with Expo's push service
  - id: person
    resource: "decisions given by the person on 2026-11-22"
generated: { by: "claude-code/opus-5.5", at: "2026-11-22T00:00:00Z" }
---

# Problem

Agents stop to ask while the phone is in a pocket and the app is closed. A notification must reach
the phone without a socket open, through a service the person can use for free, and without the
relay or Expo learning much.

# Behaviour

## When (daemon)

`push-rules.ts` decides, per device setting: an **approval** or **question** waits (always on), a
turn **finished** or **failed**, a **usage limit** paused a chat, a **bot** asks something. One
notification per chat per event; a newer one for the same chat replaces the older (same `tag`). No
push while the device has the chat open (the app reports what is on screen).

## Body

Short and generic: title is the chat or bot name, body is one of a fixed set ("Needs approval",
"Has a question", "Finished", "Failed", "Paused until 14:00"), plus `data {hostId, sessionId,
kind}`. No prompt text, tool arguments or file names leave the daemon in a push.

## Sending (relay)

- The app registers its Expo push token (`ExponentPushToken[…]`) with the daemon over its
  encrypted channel; the daemon keeps it in the device record.
- The daemon sends `{ch: 'phone', type: 'push', deviceId, token, title, body, data, tag}` on the
  host link; the Hub posts it to Expo's push API (`https://exp.host/--/api/v2/push/send`), with the
  optional `EXPO_ACCESS_TOKEN` secret as Bearer when set, and checks receipts later; a
  `DeviceNotRegistered` receipt tells the daemon to drop the token.[^expo-push]
- Android delivery goes through FCM, which needs the person's Firebase project's FCM v1 credentials
  uploaded to their Expo project once ([app](app.md#build)).[^expo-push]
- Rate: at most 1 push per chat per 10 s and 60 per hour per device; extra pushes are dropped and
  counted in the daemon log.

## On the phone

Android notification channels `approvals` (high importance) and `activity` (default). Tapping opens
the chat; an approval notification has no inline buttons in M3 (the decision is made in the app).

# Non-goals

- FCM or APNs directly; iOS.[^person]
- Live Updates or widgets.
- Notification text that shows what the agent is doing.

# Acceptance

- `bun test` in `packages/daemon`: each rule fires once per event; two events in 10 s give one push;
  no push for the chat open on the device; the body never contains the prompt (test with a marker).
- Worker test with Expo's API mocked: the request carries the token, title, body and data; the
  access token is sent only when set; `DeviceNotRegistered` reaches the daemon.
- On the Android Emulator (Google Play image) with the APK and the person's Expo project: an
  approval ask with the app closed shows a notification within 10 s; tapping it opens that chat.

# Decisions

Answered by the person on 2026-11-22: a free Expo account and a free Firebase project for Android
push (FCM v1 credentials uploaded to the Expo project) are acceptable; "no account system" means
none for Zomfy's own relay.

On 2026-12-13 the person decided to build push now, only as far as it needs no Firebase project or
FCM credentials, and to create no external account or project for it ([catch-up, decision
2](catch-up-2026-12.md#decisions)).

# Implementation status

Built on `feat/mobile-push-groundwork`, up to what needs the person's Firebase project.

- **Wire.** Protocol:
  - `PUSH_KINDS` (approval, question, finished, failed, usage-limit, bot); approvals and questions
    are always on.
  - The phone's `_harness/devices/setPush {token, kinds}` and `_harness/devices/onScreen
    {sessionId}`, under `chats:read`.

  Relay contract:
  - `phone/push`, from host to Hub: an Expo token, the title and body (at most 120 characters each),
    `data {hostId, sessionId, kind}`, `tag`, and the channel `approvals` or `activity`.
  - `phone/push-result`, from Hub to host: Expo's error.
- **Daemon.**
  - `push-rules.ts` holds the rules above, with these points:
    - a helper's ask names the thread it works for;
    - helpers and workflow steps push nothing of their own;
    - a bot chat's ask is `bot`.
  - `push-notifier.ts` hears every ask and every change of the chat list.
  - The remote gateway answers `setPush` and `onScreen` for the device that called them; the token is
    kept in `devices.json`. `onScreen` is forgotten when the device's last socket closes.
  - `PhoneRelay.sendPush` sends on the host link. A `DeviceNotRegistered` result drops the token.
  - `phones.ts` now wires the device store, gateway, phone relay and notifier; this moved out of
    `harness-agent.ts`.
- **Relay.**
  - `apps/relay/src/push.ts` posts one message to `https://exp.host/--/api/v2/push/send`: `to`,
    `title`, `body`, `data` with the tag, `channelId`, high priority and sound for approvals.
  - `EXPO_ACCESS_TOKEN` is sent as Bearer only when it is set.
  - The Hub posts only for a device of that host, and sends the error Expo names for the ticket back
    as `push-result`.
- **Phone.**
  - `src/ui/push-setup.ts` (expo-notifications):
    - creates the channels `approvals` (high) and `activity` (default) and asks for permission;
    - gets the Expo push token for the EAS project;
    - routes a tap, including the one that started the app, to the chat;
    - when a newer notification of a chat arrives, clears the older one it shows, since Expo has no
      tag that replaces; opening a chat clears its notifications.
  - The app model tells each connected host its token and kinds (again after each reconnect), and the
    chat in front. Nothing is in front while the app is in the background.
  - Settings › Notifications shows a state dot (ready, starting, unavailable with Expo's error,
    denied, unsupported on the web) and a switch for each optional kind; approvals and questions are
    a fixed On.
- **Checked:**
  - `bun test` in `packages/daemon`: the rules, the limiter, the notifier with a prompt marker, the
    gateway's two methods, and the phone relay's push and push-result.
  - `packages/relay-contract`: the frames, their fixtures and their limits.
  - `apps/relay` (workerd, Expo faked): the request, the access token only when set, DeviceNotRegistered
    reaching the link, and a push for another host's device refused.
  - `apps/mobile`: kinds, registration, tap routing and replacement.
  - On screen (web build against a preview daemon): the Notifications section and its switches, and
    the chat screen reporting itself.
- **Not built or not checked:**
  - Expo's receipts are not checked later: only the ticket's immediate error is handled.
  - A push needs the host linked to Zomfy Relay: a phone that reaches the host only on the LAN gets
    its asks while the app is open, as before.
  - Nothing was tried on a device or emulator, because a token needs the Firebase setup below; the
    on-device acceptance check waits for it.

# What the person provides

None of this was created for them. In order:

1. **Expo account and project**: already there (EAS project `492401bd-aceb-416d-9dbc-a82e1f4a3d05`,
   owner `tsubasa-km`). Sign in on the build machine: `bunx eas-cli login`.
2. **A Firebase project** (free plan) at console.firebase.google.com:
   - Add an **Android app** with the package name **`dev.zomfy.app`**.
   - Download its **`google-services.json`** and hand it over, or put it at
     `apps/mobile/google-services.json`.
   - The agent then adds `"googleServicesFile": "./google-services.json"` under `expo.android` in
     `app.json`.
   - The file holds Firebase's client configuration, which Google treats as not secret. Committing it
     is the simplest; keeping it out of git needs an EAS file variable and an `app.config.ts`. The
     person picks.
3. **The FCM v1 service account key**:
   - In Firebase, go to Project settings › Service accounts and use **Generate new private key** (a
     JSON file).
   - Upload it to the Expo project: run `bunx eas-cli credentials`, then pick Android › the build
     profile › Google Service Account › **Push Notifications (FCM V1)**.
   - This key is secret: it is never committed or handed to an agent in chat.
4. **A build with all this**: `bun run mobile:apk` (EAS, preview profile), installed on the phone.
   Expo Go cannot receive pushes on Android.
5. **Zomfy Relay** redeployed from the released code with the **Phone app** feature (Settings › Zomfy
   Relay), and the phone paired with its relay route.
6. *(Optional)* **`EXPO_ACCESS_TOKEN`**: only if "Enhanced security for push notifications" is turned
   on in the Expo account. Make a token in Expo's account settings and set it as the Worker's secret
   (`wrangler secret put EXPO_ACCESS_TOKEN`, or the dashboard).

Then the acceptance check on a device: an approval ask with the app closed shows a notification
within 10 s, and tapping it opens that chat.

# Open questions

None for the person.

[^expo-push]: Expo push service documentation
[^person]: The person's decisions of 2026-11-22
