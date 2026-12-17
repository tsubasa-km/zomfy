---
type: Spec
title: Agents use the computer through Cua Driver, on a window the person picks or the whole screen
description: A chat whose project or thread turns computer use on gets Cua Driver's tools through a Zomfy-owned MCP server, limited to the window the person (or, when allowed, the agent) picked or, where the person chose it for that chat, to every window but Zomfy's own and elevated ones, acting in the background where Windows allows it, with a visible state, a stop control and asks for anything that takes the screen.
status: stable
x-zomfy-implementation: done
tags: [chat, daemon, desktop, connectors, settings, computer-use, security]
sources:
  - id: request
    resource: The person's request in the Zomfy development conversation on 2026-12-10
    title: Computer use in Zomfy, built on trycua's Cua Driver (chosen on 2026-12-10 after a comparison)
  - id: blog
    resource: https://cua.ai/blog/inside-windows-computer-use
    title: "Inside Windows computer-use: synthetic cursors for background agents (Cua blog, 2026-05-27)"
  - id: actions
    resource: https://github.com/trycua/cua/blob/main/libs/cua-driver/docs/action-support.md
    title: Cua Driver desktop action support ledger
  - id: windows-skill
    resource: https://github.com/trycua/cua/blob/main/libs/cua-driver/rust/Skills/cua-driver/WINDOWS.md
    title: "cua-driver: Windows (the driver's own agent guide)"
  - id: runtime
    resource: https://github.com/trycua/cua/blob/main/libs/cua-driver/rust/Skills/cua-driver/RUNTIME.md
    title: "cua-driver: Runtime, ownership, and authorization"
  - id: readme
    resource: https://github.com/trycua/cua/blob/main/libs/cua-driver/README.md
    title: Cua Driver README (install, licence, optional perception extension)
  - id: releases
    resource: https://github.com/trycua/cua/releases
    title: trycua/cua releases (cua-driver-rs-v0.73.7 on 2026-12-08; nightlies daily)
  - id: hermes
    resource: https://github.com/NousResearch/hermes-agent/blob/main/tools/computer_use/cua_backend.py
    title: Hermes Agent's cua-driver backend (MCP over stdio)
  - id: code
    resource: https://github.com/tsubasa-km/zomfy/tree/development/packages/daemon/src
    title: "Zomfy daemon: harness-agent.ts, manager-mcp-server.ts, connector-presets.ts, step-mcp-servers.ts, codex-app-server.ts, chat-agent-launch-settings.ts, project-agent-tools.ts"
  - id: whole-screen
    resource: The person's decision in the Zomfy development conversation on 2026-12-16
    title: The whole screen as a choice beside picking one window
  - id: driver-source
    resource: https://github.com/trycua/cua/tree/cua-driver-rs-v0.73.7/libs/cua-driver/rust/crates
    title: "Cua Driver 0.73.7's source (platform-windows: click, drag, scroll, get_desktop_state, input/mouse, input/inject; cua-driver-core: delivery)"
  - id: driver-run
    resource: Calls to the pinned cua-driver.exe 0.73.7 on the development machine on 2026-12-16
    title: Tool list and schemas, desktop capture metadata (image discarded), and clicks on test windows
generated: { by: "claude-code/opus-5.5", at: "2026-12-16T00:00:00Z" }
---

# Problem

The person wants Zomfy's agents to use the computer: see a desktop app's window and click, type and
scroll in it, the way they already drive a browser through [Claude in Chrome](claude-in-chrome.md).
The person, or the agent when allowed, picks which window. The agent should work on that window
while it sits behind others or is minimized, without taking the person's mouse or bringing the
window to the front, so the person keeps working beside it.[^request]

Cua Driver (`cua-driver`, trycua, MIT) does this on Windows: it reads a window's pixels and its UI
Automation tree and acts through the highest-level route that works, keeping the person's cursor
and foreground where the target allows it.[^blog] It speaks MCP over stdio (`cua-driver mcp`), which
is how Hermes Agent uses it.[^hermes] This spec decides how Zomfy obtains it, hands it to every agent
it runs, limits it to the picked window, and shows and stops it.

