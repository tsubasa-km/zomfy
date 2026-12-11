---
type: Spec
title: The daemon keeps its log in a size-capped file
description: Every host's WebSocket daemon appends what it logs, redacted, to ~/.zomfy/logs/daemon.log, rotated at 5 MB into one older file, without ever blocking or crashing on a full disk or a locked file; each failed manager call gets a line naming the tool, the calling chat, the window chosen and the error.
status: stable
x-zomfy-implementation: in-progress
tags: [daemon, diagnostics, logging, manager, wsl, ssh]
generated: { by: "claude-code/opus-5.5", at: "2026-12-11T00:00:00Z" }
---

# Problem

The daemon logs to stderr, and on this computer the desktop starts it with stderr discarded
(`spawn_detached` in `apps/desktop/src-tauri/src/daemon_process.rs`). When something goes wrong
for hours, as when every manager call failed with "ACP connection closed" on 2026-12-11, nothing
is left to read afterwards. The person approved keeping the log in a file on 2026-12-11.

# What it does

- **Where**: `<daemon home>/logs/daemon.log` (`~/.zomfy/logs/daemon.log`, or under `ZOMFY_HOME`),
  on every host whose daemon serves windows: this computer, each WSL distro, each SSH host. The
  folder is made when missing.
- **What**: every line the daemon logs, the same text it writes to stderr, after the secret
  redaction filter ([agent-secrets](agent-secrets.md)), prefixed with an ISO 8601 UTC time:
  `2026-12-11T09:30:00.000Z [zomfy] …`. stderr keeps getting the lines as before.
- **Size**: when the file would pass 5 MB it is renamed to `daemon.log.1` (replacing the older
  one) and a new `daemon.log` starts, so the log takes at most about 10 MB.
- **Never in the way**: `log()` only queues the line; writes happen in the background, batched,
  one at a time. A failed write or rotation (a full disk, a file locked by another program, a
  missing permission) drops that batch, is retried no sooner than 30 s later, and is never thrown
  or logged back into the file. While the file cannot be written, or when the queue holds over
  1 MB, new lines are dropped and counted; the next line written says how many were lost. A
  rotation that fails stops writing until it succeeds, so the cap holds.
- **Failed manager calls**: one line per call the daemon routes to a window that does not succeed:
  the tool, the calling chat's id, the window chosen (its number in order of connection, whether
  it was the one that started the caller's turn or the newest, and when it connected) and the
  error, or that no window was open. A tool that answers with an error counts too; the text is cut
  to 300 characters.

# What it does not do

- A daemon started with `--stdio` (by an outside ACP client) keeps logging to stderr only: its
  client owns stderr, and a second writer on the same file would break the rotation.
- No log viewer in the app and no upload: the file is read by hand or by an agent when a problem
  is reported.
- The SSH launcher's own capture of the daemon's stdout and stderr (`~/.zomfy/daemon.log`,
  overwritten at each start) stays: it alone holds what a daemon printed before it could open its
  file, such as a crash at start.
- Lines logged before the saved secrets are loaded are written as they are, as on stderr today.

# Acceptance

- Lines logged by a daemon reach `logs/daemon.log` with their time, redacted like stderr.
- Writing past 5 MB leaves `daemon.log` and `daemon.log.1`, together under about 10 MB.
- A write that fails (the file's path is a folder, as a stand-in for a locked file or full disk)
  neither throws from `log()` nor stops the daemon; lines dropped meanwhile are counted in the next
  line written once writing works again.
- A manager call that fails on a window, or finds none, leaves one line with the tool, the chat,
  the window and the error.
