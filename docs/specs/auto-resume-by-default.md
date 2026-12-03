---
type: Spec
title: A chat stopped by a usage limit resumes by itself unless the person says no
description: The "Resume automatically when the limit resets" checkbox is on by default; a turn that hits a usage limit schedules the resume in the daemon at once, and turning the checkbox off in a chat keeps that chat's later limits off until it is turned on again.
status: stable
x-zomfy-implementation: done
tags: [daemon, chat, usage-limits]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Problem

The turn-recovery card under a chat that hit a usage limit has a checkbox, "Resume automatically
when the limit resets" (`NativeChatTurnRecovery.tsx`). It started unticked in every chat, so a chat
left overnight at a limit stayed stopped unless the person had noticed it and ticked the box.

# What it does

- **On by default.** When a turn ends on a usage limit and nothing is scheduled for the chat, the
  daemon schedules the resume (`TurnAutoResume.turnEnded`, `turn-auto-resume.ts`): at the reset
  time plus a minute when it is known, else after 15, 30, then every 60 minutes, as a ticked box
  did. The card shows the box ticked and the countdown. This holds for every chat, new or old.
- **The person's choice sticks per chat.** Unticking it (`sessionSetAutoResume` with
  `enabled: false`) cancels the schedule and records `autoResumeOff` on the session record (daemon
  only, not in `SessionInfo`); later limits in that chat schedule nothing. Ticking it again clears
  the mark and schedules from now.
- Unchanged: any other turn ending cancels a schedule, and after 12 tries it gives up and tells the
  person.

# Acceptance checks

- A chat that hits a limit shows the box ticked with a countdown, with no click.
- Unticked, the chat's next limit leaves it unticked.
- `packages/daemon/src/turn-recovery.test.ts` covers the default, other endings and the per-chat off.
