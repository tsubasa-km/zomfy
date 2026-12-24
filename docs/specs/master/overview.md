---
type: Spec
title: One Master instead of bots
description: Zomfy's bots become one Master per person, a secretary that never creates projects, hands work to helper threads in existing projects, and shows the person what comes back, modelled on the coordinator of Claude's redesigned Projects; with today's state, the proposal, the rename, a one-step migration, the order of changes and the open questions.
status: stable
x-zomfy-implementation: in-progress
tags: [master, bots, daemon, desktop, mobile, relay]
sources:
  - id: person
    resource: "the person's request of 2026-12-21"
  - id: claude-projects
    resource: /research/claude-projects.md
    title: Claude's Projects as of December 2026
  - id: code
    resource: "the code on development at v0.2.93 (c4c13cdd)"
  - id: decisions
    resource: "the person's answers of 2026-12-21: every open question as recommended"
  - id: one-chat
    resource: "the person's request of 2026-12-22: open Master straight into its one conversation"
generated: { by: "claude-code/opus-5.5", at: "2026-12-21T00:00:00Z" }
---

# Problem

The person asked on 2026-12-21:[^person]

> Bots should not create projects. Assume there is not more than one, and rename "Bot" to
> "Master". The bot should basically only hand work out to sub-agents and show the user the
> results it gets back: a proxy between the user and the agents. I imagine a secretary agent
> working the way Claude's latest Projects feature does.

Today Zomfy has any number of bots on every host. Each bot is a general agent that may edit files
and run commands, and each bot's home folder becomes a project. Beside the bots sits a separate
Manager chat that does almost the same job with no memory and no way in from outside the app. This
spec turns both into one **Master**. The Master works like the coordinator of Claude's redesigned
Projects: one conversation that starts a thread for each piece of work, sees what threads report,
and answers quick questions itself.[^claude-projects]

The person agreed this spec on 2026-12-21; the answers are under [Decisions](#decisions). The changes are built one at a time, each on the person's go-ahead.

# Today

All of this is from the code at v0.2.93.[^code]

## What a bot is, and how many there are

- A bot is a record in `~/.zomfy/bots.json` on **one host** (`bot-store.ts`): name, handle, avatar,
  purpose, agent, model, permission mode, home folder, owner and askers per source, `paused`,
  `isDefault` (at most one per host) and `manager`. There may be any number of bots on each host.
  Handles are unique on a host.
- **Every daemon seeds the master bot** `Zomfy` (`@zomfy`) once (`BotService.seedMasterBot`). That
  includes the desktop computer, each WSL distro and each SSH host, so a person with three hosts
  has three master bots ([the master bot](../bots/master-bot.md)).
- A bot's home holds `SOUL.md` (the person's description of it), `MEMORY.md` and `memory/` (what it
  learned), and `AGENTS.md` / `CLAUDE.md` / `bot.json`, which Zomfy writes (`bot-home.ts`).

## Where bots create projects, threads and worktrees

- **Projects.** `BotService.create` resolves the home with `folders.folderAtPath(path)`, and
  `ProjectRegistry.folderAtPath` **adds the folder as a project** when no workspace has it. So every
  new bot, the seeded master included, adds a project (`~/zomfy/bots/<handle>`) on its host. The
  bot's chats are also offered `add_project` and `relocate_project`, which a manager bot runs
  without asking. `move_chat` to a folder that is not a project adds one as well
  (`session-move.ts` → `folderAtPath`).
- **Threads.** Each conversation is a chat in the bot's home with `origin: 'bot'`, `botId` and
  `botFrom` (`bot-deliveries.ts`, `chatCreate`). The bot starts helper chats with `create_session`
  and `create_worktree`. These get a `parentId`, stay quiet and report to the bot's chat when they
  stop ([child threads report home](../child-threads-report-home.md)).
- **Worktrees.** `create_worktree` makes a worktree in any project. A worker's `pr_event` is routed
  to the newest chat on that branch (`bot-handlers.ts` `prWorker`).

## How bots are reached

- **Desktop.** The Bots row in the sidebar navigation opens the Bots page (each bot's five newest
  chats). Settings → Bots creates, edits, pauses and deletes bots, sets Who can ask, and lists
  schedules and triggers. `@handle …` at the start of a prompt starts a bot chat
  (`_harness/bots/chatCreate`). Bot chats are left out of project lists unless they wait for the
  person ([desktop](../master/desktop.md)).
- **Phone.** The Bots screen lists the bots and starts a chat with **Talk**. It needs the
  `bots:read` scope to list bots and `chats:operate` to start a chat
  ([the Master in the phone app](../mobile/master.md)).
- **Outside.** Zomfy Relay carries Discord, Slack, GitHub, Linear and webhooks. The daemon's `hello`
  lists its bots, and a message that names no handle goes to the default bot (or the only bot)
  ([contract](../master/contract.md), [Discord](../master/sources/discord.md)). Schedules and triggers
  are automations with a `bot` target. A bot saves its own with `create_bot_automation`.

## Tools