# What Cua Driver does, and does not do (verified 2026-12-10)

The comparison's facts, checked against the sources; corrections are marked.

- **Actions** try UI Automation patterns first (Invoke, Toggle, Value, RangeValue,
  ExpandCollapse), then for a pixel a UIA hit-test, then `PostMessage`; `SendInput` only on the
  foreground rung.[^blog]
- **Capture**: `PrintWindow`, then Windows.Graphics.Capture (reads an occluded window's own
  frame), then a screen `BitBlt` that marks the result when the target was covered.[^blog]
- **Cursor**: an overlay painted in a click-through, non-activating layered window, with its own
  `cursor_id`; the real pointer and foreground stay the person's where the target allows.[^blog]
- **Background by default.** *Correction:* the per-call field is now `delivery_mode`
  (`"background"` default, `"foreground"`), on `click`, `double_click`, `right_click`, `drag`,
  `scroll`, `press_key`, `hotkey` and `type_text`; the older `dispatch` and its `"auto"` mode are
  gone, and unknown values mean background. A background call never raises, restacks or focuses;
  when it cannot land it returns `background_unavailable` (or `background_occluded`) with
  `escalation.recommended: "foreground"`. Foreground activates the target briefly, sends input and
  restores the previous foreground, best-effort.[^windows-skill] The driver's own guide calls the
  foreground rung "a user-visible takeover boundary" to use only when the user authorized it.[^runtime]
- **Minimized windows** have no pixels; the tree still works (`capture_mode:"ax"`), and
  element-addressed actions work on minimized-but-not-iconic windows.[^blog][^windows-skill]
- **Electron / Chromium.** *Correction:* not "all clicks ignored". In the driver's accepted
  Windows run, a background left click and child-window actions are delivered; right and double
  click and drag are refused (`background_occluded`); typing, keys, hotkeys and scroll are refused
  (`background_unavailable`). Tauri (WebView2) does better: clicks, typing and keys in the
  background.[^actions]
- **Canvas, games, custom-drawn surfaces** have no UIA peer and need the foreground
  rung.[^windows-skill]
- **Elevated windows**: UIPI blocks a Medium-integrity driver; background actions return
  `background_uipi_blocked`, and reading may fail too.[^windows-skill]