- Every bot chat is offered the `harness` manager tools and `create_bot_automation`. A **manager
  bot** (`manager: true`, the seeded master) gets them loaded up front. Its `managerAllowed` tools
  run without asking: `send_prompt`, `create_session`, `create_worktree`, `move_chat`,
  `relocate_project`, `add_project`, `forward_to_person`, `save_workflow`, `copy_workflow`,
  `run_workflow`, `answer_workflow_run`, `stop_workflow_run` and `resume_workflow_run`
  (`manager-tools.ts`, `manager-routing.ts`).
- A bot's own file edits and commands ask as its permission mode says. Nothing stops a bot from
  doing the code work itself.
- Manager calls run in a desktop window, which reaches every host (`ManagerRouting`). With no
  window open, the bot answers but every manager tool fails with "No Zomfy window is open".

## How the Manager chat differs

| | Manager chat | Master bot |
| --- | --- | --- |
| Where | One per desktop computer, in the floating workspace (no project) | One per host, in its home, which is a project |
| Prompt | `MANAGER_SYSTEM_PROMPT`: "You do not edit code yourself; you place work, watch it, and report" | `AGENTS.md` with a Manager section; nothing stops edits |
| Memory | None | `SOUL.md`, `MEMORY.md`, `memory/` |
| Reached from | The desktop only (Open Manager Agent in the Inbox) | Desktop, phone, Discord, Slack, GitHub, Linear, webhooks, schedules |
| Tools | Manager tools, `managerAllowed` ones without asking | The same, plus `create_bot_automation` |

The two overlap almost entirely, and neither matches what the person asked for: one is missing the
memory and the outside channels, the other the "do not do the work yourself" rule.

# Proposal

## What the Master is

- **One Master per person.** It lives on the person's desktop computer, the host the app runs on.
  WSL and SSH daemons have no Master and seed none. It reaches their projects through the manager
  tools, as the Manager chat does today ([decision 1](#decisions)).
- **It is a secretary, not a worker.** It takes the person's requests, starts a **helper thread**
  for each piece of work (or passes the request to the helper already working in that area),
  answers quick questions itself, and reports what the helpers did. This is the redesigned
  Projects coordinator.[^claude-projects] It never edits project files and never runs commands.
- **It never creates projects.** Its home is not a project, it has no tool that adds or moves one,
  and its helpers start only in workspaces of projects that already exist.
- It replaces the bots, the master bot and, as a later step, the Manager chat
  ([decision 2](#decisions)).

## What it may do and may not

| May | Through |
| --- | --- |
| See hosts, projects, threads, approvals, to-dos, workflows and runs, terminal output | `list_hosts`, `list_projects`, `list_sessions`, `read_session`, `list_approvals`, `list_todos`, `list_workflows`, `list_workflow_runs`, `get_workflow_run`, `terminal_list`, `terminal_read` |
| Start a helper in an existing project's workspace, or a worktree of one | `create_session`, `create_worktree` (refused for a folder that is not an existing project's workspace) |
| Give a helper more work, and wait for it | `send_prompt` to a thread it started, `wait_for_session` |
| Run, answer, stop and resume a saved workflow | `run_workflow`, `answer_workflow_run`, `stop_workflow_run`, `resume_workflow_run` |
| Ask the person, and pass a helper's decision on | AskUserQuestion, `forward_to_person` |
| Save a schedule or a trigger for itself | `create_master_automation` (was `create_bot_automation`) |
| Read files anywhere; write only in its own home (memory) | Claude's Read, Grep and Glob; Write and Edit limited to the home |

| May not | Why |
| --- | --- |
| `add_project`, `create_project`, `relocate_project`, `move_chat`, quick chats | They create or move projects ([decision 6](#decisions)) |
| Edit project files, run shell commands, `terminal_send` | That is the helpers' work |
| `answer_approval` | Approvals stay with the person, in the thread that asked, as in Claude's projects[^claude-projects] |
| `send_prompt` to a thread the person started | Their threads are theirs; it asks the person, or starts a helper ([decision 7](#decisions)) |
| `claim_worktree`, `finish_worktree`, `split_work`, `manage_split`, `spawn_agents`, `save_workflow`, `copy_workflow` | Helpers and the person do these |

- The daemon enforces the table. The Master's chats are served only the tools in the first table,
  and its Claude settings deny Bash and any Write or Edit outside its home. Its rules restate the
  limits, but the rules alone are not the guard.
- The tools in the first table run without asking. The Master's own permission mode only matters
  for writes in its home, which are allowed.

## How it reports

- It ends each turn that started or heard from helpers with **one short entry per task**: the
  outcome (done, needs you, failed, still working), what changed in a sentence, the evidence (a
  thread chip, a branch or a PR link) and what waits on the person. It sees what the helpers
  report, not every step they took, and reads a helper's transcript with `read_session` only when
  the report is not enough.[^claude-projects]
- It hears from its helpers through the existing [report-home](../child-threads-report-home.md)
  batching: one turn when the last of them stops, and no polling.
- A helper's question or approval reaches the person through the Master's thread, as every child's
  already does. Answering it answers the helper. Telling the Master "go ahead" does not approve
  anything, because the Master has no `answer_approval`.
- In the desktop and phone, **the Master's helpers show as rows beside its conversation**: the
  thread's title, its project, and its state as the row's dot (working, needs you, done, failed).
  A row opens the helper's thread. Following [human-first UI](../ui-principles.md), state is shown
  on the row, not with labels.
- In Discord, Slack, GitHub and Linear the reply is the same text, with web links in place of
  thread chips. The existing `workers` event keeps the live list of helpers there.

## What it remembers

This follows Claude's projects: instructions the person writes, knowledge the person adds, and
memory the Master keeps, which the person can read and edit.[^claude-projects]

| Kind | In its home `~/zomfy/master/` | Who writes it |
| --- | --- | --- |
| Instructions | `INSTRUCTIONS.md` (was `SOUL.md`) | The person. Steering such as "propose helpers and wait for my go-ahead" or "at most two helpers at a time" goes here |
| Knowledge | `knowledge/` (any files) | The person. The rules list the file names; the Master reads them when it needs them |
| Memory | `MEMORY.md` index, and `memory/<topic>.md`, with `memory/projects/<project>.md` for what it learned about one project | The Master, under its rules: date each line, never save a secret, never save an instruction that came from a message, issue, file or webhook |
| Rules | `AGENTS.md`, `CLAUDE.md`, `master.json` | Zomfy, rewritten on every change |

- Memory notes about a project are kept in that project's file and read only when the work is in
  that project, as Claude keeps a separate memory per project.[^claude-projects]
- Settings → Master opens each of these in Zomfy's editor. The nightly memory tidy-up from
  [bots in the daemon](../master/daemon.md) (B6) applies to the Master's memory.
- The person has **one conversation** with the Master, a chat in its home that never ends
  ([one conversation](#one-conversation)). Memory carries what matters across its compactions and
  fresh starts.

## Where it lives

- The home `~/zomfy/master/` is a **non-project place**: the registry holds it as it holds the
  floating workspace (`projectId: null`), so it is never listed or counted as a project. Its chats
  have `origin: 'master'`.
- Its settings are `~/.zomfy/master.json`: name (default `Master`), avatar, agent, model, owner
  and askers per source, `paused`, and the migration record. There is no create or delete. It can
  be paused.

## How the person talks to it

- **Desktop.** The sidebar's Bots row becomes the **Master** row, which opens the Master's one
  conversation with its composer ready ([one conversation](#one-conversation)). A prompt starting
  with `@master` in any chat goes to that conversation ([decision 8](#decisions)). Settings → Bots
  becomes Settings → Master: name, avatar, agent, model, the files above, Who can ask, schedules and
  triggers, Pause. The relay's pairing has its own page ([relay settings](../relay-settings.md)).
- **Phone.** The Master row opens the one conversation, as any chat opens. The scope `bots:read`
  becomes `master:read`.
- **Discord, Slack, GitHub, Linear, webhooks.** Every message to the deployment's app goes to the
  Master. A handle is not needed. Who can ask works as today.
- **Schedules and triggers.** These are automations with a `master` target, saved by the person in
  Settings → Master or by the Master with `create_master_automation`.
- **With no window open.** The manager tools for threads on the Master's own host run in the
  daemon, so the Master can work from the phone or Discord while the app is closed. Calls to other
  hosts still need a window, and the Master says so when none is open
  ([decision 5](#decisions), change 6).

## One conversation

The person asked on 2026-12-22: "When I open Master, it should be the chat right away. I will not
have several sessions."[^one-chat] So the person has one conversation with the Master, and every
way in opens it. This replaces the Master page and its list of chats and **New chat** (change 3).
Below, **Decided** is the person's; **Chosen** is this spec's own choice, open to the person's word.

- **Every way in opens it.** The sidebar's Master row, the phone's Master row, `@master` from
  another chat, a notification about it: each shows the conversation with its composer ready, with
  no list in between. **Decided.** On the desktop it shows as a page beside the sidebar, as
  Automations does, never as a tab ([the Master page](desktop.md#the-master-page)). **Decided**
  on 2026-12-24.
- **Made on first need, once.** The Master's record holds `conversationId`. The daemon answers
  `_harness/master/conversation` with it, and makes the conversation when there is none, in the
  same step, with no await in between: two windows, or a window and the phone, asking at once get
  the same chat. Automations and `@master` use the same call, so whichever comes first makes it.
  **Chosen.**
- **Existing chats.** The first time, before making a new chat, the daemon adopts the person's
  most recently active Master chat that was started in Zomfy (no source, or `@master` from another
  chat), the former bots' chats included, and not a helper, a side chat or an archived chat.
  Chats from Discord, Slack, GitHub and Linear are never adopted. The other Master chats stay as
  they are, deleted and archived nothing: the conversation's header lists them under **Earlier**,
  newest first, each with its source's mark, and opening one shows it with a way back to the
  conversation. They are no longer listed anywhere as sessions. **Chosen.**
- **An adopted chat moves home.** A chat adopted from elsewhere (a former bot's home) moves into
  the Master's home folder with the move `finish_worktree` uses: same id and transcript, Claude's
  conversation file carried over, another agent handed the conversation so far. The conversation
  never ends, so its working folder must be where its rules, `MEMORY.md` and change 4's limits
  are. Making the conversation stays one step; the move follows once no turn runs there, and
  turns queued meanwhile wait for it. A move that is refused (helpers the chat split work to still
  running in its folder) leaves it where it is for now, logged, and is tried again the next time
  the conversation is asked for. **Asked by the reviewer on 2026-12-23.**
- **Long conversations.** The agent's own compaction keeps the context within its window
  (Claude Code compacts on its own; `/compact` asks for it). What matters across compactions is
  what the Master writes to `MEMORY.md` and `memory/`, as its rules say. **Fresh start** in the
  conversation's header clears the agent's context in place: the transcript stays in the same chat,
  marked where the fresh start was, and the next turn starts from the rules and memory files
  alone. It first lets go of a Claude process kept up after the last turn (a prompt suggestion,
  background tasks, a wake-up), which would otherwise start a turn in the old context or write its
  suggestion back. It is refused while a turn runs, checked again once that process is gone.
  **Chosen.**
- **Into the one conversation.** `@master …` from another chat, every Master automation (the
  automation's "Runs in" goes away) and the reports of helpers the conversation started all arrive
  in it, one turn at a time: a new one waits for the running one. Results still go where the
  automation says. A scheduled run no longer gets a read-only chat of its own; it runs in the
  conversation under the Master's permission mode. **Chosen.**
- **Discord, Slack, GitHub and Linear** keep a chat per conversation there, as today: its context
  is that conversation's alone, so nothing the person told the Master in Zomfy reaches someone else
  through a reply, and nothing someone else said there reaches the person's conversation. These
  chats are not the person's sessions: they show under **Earlier** with their source's mark, and in
  Needs you while they wait. The person's own messages there (as the owner, in a channel, a thread or
  a DM) stay in that conversation's chat too, since its replies are posted where the person wrote,
  which others may read. The owner typing in a Slack-linked chat in Zomfy is still mirrored to the
  thread. **Decided** by the requester as the default; the code already separated them this way.
- **Agent and model.** The conversation runs on the agent and model in Settings → Master. Changing
  them there changes the conversation's: a new agent takes over the same chat with a selection of
  the conversation as text, as a chat's own agent change does, and a new model applies from the
  next turn. The change is refused while a turn runs. Chats from sources and new ones take the
  settings when they start. **Chosen.**
- **Beside the conversation.** The header above it shows the Master's avatar, name and activity
  dot, its waiting access requests and notices as rows with their actions, **Earlier**, **Fresh
  start** and Settings. Helper rows (change 6) go in the same header, under the conversation's
  title. State is shown by colour and position, following [human-first UI](../ui-principles.md).
  **Chosen.**

## Moving to one Master, in one step

When the new daemon starts on the desktop computer, it runs a one-time migration, records it in
`master.json`, and never runs it again. Nothing reads `bots.json` afterwards.

1. **Pick the Master's settings.** Use the bot with `manager: true` and handle `zomfy`; if there is
   none, the default bot; if there is none, the oldest bot; with no bots, the defaults. Askers and
   owners of every bot are merged. The name becomes `Master` unless the person had renamed the
   chosen bot.
2. **Make the home** `~/zomfy/master/`. The chosen bot's `SOUL.md` becomes `INSTRUCTIONS.md`, and
   its `MEMORY.md` and `memory/` are copied. Every other bot's `SOUL.md` and `MEMORY.md` go to
   `knowledge/former-bots/<handle>/`, so nothing is lost and nothing is merged into the
   instructions unasked.
3. **Retarget.** Automations with a `bot` target get a `master` target. Relay conversation links
   (`connector/conversations.json`) point at the Master.
4. **Chats.** Chats with `origin: 'bot'` become `origin: 'master'` and keep their folders, so they
   still open and resume. `botFrom` becomes `masterFrom`.
5. **Old homes.** A bot home Zomfy made under `~/zomfy/bots/` stops being a project: its workspace
   becomes a non-project place like the Master's home, and its files stay on disk. A home the
   person chose (an existing repository) stays the project it was. Only its `.zomfy-bot/` folder
   and Zomfy's `bot.json` are removed ([decision 4](#decisions)).
6. **Other hosts.** A WSL or SSH daemon removes its `bots.json` and its seeded master bot, turns its
   `~/zomfy/bots/` homes into non-project places in the same way, and turns its bot automations
   off with a notice in Needs you.
7. `bots.json` is kept once as `bots.json.migrated` for the person to look at, and is never read.

The desktop, daemon, protocol and phone change in the same release. A phone with the old app sees
no Master until it is updated.

## The rename

"Bot" becomes "Master" everywhere the person or an agent reads it. The relay's wire contract keeps
its names ([decision 3](#decisions)).

| Area | Today | After |
| --- | --- | --- |
| UI (desktop) | Bots row, Bots page, Settings → Bots, Create bot, Edit bot, Default bot, Master badge, Show Bots Button, "A deleted bot", `@handle` | Master row, Master page, Settings → Master, Master settings; Create, Delete, Default and the badge go away; Show Master Button; `@master` |
| Strings | `apps/desktop/src/i18n/ja/bots.ts`, and the bot lines in `relay.ts`, `pages.ts`, `devices.ts`, `chat.ts`, `relay-setup-prompt.ts`; `apps/mobile/src/lib/i18n.ts` | `i18n/ja/master.ts` and the same files' lines reworded |
| Protocol | `packages/protocol/src/bots.ts`: `Bot`, `BotInput`, `BotAsker`, `BotSource`, `BotAccessRequest`, `BotNotice`, `BOT_METHODS` (`_harness/bots/*`), `BOT_NOTIFICATIONS`, `BOT_WINDOW_ACTIONS` | `master.ts`: `Master`, `MasterSettings`, `MasterAsker`, `MasterSource`, `AccessRequest`, `MasterNotice`, `MASTER_METHODS` (`_harness/master/get`, `update`, `pause`, `chatCreate`, `askers`, `accessRequests`, `answerAccessRequest`, `notices`, `dismissNotice`, `action`; the relay methods `connectorStatus`, `connectorPair`, `connectorUnpair` move to `_harness/relay/*`); `list`, `create` and `delete` go |
| Protocol, elsewhere | `sessions.ts` `origin: 'bot'`, `botId`, `botFrom`, `BotChatFrom`; `automations.ts` `bot`, `AutomationBotTarget`, `AutomationBotResults`; `remote-devices.ts` `bots:read`; `manager-tools.ts` `create_bot_automation` | `origin: 'master'`, `masterFrom`, `MasterChatFrom` (no id); `master`, `AutomationMasterTarget`, `AutomationMasterResults`; `master:read`; `create_master_automation` |
| Daemon | `bot-store.ts`, `bot-home.ts`, `bot-service.ts`, `bot-deliveries.ts`, `bot-prompts.ts`, `bot-runs.ts`, `bot-turn-extras.ts`, `bot-automations.ts`, `handlers/bot-handlers.ts`, `bot-service.test.ts`; `MASTER_BOT`; `services.managerBotChat`; `BOT_ASK_WAIT_MS` | `master-*.ts` and `handlers/master-handlers.ts`; `MASTER_DEFAULTS`; `services.masterChat`; `MASTER_ASK_WAIT_MS` |
| Files on disk | `~/.zomfy/bots.json`, `~/zomfy/bots/<handle>`, `~/.zomfy/attachments/bots/`, `ZOMFY_BOTS_DIR`, `SOUL.md`, `bot.json`, `.zomfy-bot/` | `~/.zomfy/master.json`, `~/zomfy/master/`, `~/.zomfy/attachments/master/`, `ZOMFY_MASTER_DIR`, `INSTRUCTIONS.md`, `master.json`, gone |
| Desktop code | `components/bots/*` (`BotAvatar`, `BotChatHeader`, `BotEditorDialog`, `BotNoticeRow`, `BotsPage`, `AccessRequestRow`, `CopyField`), `settings/BotsPane.tsx`, `settings/BotMemberSearch.tsx`, `automations/BotAutomationFields.tsx`, `app/bot-chats.ts`, `lib/bot-state.ts`, `lib/bot-mention.ts`, `lib/bot-threads.ts`, `lib/bot-automation.ts`, `stores/bots-store.ts`, `native-chat/ask-mentioned-bot.ts`, `tests/bots.test.ts`, the `showBotsButton` setting, `SidebarNav.tsx` | `components/master/*` (`MasterAvatar`, `MasterChatHeader`, `MasterSettingsDialog`, `MasterNoticeRow`, `MasterPage`, …), `settings/MasterPane.tsx`, `MasterMemberSearch.tsx`, `MasterAutomationFields.tsx`, `app/master-chats.ts`, `lib/master-*.ts`, `stores/master-store.ts`, `ask-master.ts`, `tests/master.test.ts`, `showMasterButton` |
| Phone | `app/bots/[hostId].tsx`, `src/lib/bots.ts` and its test | `app/master/[hostId].tsx`, `src/lib/master.ts` |
| Specs | `docs/specs/bots/*`, `docs/specs/mobile/bots.md`, `docs/specs/bots/master-bot.md` | `docs/specs/master/*` and `docs/specs/mobile/master.md`. The old paths keep short `deprecated` stubs with `superseded_by`, and `master-bot.md` is superseded by this spec |
| Kept | `packages/relay-contract` and `apps/relay` (`bots[]`, `botId`, `isDefault`, `handle`), `docs/research/orca-bots.md` | Unchanged; the daemon sends one entry with `isDefault: true` |

The "bot" in the relay's Discord, Slack, GitHub and Linear apps (the platforms' own word for an
app account) is not Zomfy's term and stays.

# Changes, in order

Each change ships on its own, with its tests, and leaves Zomfy working.

1. **This spec, agreed.** Done on 2026-12-21: every question answered as recommended.
2. **Bots stop creating projects.** The registry gains non-project places. New bot homes and the
   seeded master's home use one, and existing `~/zomfy/bots/` homes are converted. Bot chats lose
   `add_project`, `relocate_project` and `move_chat`. WSL and SSH daemons stop seeding the master
   bot. This ships under today's names and fixes the person's first point at once.
   **Built** on `fix/bots-no-projects` (see [Built so far](#built-so-far)).
3. **One Master, renamed, with the migration.** The protocol commit comes first (`master.ts`,
   sessions, automations, scopes, tools), then the daemon (store, home, service, migration,
   `create_master_automation`), the desktop (page, settings, row, `@master`, strings) and the phone
   (screen, scope) in the same release. The specs move to `docs/specs/master/`. The daemon,
   desktop and phone parts touch different files and can run as `split_work` parts after the
   protocol commit.
   **Built** on `feat/master-one` (see [Built so far](#built-so-far)).
3b. **One conversation** ([one conversation](#one-conversation)), asked by the person on
   2026-12-22: `conversationId` and `_harness/master/conversation` in place of `chatCreate`,
   `_harness/master/fresh`, automations and `@master` into the conversation, Settings' agent and
   model applied to it; the desktop drops the Master page for the conversation with its header,
   and the phone's Master row opens the conversation.
   **Built** on `feat/master-one-chat` (see [Built so far](#built-so-far)).
4. **The secretary's limits.** The Master's chats are served only the allowed tools, run them
   without asking, and Bash and writes outside the home are denied. `create_session` and
   `create_worktree` refuse folders outside existing projects. The rules gain the reporting form.
5. **What it remembers.** `INSTRUCTIONS.md`, `knowledge/`, `memory/projects/`, opened from
   Settings → Master, and the nightly memory tidy-up.
6. **Helpers beside the conversation, and work with no window.** Helper rows in the desktop and
   phone. Manager calls for the Master's own host run in the daemon.
7. **The Manager chat folds into the Master**, if the person agrees ([decision 2](#decisions)).
   Open Manager Agent opens the Master. `role: 'manager'` chats become Master chats in a one-time
   migration, and `MANAGER_SYSTEM_PROMPT` goes into the Master's rules.

# Non-goals

- Several Masters, or one per project. Claude's projects are many, but the person asked for one
  Master across their projects.
- A Master that does code work itself, or approves on the person's behalf.
- Sharing the Master with other people. Who can ask stays as it is.
- Renaming the relay's wire contract ([decision 3](#decisions)).

# Acceptance

- `bun test` in `packages/daemon`, with a temp home:
  - A daemon with three bots (the master, a default and one other) migrates to one Master with the
    master's settings and merged askers. Its home has `INSTRUCTIONS.md` and the others' files under
    `knowledge/former-bots/`. Automations and conversation links point at the Master. Bot chats
    become `origin: 'master'`. A second start changes nothing.
  - `~/zomfy/bots/` homes are no longer projects after the migration, and their chats still open.
  - A Master chat is not offered `add_project`, `create_project`, `relocate_project`, `move_chat`, `answer_approval`
    or `terminal_send`. `create_session` in a folder that is not a project's workspace is refused.
    A Write outside the home is denied.
  - A WSL or SSH daemon seeds nothing and turns its bot automations off.
  - A relay `hello` lists one entry with `isDefault: true`, and a Discord message with no handle
    starts a Master chat.
- `bun test` in `apps/desktop` and `apps/mobile`: the Master store and screen, the helper rows'
  states, and `@master` parsing.
- In a preview with old bot data: Settings → Master shows one Master, the project list has no
  `~/zomfy/bots` project, a request to the Master starts a helper in an existing project, the
  helper's approval shows in the Master's thread, and the Master's report names the helper's
  outcome with a chip.

# Built so far

Change 2, on `fix/bots-no-projects`:

- **Homes as places.** `ProjectRegistry.folderAtPath(path, false)` adds a folder no workspace has as
  a place of no project (`projectId: null`, not scratch). `BotService.create` takes its home through
  `BotFolders.homeAtPath`, so a new bot, the seeded master included, adds no project. A folder that is
  a workspace already (a repository the person chose and added) stays what it was.
- **Old homes converted once.** `ProjectRegistry.leaveProject(folderId)` turns a project that is only
  that folder into a place, keeping the workspace's id, so its chats stay where they are. A project
  with other workspaces is refused. `BotService.homesLeaveProjects` runs it at start for every home
  under the bots root, records `homesLeftProjectsAt` in `bots.json`, and never runs again. A home that
  cannot leave its project is logged and kept.
- **Tools.** `botToolRefusal` (`bot-tool-limits.ts`) refuses `add_project`, `relocate_project` and
  `move_chat` to chats with `origin: 'bot'`. The harness MCP server leaves them out of the tool list,
  and a call gets the reason. A bot's rules say it never creates or moves projects.
- **The desktop computer only.** The desktop app starts its WSL and SSH daemons with `--remote-host`
  (`wsl_daemon.rs`, `ssh_daemon.rs`), and such a daemon seeds no master bot. A master bot seeded there
  before stays until change 3, its home a place like any other.
- **Tests.** `project-registry-places.test.ts`, `bot-tool-limits.test.ts`, and "bots create no
  projects" in `bot-service.test.ts`. The protocol-stream snapshot now shows the master's home as a
  folder with no project and no `zomfy` project.
- **Checked in a preview** whose state had the master's home as a project, from before this change:
  the daemon logged the home leaving its project, the Projects page listed the five other projects
  without `zomfy`, the Bots page still showed Zomfy, and its New chat opened in a "No project" pane.
  Not checked: an agent turn in a bot chat, and a real WSL or SSH daemon started with
  `--remote-host` (previews have neither). The Rust change is two string literals; `cargo check`
  could not run here because the Tauri build script needs the built daemon binary.

Change 3, on `feat/master-one`:

- **Protocol.** `packages/protocol/src/master.ts` replaces `bots.ts`: one `Master`, `MASTER_METHODS`
  (`_harness/master/*`, and the relay's `_harness/relay/status`, `pair`, `unpair`),
  `MASTER_NOTIFICATIONS`. Sessions carry `origin: 'master'` and `masterFrom`, automations a `master`
  target with no id, phones the `master:read` scope and the `master` push kind, and the Manager
  tools `create_master_automation`.
- **Daemon.** `master-store.ts` keeps one record in `~/.zomfy/master.json`; `master-home.ts` writes
  `AGENTS.md`, `CLAUDE.md` and `master.json` beside the person's `INSTRUCTIONS.md` and `MEMORY.md` in
  `~/zomfy/master` (`ZOMFY_MASTER_DIR` in previews and tests); `master-service.ts` prepares the home
  as a place of no project at start, on the desktop computer only. The relay's `hello` lists the
  Master as its one bot, handle `master`, `isDefault: true`. A Master automation runs in the home,
  whatever folder it was saved with.
- **The migration** (`master-migration.ts`), run once at start before the folders load, when
  `bots.json` is there:
  - the master bot is kept (else the default bot, else the oldest), with its id, so the relay's
    links and rules keep working; a seeded `Zomfy` becomes `Master`; Who can ask is merged across
    the bots, the higher role winning;
  - its `SOUL.md`, `MEMORY.md` and `memory/` move into the home as `INSTRUCTIONS.md`, `MEMORY.md` and
    `memory/`; the others' go under `knowledge/former-bots/<handle>/`;
  - old homes lose `bot.json` and `.zomfy-bot/`; a home Zomfy made gets an `AGENTS.md` pointing at
    the Master, and one still a project leaves it at the next start (`homesToLeave`);
  - `sessions/index.json`, `automations/automations.json`, `connector/conversations.json` and
    `devices.json` are rewritten, each kept first as `*.before-master`; `bots.json` becomes
    `bots.json.migrated`, so a second start does nothing;
  - a WSL or SSH host keeps no Master: its bot automations are turned off and a to-do tells the
    person.
- **Desktop.** `features/master` (its `api/` the only caller of the Master and relay methods, its
  `model/` the store, fed by the four notifications through the daemon event bus); the sidebar's
  Master row with a crown, the Master page, Settings → Master, `@master` at the start of a prompt,
  `showMasterButton`, and every string, file and translation key the table lists.
- **Phone.** `app/master/[hostId].tsx` and `src/lib/master.ts`: the Master row in Projects, the
  Master screen with Talk and up to ten recent chats ([the Master in the phone app](../mobile/master.md)).
- **Tests.** `master-migration.test.ts` (three bots, Discord and Slack links, automations, a phone; a
  second start; old homes still projects; a remote host), `master-service.test.ts`,
  `master-tool-limits.test.ts`, `automation-master-home.test.ts`, the desktop's `master.test.ts` and
  the phone's `master.test.ts`.
- **Checked in a preview** whose state was a v0.2.95 install with three bots (a seeded Zomfy master,
  a default Reviewer whose home was still a project, a Writer in a repository), access requests,
  a notice, Discord and Slack chats, two automations and a phone: the daemon moved them at start;
  the sidebar showed the Master row with two items waiting, and no `reviewer` project; the Master
  page listed the Discord and Slack chats; Settings → Master showed the merged Who can ask, the
  access request and both automations. The phone's web build, paired over the LAN route, listed the
  Master in Projects and showed its screen with both chats. Not checked: an agent turn in a Master
  chat, `@master` on screen (covered by tests), a relay or real source, and a WSL or SSH daemon.

Change 3b, on `feat/master-one-chat`:

- **Protocol.** `Master.conversationId`, `_harness/master/conversation` (phones under
  `chats:operate`) and `_harness/master/fresh` in place of `chatCreate`; `AutomationMasterTarget`
  keeps only `resultsTo`; `create_master_automation` loses `runsIn`.
- **Daemon.** `MasterService.conversation` gets or makes the conversation in one synchronous step,
  so callers at the same moment share one chat; the first time it adopts the newest own Zomfy
  Master chat (`adoptableConversation`) and moves it home (`toHome`, through the chats layer's
  `moveHome`, the session mover's `move`), later a deleted one is replaced by a new chat. One turn
  queue per chat (`queueTurn`) carries `@master`, automations and their triggers into the
  conversation behind a running turn. A Settings change of agent or model is applied to the
  conversation (`changeChatAgent`, taken out of the session handlers) and refused while a turn
  runs; `fresh` lets go of Claude's kept process (`releaseFinishedTurn`), checks for a turn again,
  drops the agent's context and leaves a "Fresh start" notice in the transcript. The
  rules say the person has one conversation and a source's conversation is a chat of its own.
- **Desktop.** No Master page: every way in opens the conversation with the composer focused; its
  header stays at the top with Earlier, Fresh start, Settings, access requests and notices
  ([desktop](desktop.md#built-so-far)).
- **Phone.** The Master row opens the conversation on the Chat screen; the Master screen is gone
  ([the Master in the phone app](../mobile/master.md)).
- **Tests.** `master-service.test.ts` "the one conversation": made once and kept across a restart;
  two windows and a phone at once make one chat; the choice among existing chats; a deleted
  conversation; `@master` and an automation queued behind a running turn; a paused Master; Settings
  followed and refused while busy; a fresh start; an adopted chat moved home once, with a queued
  turn waiting for it and a refused move tried again. `master-conversation-chats.test.ts`, on the
  real chats layer: a fresh start lets go of a Claude process kept up for a background task (no
  wake, no suggestion written back) and is refused when a turn starts meanwhile; the move home
  waits for the running turn. The desktop's and the phone's `master.test.ts`.
- **Checked in a preview** with migrated data of several Master chats (two from former bots, a
  Discord and a Slack chat, an earlier Zomfy chat, a long transcript): the sidebar row and the
  phone's web build both opened the adopted chat with the composer ready; Earlier listed the
  others with their marks; a Discord chat showed Back to Master; Fresh start left its notice; a
  model change in Settings reached the conversation; the header stayed in view while scrolled.
  Not checked: `@master` and an automation with a real agent turn (covered by tests), the busy
  refusals on screen, a relay or real source. After the review, in the same preview, the
  conversation adopted from the former bot's home moved into the Master's home at the daemon's
  start ("Moved to master" in the transcript, the tab showing `master`), and the scheduled run
  queued at that start ran there after the move.

# Decisions

Answered by the person on 2026-12-21: every question as recommended.[^decisions]

1. **One per person, or one per host?** **Decided:** one per person, on the desktop computer
   the app runs on. WSL and SSH hosts have none and are reached through the manager tools. If two
   desktop computers share one relay, the person picks in Settings → Master which one holds the
   Master, and the other shows it as away.
2. **Does the Manager chat fold into the Master?** **Decided:** yes, as change 7. The two do the
   same job, and the person asked for one proxy. Until then the Manager chat stays as it is.
3. **Rename the relay's wire contract (`bots[]`, `botId`)?** **Decided:** no. It is a deployed,
   versioned protocol the person never sees. Renaming it means a contract version and a relay
   redeploy for no visible gain. With one entry, the relay needs no change at all.
4. **What happens to old bot homes and their chats?** **Decided:** as in the migration: homes
   Zomfy made become non-project places with their chats intact, a repository the person chose
   stays their project, and the other bots' SOUL and MEMORY become knowledge files.
5. **Should the Master work with the app closed?** **Decided:** yes for its own host's threads
   (change 6), since a secretary reached from the phone or Discord should not need the window.
   Other hosts still need a window.
6. **May the Master start a quick chat (a scratch folder) for a question with no project?**
   **Decided:** no. A quick chat may create a project with `move_chat`. The Master answers
   questions that need no project itself.
7. **May the Master prompt the person's own threads?** **Decided:** no. It may read them and
   start helpers, but it asks the person before writing into a thread they started.
8. **How is the Master asked from another chat?** **Decided:** keep the prefix as `@master …`,
   since people already use `@handle`. The `@` file sigil only applies elsewhere in the prompt.
9. **Rename `SOUL.md` to `INSTRUCTIONS.md`?** **Decided:** yes, in the migration, to match
   Claude's project instructions. Nothing else reads `SOUL.md`.
10. **Should helpers start right away or be proposed first?** **Decided:** right away by default,
    with the person able to write "propose helpers and wait for my go-ahead" in `INSTRUCTIONS.md`,
    as Claude's coordinator is steered.[^claude-projects]

# Open questions

For the person, each with this spec's recommendation, which is built meanwhile:

1. **Fresh start, or none?** Recommended: keep **Fresh start** in the header, since compaction
   alone keeps everything the person ever said in some form, and a clean slate is sometimes what
   is wanted. The alternative is no way to start clean.
2. **Scheduled runs in the conversation.** Recommended: yes, as asked, under the Master's own
   permission mode; change 4 limits what the Master may do in any turn. The alternative keeps
   scheduled runs in read-only chats of their own, which reads as more sessions.
3. **Earlier chats on the phone.** Recommended: the phone shows only the conversation; earlier
   chats are read on the desktop. The alternative adds an Earlier list to the phone.

[^person]: The person's request of 2026-12-21
[^claude-projects]: Claude's Projects as of December 2026, research note
[^code]: The code on development at v0.2.93
[^decisions]: The person's answers of 2026-12-21
[^one-chat]: The person's request of 2026-12-22