- **Session 0.** *Correction:* SSH and services land in Session 0 with no desktop, but the driver
  can work around it with a daemon in the person's interactive session that the MCP server proxies
  to over a named pipe.[^blog] Zomfy still does not use that route (see [Where it runs](#where-it-runs)).
- **Releases** are frequent: `cua-driver-rs-v0.73.1` to `v0.73.7` between 2026-12-05 and
  2026-12-08, and a nightly every day.[^releases] The driver has a self-updater
  (`update --apply`).[^runtime]
- **Licence**: the driver is MIT. The optional `cua-perception` extension's icon detector is
  AGPL-3.0-only; it is never installed by the driver, and Zomfy does not ship or install it.[^readme]

# What 0.73.7 does for the whole desktop (checked 2026-12-16)

Observed by calling the pinned driver on a machine with two monitors:[^driver-run]

- `get_desktop_state` captures **the primary monitor only**, as one PNG in physical pixels: 1920x1200
  came back while a second, 1920x1080 monitor was connected. It takes no display argument (a
  `display_id` is refused). `max_image_dimension` scales the picture down and reports the original
  size. It returns no element tree.
- The driver leaves its own cursor overlay out of the picture. It has no option to leave another
  program's windows out.
- The calls that take `scope: "desktop"` or `target: { kind: "desktop" }`: `click`, `double_click`,
  `right_click`, `drag`, `scroll`, `press_key`, `hotkey` and `type_text`.
- A window-addressed click with a desktop picture's `capture_id` is refused.
- `delivery_mode` is read without regard to case: `"Foreground"` ran in the foreground.
- A window-addressed **foreground** click whose `x` lay past the window's edge was sent to that point
  of the screen, outside the window. In the background the same click went to the named window.

Read in the driver's source, not run:[^driver-source]

- Desktop-scope input always moves the real pointer or types into the current foreground window. It
  goes to whatever window is at the point; no window can be excluded, and the check and the click are
  not one step.
- A foreground click does not look at what covers its point. A foreground drag checks its start only.
  A foreground wheel does not bring the window forward: it turns over whatever is there.
- Foreground keys and text are sent only after the named window is confirmed as the foreground one.
- Background clicks go to the named window's own tree or message queue. Where they need pointer
  injection (Chromium, WPF), the driver first checks that the window is the one seen at the point.
- One exception: in LibreOffice's windows (class `SAL…`) a click by element token uses the real
  pointer even in the background.

# How MCP servers reach Zomfy's agents today

Computer use reuses this path; it adds no new way to hand tools to an agent.[^code]

- **Claude** turns get `mcpServers` in the Agent SDK options, built per turn in `harness-agent.ts`:
  the chat's connector presets (`connector-presets.ts`, e.g. `cloudflare`) and the harness server
  (`managerMcp.claudeServers`), an HTTP server on the daemon's port with a per-session bearer
  token. The person's own servers come from Claude's settings (`settingSources`). The spawn key
  includes the server names, so a change starts a new process at the next turn.
- **ACP agents** get `mcpServers` on `session/new` / `session/load` through
  `AcpAgentSessions` (`managerMcp.acpServers` plus a step's servers): HTTP when the agent
  advertises it, otherwise a stdio bridge (`zomfy --mcp-bridge <url>`) to the same endpoint.
- **Codex Direct** takes the same ACP-shaped list and writes it into its `mcp_servers.*` config
  (`codex-app-server.ts`); Codex over ACP is an ACP agent.
- **Workflow steps** add stdio servers (`step-mcp-servers.ts`, `workflow-step-options.ts`).
- **Switching on per project or per host**: host launch settings in `chat-agents.json`
  (`claudeChrome`), a project override (`Project.claudeChrome`, *Use the host's setting* / *On* /
  *Off*), resolved by `claudeChromeOn`; project switches that refuse a harness tool
  (`projectToolRefusal`, `agentWorkflows`, `agentSplitWork`) with a reason the agent reads.
- **Approvals**: Claude's `canUseTool`, ACP permission requests and Codex Direct's MCP
  elicitations all become Zomfy approval cards ([parity](codex-and-acp-parity.md)).

# Behaviour

## The computer-use server

- Each chat with computer use on gets one more MCP server, named `computer`, served by the daemon
  the way the harness server is: `/mcp/computer` on the daemon's port with the session's token,
  passed through `claudeServers` / `acpServers` (HTTP, or the stdio bridge), so Claude, Codex and
  every ACP agent get it with no per-agent code.
- Behind it the daemon starts one `cua-driver mcp` (stdio) per chat that uses it, at the first
  call, and ends it when the chat's process ends or computer use is turned off. Cua Driver's
  `cursor_id` and session label are the chat's id, so two chats show two cursors.
- The server forwards Cua Driver's own tool names and schemas (from its `tools/list`), minus the
  ones Zomfy withholds, and checks each call before forwarding:
  - **Target**: window-addressed calls (`get_window_state`, `click`, `type_text`, `set_value`,
    `scroll`, `press_key`, `hotkey`, `drag`, …) must name the chat's target window; any other
    window is refused with a reason the agent reads ("Pick the window first" or "That window is
    not the one this chat may use").
  - **Withheld**: desktop-scope input, `bring_to_front`, `launch_app`, the clipboard, scripts and the
    driver's management tools (update, skills, permissions, perception) are not offered.
    `get_desktop_state` is offered for reading, and refused unless the chat has the
    [whole screen](#the-whole-screen).
  - **Foreground**: a call with `delivery_mode:"foreground"` becomes an approval card each time
    (below). Any value but `"background"` and `"foreground"`, in exactly that spelling, is refused, and
    so is a call that names two different windows.
  - **The real pointer stays in the window**: right before a foreground call with coordinates is sent,
    the points must lie inside the picture the agent read, the window must still have the size it had
    then, and none of Zomfy's windows may be where the pointer would meet it first. Otherwise the call
    is refused and the agent reads the window again.
  - **Elevated**: a target whose process runs at a higher integrity level than the driver is
    refused before the call; Zomfy never runs the driver elevated.
- Results pass back unchanged, images included, so `background_unavailable` and its
  `escalation` reach the agent.

## Where it runs

- Computer use is offered only on a host whose daemon runs in the signed-in person's interactive
  desktop session: on Windows, a session other than 0, attached to `WinSta0`. The daemon reports
  this as a host capability; a host without it (an SSH host, a service, a WSL daemon, a
  headless machine) shows the setting greyed with its reason as a tooltip, and the server is not
  offered.
- Zomfy does not use Cua Driver's interactive-session daemon to reach a desktop from Session 0:
  computer use acts on the desktop the person is sitting at, through the Zomfy that person runs.
- First version: Windows. macOS and Linux follow only after their own check (decision 5).

## Obtaining and pinning Cua Driver

- Zomfy pins one Cua Driver release per Zomfy release (`CUA_DRIVER_VERSION` with the release
  asset's SHA-256 in the daemon). A Zomfy release moves the pin only after the acceptance checks
  below pass on it.
- **Install**: Settings › Computer use › Install downloads that pinned release asset from
  `github.com/trycua/cua/releases`, checks its hash, and puts it under `~/.zomfy/tools/cua-driver/
  <version>/`. Zomfy does not run the `irm … | iex` script and does not use the driver's
  self-updater; Update in Zomfy means moving to the pinned version.
- **Found on PATH**: a `cua-driver` the person installed is used only when its `--version` equals
  the pin; another version is not run, and Settings shows its version in amber beside Install.
- `cua-perception` is never installed or offered.
- Licence: Zomfy's third-party notices list Cua Driver (MIT) with its copyright line; nothing of
  the AGPL extension is redistributed.

## Turning it on

- Off by default everywhere.
- **Host**: Settings › Computer use, per host: Install / version, and *Allow computer use* on the
  host (off). Without it nothing below can turn it on.
- **Project**: Project Settings › Computer use: *Off* (default), *Ask per chat*, *On*.
- **Chat**: in a project set to *Ask per chat*, the chat's `+` menu (and the session panel's
  Connectors) has *Computer use*; turning it on applies from the next turn, as Claude in Chrome
  does. A chat outside any project uses this the same way.
- Turning it off ends the chat's driver at once (a running call is stopped) and removes the server
  from the next turn.

## Picking the target window

- **The person**: the chat's computer-use chip (above the composer, beside running workflows) opens
  the window picker: a grid of the host's visible top-level windows, each its live thumbnail, app
  icon and title, minimized ones dimmed. Windows Zomfy will refuse (elevated, Zomfy's own windows,
  the secure desktop) are not in the grid. One click picks; the chip then shows the window's icon.
- **The agent**: it may call `list_windows` (forwarded, filtered as the grid is). In a chat whose
  setting is *Agent may pick* (decision 2), the agent's first window-addressed call on a
  window not yet picked becomes an approval card showing that window's thumbnail; *Allow* makes it
  the target. Otherwise the agent asks the person to pick.
- One target per chat at a time; picking another replaces it. The target is forgotten when the
  window closes.

## The whole screen

A choice beside picking one window, decided by the person on 2026-12-16.[^whole-screen]

- **Turning it on**: the picker's first card is *Whole screen*. It is off by default and holds only
  for the chat where the person picked it: a fork, a helper or a new chat starts without it. Picking a
  window replaces it, clicking the card again turns it off, and turning computer use off in the chat
  forgets it.
- **Only the person**: an agent cannot turn it on. No tool does it, *Agents can pick the window* does
  not cover it, and a phone cannot either. While it is off, `get_desktop_state` is refused with "ask
  the person to pick Whole screen".
- **See**: the agent reads the whole screen (`get_desktop_state`) and any window it may use
  (`list_windows`, `get_window_state`, `zoom`, `verify_state`) with no approval, where the agent asks
  Zomfy before a tool (Claude, Codex). Another ACP agent may still ask by its own rules.
- **The primary monitor is the picture**: the driver captures only that one. Windows on other monitors
  are read one by one.
- **Act**: in any window of the list, without picking again. Every action names its window. Nothing is
  sent in desktop scope: the driver cannot promise that a screen coordinate misses Zomfy's windows, so
  desktop scope is for reading only. Background delivery stays the default.
- **Asked every time**, whatever the permission mode: foreground delivery, and typing into a password
  field. A window whose tree cannot be read is typed into only after the person approves that window
  (decision 4), each window on its own.
- **Refused**: elevated windows, the secure desktop, and Zomfy's own windows, so that an agent can
  never press its own approval cards or change its own permissions. Zomfy's windows are told by their
  process and by the window that owns them, its web view's windows included, not by their title. The
  list is read again for every call.
- **What leaves the computer**: every picture and tree the agent reads goes to its model provider and
  stays in the chat's history, as any tool result does. With the whole screen that is everything
  visible on the primary monitor, Zomfy's other chats included: the driver cannot leave them out.
- Stop, `Ctrl+Alt+Esc` and the marks work as with one window.

## Asked every time

These are approval cards in the chat, whatever the permission mode, never auto-approved:

- any `delivery_mode:"foreground"` call (it moves focus, and may move the real cursor);
- the agent picking a window (when allowed);
- typing (`type_text`, `set_value`, `press_key`, `hotkey`) into an element the tree marks as a
  password field (UIA `IsPassword`); if Cua Driver's tree does not expose it, Zomfy reads the
  element itself before forwarding (decision 4). The card says the field is a password and
  defaults to Deny.

Background clicks, reads and screenshots of the picked window are not asked; they follow the
chat's permission mode like other tools. With the whole screen on, reads are not asked at all.

## What the person sees

Follows [UI principles](ui-principles.md) and the human-first-ui rules: state by colour, shape,
position and motion; no explanatory sentences.

- **Overlay cursor**: Cua Driver's own cursor on the target window, in the chat's accent colour,
  with the chat's agent icon beside it; the person's pointer is untouched.
- **The target's frame**: while the agent is acting, a thin glowing border around the target
  window (a click-through overlay, as the cursor); steady while the chat holds a target, pulsing
  while a call runs, amber while a foreground call waits for its card.
- **In Zomfy**: the computer-use chip above the composer (the target's icon, glowing while
  operating); the thread row and tab carry a small screen mark while the chat operates; the
  status bar has one screen icon lit while any chat on the host operates, its menu listing those
  chats.
- **The whole screen**: its chip is filled, not only outlined, and says *Whole screen* where a window's
  title stands; the frame goes around every monitor, since the agent may act in a window on any of them.
- **Stop**: the chip and the status bar menu have a stop square; a global shortcut
  (`Ctrl+Alt+Esc` by default, decision 6) stops every operating chat. Stop ends the drivers'
  running calls and the turn, removes the overlays, and leaves the target where it is.
- Errors stay as words next to the chip (driver missing, version mismatch, host not interactive).

# Limits, accepted as boundaries

These are not failures of the feature; acceptance checks them as refusals:

- A minimized window gives a tree but no pixels.
- Electron and Chromium windows: background typing, keys, scroll, right and double click are
  refused; only the foreground rung, with its card, reaches them.
- Canvas, games and custom-drawn surfaces need the foreground rung, or cannot be driven at all.
- Elevated windows (UIPI) are refused, always.
- The secure desktop (UAC, lock screen) is out of reach.
- No desktop in Session 0, SSH or WSL: computer use is not offered there.
- One person, one desktop: a foreground call does change focus briefly; restoring it is
  best-effort.

# Not in scope

- Running Cua Driver elevated, or driving elevated or UAC windows.
- Input in desktop scope (screen coordinates with no window), launching apps (`launch_app`), bringing
  windows to the front (`bring_to_front`), the clipboard, scripts, and recording.
- Leaving Zomfy's own windows out of the picture of the whole screen.
- `cua-perception` or any AGPL component.
- Remote desktops reached through Cua Driver's Session 0 daemon, Cua Spaces or VMs.
- Computer use in workflow steps (a later spec may add a `computer` preset).

# Acceptance

- Off by default: with nothing turned on, no chat lists a `computer` server.
- With the host allowed and a project *On*, a Claude, a Codex (ACP and Direct) and one other ACP
  agent chat each list `computer` and can read and click in the picked window.
- On an SSH or WSL host, and for a daemon in Session 0, the setting is greyed and no server is
  offered.
- Settings › Computer use installs the pinned version, checks its hash, and refuses a
  mismatching file; a PATH `cua-driver` of another version is never run.
- With Notepad (Win11) behind another window and Calculator minimized: a background click and
  typing land in Notepad without moving the person's cursor or changing the foreground; Calculator
  is read through its tree with no pixels.
- An Electron window: a background left click lands; typing returns `background_unavailable` to
  the agent, and its foreground retry shows a card; Deny sends no input.
- A call naming a window other than the target is refused with its reason; an elevated window is
  not in the picker and is refused if named.
- Typing into a password field shows the password card, defaulting to Deny.
- Stop (chip, status bar, shortcut) ends a running call within a second and removes the overlays.
- Checked on screen in a preview: the picker, the chip in each state, the frame, the cursor, the
  status bar icon and menu, light and dark.
- Whole screen is off in a new chat, a fork and a helper. An agent's `get_desktop_state`, and a call on
  a window not picked, are refused until the person picks it, also with *Agents can pick the window* on.
- With it on: the desktop picture and two windows in turn are read and clicked with no card; a
  foreground call and typing into a password field each show their card, in bypass mode too.
- With it on, on every route (window id, process, element token, `target`, zoom, desktop scope, a
  desktop `capture_id`, coordinates outside the window, a drag's end, the wheel): no input reaches
  Zomfy's windows or an elevated one; the call is refused with its reason.
- Picking a window or turning the chat's switch off ends it; the next desktop picture is refused.
- The phone shows *Whole screen* where a window's name stands, with Stop.

# As built

- The protocol is `packages/protocol/src/computer-use.ts`: the host status, the methods,
  `ChatComputerUse` on `SessionInfo.computerUse`, `Project.computerUse` and
  `Project.computerUseAgentPick`, and `computerUseOn`, which daemon and desktop both use.
- The daemon's `contexts/computer-use/` holds the pin (0.73.7, both Windows assets' SHA-256), the
  install and PATH lookup, the per-chat `cua-driver mcp` client, the call check (`guard.ts`), the
  service and the `computer` server. The host's switch is `~/.zomfy/computer-use.json`.
  `chat-mcp-servers.ts` is now the one place a chat's MCP servers are built for Claude and for ACP
  agents and Codex.
- Cua Driver sends product telemetry by default and checks for updates. Every driver process Zomfy
  starts runs with `CUA_DRIVER_RS_TELEMETRY_ENABLED=0`, `DO_NOT_TRACK=1`,
  `CUA_DRIVER_RS_UPDATE_CHECK=0` and `CUA_DRIVER_DISABLE_RUN_SCRIPT=1`.
- Offered tools: `list_windows`, `get_window_state`, `click`, `double_click`, `right_click`, `drag`,
  `scroll`, `press_key`, `hotkey`, `type_text`, `set_value`, `zoom`, `verify_state`, `invoke_menu` and
  `get_guide`. `run_steps` and `run_script` are withheld too: they act past the check of each call.
- Cua Driver does not report the focused element on Windows, so typing with no element token asks
  the password card when the window's last read showed a password field. Typing is refused until
  the window has been read once.
- The cursor's colour: Cua Driver only selects themes already installed, so the cursor in the
  chat's accent colour is not done.
- **What a chat is doing travels on its session** (`ChatComputerUse.activity`: `acting`, `asking`,
  absent when idle), as `status` does, so every window's chip, marks and frame follow the thread
  list. A notification of its own would have grown `daemon-connection.ts` past its size budget
  (R10); the person chose this on 2026-12-10. The host's status is asked when something shows it.
- A password card leads with Deny through `PERMISSION_ASK_META.rejectFirst` on the ask, which the
  approval card honours for any asker.
- **The desktop** is `apps/desktop/src/features/computer-use/`: Settings › Computer use (a row per
  host: Cua Driver's version, or Install with the pinned version, an amber version for a PATH copy
  that is not used, and the allow switch, greyed with its reason where there is no desktop);
  Project Settings' agent block (now `ProjectAgentFields` in `ProjectAgentSettings.tsx`) with Off /
  Each chat / Every chat and *Agents can pick the window*; the chip in the strip above the composer
  that holds the chat's workflow runs; the window picker; the screen mark on thread rows, chat cards
  and tabs; the status bar's screen with its menu and Stop all; Stop beside the chip; the
  `computerUse.stop` command (`Ctrl+Alt+Escape`, rebindable in Settings › Keyboard), held as a
  system-wide key through Tauri's global-shortcut plugin only while a chat operates; and the frame,
  a transparent click-through window (`public/computer-frame.html`) made through the one window
  factory and placed at the target's bounds, which the daemon refreshes when a call starts.
- **The per-chat switch is in the picker**, not in the `+` menu: in a project set to *Each chat*
  the chip shows as a dashed screen, opens the picker with the chat's switch, and picking a window
  turns computer use on for the chat. One place for the switch and the target.
- **Colours**: blue for an agent acting in a window, the app's question colour (not amber) while a
  card waits, so "waits for you" means one colour everywhere. The frame is shown while a chat acts
  or waits and for 1.5 s after, not all the time a target is held.
- Checked in a preview with a real Cua Driver 0.73.7 (installed by Install into the preview's own
  home) and a real Claude turn on a test window of Zomfy's own: background typing landed, the
  password card led with Deny and Deny sent nothing, the chip's Stop ended the turn. The frame's
  native window and the system-wide key run only in the Tauri app and were not checked on screen.

The whole screen (2026-12-16):

- **On the session** it is `ChatComputerUse.wholeScreen`, with no target beside it;
  `_harness/computerUse/pick` takes a window, `'whole-screen'` or null. Phones may not call it.
- **The check** (`guard.ts`) holds for both modes. A call's token, `target`, process and window must
  agree; any scope or target other than a window is refused; with the whole screen the window must be in
  a list read for that call. `delivery_mode` takes only `background` and `foreground` as written: Cua
  Driver ignores case, so `Foreground` used to run in the foreground with no card.
- **Zomfy's windows** (`zomfy-windows.ts`) are those of `zomfy.exe`, `zomfy-dev.exe` and the web view
  processes they start, or owned by one of those.
- **Right before a foreground call is sent**, after its card: the chat must still have the window; each
  point, a drag's end included, must lie in the window's last picture, and the window must have the size
  it had then; and no Zomfy window may lie where the pointer would go (for the wheel any window above
  the target, for the rest only one always on top, since the target is raised first).
- **LibreOffice**: Cua Driver clicks its elements with the real pointer even in the background, so that
  click asks as a foreground call does.
- **Password fields**: a read with a `query` or a small `max_depth` no longer counts as a look at the
  whole window, and after a read that was cut short typing needs an element token.
- **`get_desktop_state`** is always listed, so picking the whole screen in a running chat needs no new
  agent process, and refused without it. Its `screenshot_out_file` is not offered.
- **Reads without an approval**: the daemon answers Claude's and Codex's own asks for the reading tools
  of a chat with the whole screen; the other tools follow the permission mode.
- **The frame** is one click-through window per monitor, 1 px inside it, so that Windows does not take
  it for a full-screen app.
- Checked: the guard on every route by tests against a fake driver; telling Zomfy's windows on the real
  window list (program names only); the picker, the chip, the marks and the status bar menu in a
  preview with a stand-in driver and made-up windows, light and dark; the frame's page at a monitor's
  size. Not checked: a real agent turn with the whole screen on, the native frame on two monitors,
  LibreOffice, and an elevated window.

# Decisions

Decisions 1 to 7 were made by the person on 2026-12-10, each as recommended; 8 and 9 on 2026-12-16.

1. **Zomfy's own `computer` server stands in front of Cua Driver**, checking every call; Cua
   Driver's MCP is never handed to an agent directly. Only it can hold the agent to the picked
   window, ask for foreground and password typing, and stop it. (Not: the raw `cua-driver mcp` as
   a stdio server.)
2. **The agent may pick a window only where the project allows it** (*Agent may pick*, off by
   default), with an approval card showing the window each time. The person picking stays the main
   way.
3. **Turned on at three levels**: the host allows it, the project sets *Off* / *Ask per chat* /
   *On*, and in *Ask per chat* each chat turns it on. (Not: project only, as Claude in Chrome.)
4. **Only fields UIA marks as passwords are blocked** (a Deny-default card); a window whose tree
   cannot be read at all is typed into only after the person approves that window once per chat.
   (Not: refusing every field Zomfy cannot classify.)
5. **Windows first**; macOS and Linux each get their own spec.
6. **`Ctrl+Alt+Esc` stops** every operating chat, global while any chat operates, rebindable in
   Settings › Keyboard.
7. **Zomfy installs a pinned Cua Driver** (SHA-256 checked, one folder per version) and uses one on
   PATH only at the same version.
8. **The whole screen is a choice beside one window** (2026-12-16), picked by the person, for that chat
   only: reading needs no approval and any window may be acted in; foreground delivery and password
   fields are still asked every time; elevated windows, the secure desktop and Zomfy's own windows stay
   refused.[^whole-screen] The person set one condition: if the driver cannot guarantee that a screen
   coordinate misses those windows, desktop scope is for reading alone. It cannot, so it is.
9. **Zomfy's other chats may be in the whole-screen picture** (2026-12-16) that goes to the model
   provider. (Not: excluding Zomfy's windows from capture, which would also hide them from screen
   sharing and recording.)

# References

[^request]: The person's request in the Zomfy development conversation on 2026-12-10.
[^blog]: Cua blog, "Inside Windows computer-use", 2026-05-27.
[^actions]: Cua Driver desktop action support ledger (Windows/Win32 run 29257963004; shared web harnesses).
[^windows-skill]: cua-driver: Windows, sections Background window delivery and Programs that need administrator rights.
[^runtime]: cua-driver: Runtime, ownership, and authorization, sections Preflight and transport and Foreground boundary.
[^readme]: Cua Driver README, Optional visual perception, and the repository licence (MIT).
[^releases]: trycua/cua releases as listed on 2026-12-10.
[^hermes]: Hermes Agent `tools/computer_use/cua_backend.py`: "MCP over stdio to `cua-driver`".
[^code]: Zomfy daemon sources at the `development` head of 2026-12-10.
[^whole-screen]: The person's decision in the Zomfy development conversation on 2026-12-16.
[^driver-run]: Calls to the pinned `cua-driver.exe` on 2026-12-16; desktop pictures were discarded unseen.
[^driver-source]: trycua/cua at tag `cua-driver-rs-v0.73.7`.
