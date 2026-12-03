---
type: Research
title: "Desktop as-is: component diagram"
description: "The desktop app's files grouped into areas by what the person does, with the measured import dependencies between the areas and into the shared modules (session-store, daemon-connection, chat-actions, stores)."
status: draft
tags: [architecture, refactoring, desktop, c4]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T04:40:00Z" }
---

# Desktop components (as-is)

A C4 component view of `apps/desktop` as it is at `21a5399`. The code has no feature folders, so the
areas below are drawn from file paths and names, by what the person does; the code does not know
them. Numbers are runtime imports (type-only edges left out) between files of two areas, from
`bun scripts/arch/import-graph.ts apps/desktop` grouped with the rules at the end. Raw graph numbers
are in [desktop-measurements.md](desktop-measurements.md); state is in [desktop-state.md](desktop-state.md).

# Container context

```mermaid
C4Container
  Person(person, "Person")
  System_Boundary(desktop, "Desktop app (apps/desktop)") {
    Container(web, "Web UI", "React 19, TypeScript, Vite", "627 modules, 88,740 lines in src/")
    Container(shell, "Native shell", "Tauri 2, Rust", "src-tauri: 9 files, 2,627 lines; starts daemons, SSH, tray, file drop")
  }
  Container_Ext(daemon, "Daemon", "Bun", "packages/daemon; one per host: local, each WSL distro, each SSH host")
  Container_Ext(protocol, "Protocol", "TypeScript", "packages/protocol; imported by 267 desktop files")
  Rel(person, web, "Uses")
  Rel(web, shell, "invoke: 12 commands, from 27 files")
  Rel(shell, daemon, "Starts / finds (ensure_local_daemon, start_wsl_daemon, start_ssh_daemon)")
  Rel(web, daemon, "ACP over WebSocket, one connection per host (daemon-connection.ts)")
  Rel(web, protocol, "Types, method and notification names")
```

# Component diagram

Feature areas (rounded) and the shared modules they lean on (boxes). An arrow is "imports"; its label
is the number of runtime import edges. Only edges with 8 or more imports are drawn (42 edges);
`components/ui` (shadcn kit), `i18n` and unassigned helpers are left out because every area uses
them. The full edge list has 56 pairs of areas that import each other in both directions.

```mermaid
flowchart LR
  subgraph features[Feature areas]
    chat([Chat: composer, transcript<br/>112 files · 12,921 lines])
    sidebar([Sidebar: thread and project list<br/>41 · 7,152])
    tabs([Tab layout, panes, drawer, floating panel<br/>62 · 9,259])
    editor([Editor and files<br/>76 · 12,645])
    scm([Source control and checks<br/>25 · 4,584])
    rsb([Right sidebar shell, session panel<br/>25 · 2,650])
    term([Terminal<br/>34 · 3,467])
    wf([Workflows<br/>39 · 5,793])
    settings([Settings<br/>27 · 4,773])
    proj([Projects and hosts<br/>26 · 2,771])
    shellA([App shell: App, palette, status bar, keys<br/>35 · 4,627])
  end
  subgraph shared[Shared modules]
    SS[session-store.ts<br/>1,162 lines · fan-in 244]
    DC[daemon-connection.ts<br/>831 lines · fan-in 137]
  end

  chat -->|22| SS
  chat -->|22| DC
  chat -->|14| wf
  chat -->|13| settings
  chat -->|9| term
  chat -->|8| tabs
  sidebar -->|17| SS
  sidebar -->|17| chat
  sidebar -->|16| proj
  sidebar -->|13| DC
  sidebar -->|9| scm
  sidebar -->|9| tabs
  tabs -->|19| term
  tabs -->|19| SS
  tabs -->|17| shellA
  tabs -->|15| sidebar
  tabs -->|14| chat
  tabs -->|11| proj
  tabs -->|8| settings
  tabs -->|8| DC
  tabs -->|8| editor
  editor -->|16| DC
  editor -->|16| SS
  editor -->|13| rsb
  rsb -->|17| chat
  rsb -->|8| SS
  scm -->|10| SS
  scm -->|8| DC
  term -->|10| SS
  term -->|9| DC
  wf -->|13| DC
  settings -->|14| shellA
  settings -->|10| SS
  settings -->|8| DC
  proj -->|15| sidebar
  proj -->|13| SS
  proj -->|11| DC
  shellA -->|17| settings
  shellA -->|16| SS
  shellA -->|11| proj
  shellA -->|10| tabs
  shellA -->|9| chat
```

The smaller areas follow the same pattern and are in the table: automations, bots, inbox and tasks,
remote devices, manager, dev tools.

Reading the diagram:

- **Two hubs.** Every feature area imports `session-store.ts` and `daemon-connection.ts` directly
  (chat 22 + 22, editor 16 + 16, sidebar 17 + 13, …). There is no feature-level API between a view
  and the daemon: 63 `.tsx` files call `harnessRequest` themselves
  ([desktop-daemon-connection.md](desktop-daemon-connection.md)).
- **Areas import each other both ways.** 56 pairs of areas have imports in both directions, among
  them sidebar ↔ projects (16 / 15), tab layout ↔ app shell (17 / 10), app shell ↔ settings (17 / 14),
  chat ↔ tab layout (8 / 14), chat ↔ sidebar (6 / 17), chat ↔ right sidebar (4 / 17). Cycle 1 in
  [desktop-measurements.md](desktop-measurements.md#cycles) (28 modules) is the file-level form of
  chat ↔ tab layout ↔ right sidebar ↔ terminal.
- **Tab layout is a second hub.** It depends on 12 areas: it renders every kind of tab and panel
  (chat, terminal, editor, browser, source control), so the panel registry
  `components/tab-layout/workspace-panels.tsx` imports the views of all of them.
- **The shared modules import features back.** `session-store.ts` imports the tab layout (5 edges),
  projects and hosts (3), chat (2), sidebar, workflows, terminal and settings (1 each).
  `daemon-connection.ts` imports chat (5), projects (3), settings (2), workflows (2), and inbox,
  automations, bots, remote devices, editor (LSP) and manager (1 each): 11 areas in all.

# Areas

| Area | Folders and files (main) | What the person does there | Depends on (runtime imports, ≥ 4) |
|---|---|---|---|
| **Chat** | `components/native-chat/` (73 files), `components/ThreadView.tsx`, `components/QuickStart.tsx`, `components/markdown-editor/`, `chat-actions.ts`, `chat-transcript.ts`, `chat-rename-archive.ts`, `chat-seen.ts`, `side-chat-actions.ts`, `agent-notifications.ts`, `stores/{chat, chat-memo, composer-connectors, new-thread, usage-limits}-store.ts`, `stores/prompt-queue.ts`, `lib/chat-*.ts` | Writes prompts, reads the transcript, answers approvals and questions, queues follow-ups, forks and rewinds, starts new threads | session-store 22, daemon-connection 22, workflows 14, settings 13, terminal 9, tab layout 8, projects 7, bots 4, editor 4, right sidebar 4 |
| **Sidebar** | `components/sidebar/` (36), `components/Sidebar.tsx`, `stores/{sidebar, sidebar-width}-store.ts`, `stores/list-selection.ts` | Finds threads and projects, filters, pins, multi-selects, drags workspaces, opens the board | session-store 17, chat 17, projects 16, daemon-connection 13, source control 9, tab layout 9, app shell 6, inbox 6, terminal 5, settings 5 |
| **Tab layout, panes, drawer** | `components/tab-layout/` (34), `components/Workspace{Tabs,Columns,Window}.tsx`, `components/pane-drop.ts`, `components/floating-workspace/`, `stores/{tab-layout, terminal-pane, pane-sidebar, panel-tab, drawer-dock, drawer-request, browser-tab}-store.ts`, `lib/pane-*.ts`, `lib/workspace-window.ts`, `lib/new-tab-*.ts` | Arranges tabs and split groups, the pull-down drawer, pane sidebars, pop-out windows and the floating panel; opens new tabs | terminal 19, session-store 19, app shell 17, sidebar 15, chat 14, projects 11, settings 8, daemon-connection 8, editor 8, right sidebar 6, workflows 5 |
| **Editor and files** | `components/editor/` (47), `components/EditorTabViews.tsx`, `components/QuickOpen.tsx`, `components/problems/`, `components/right-sidebar/{FileExplorer,SearchPanel}.tsx`, `lib/lsp/`, `lib/syntax-highlighting/`, `lib/monaco-setup.ts`, `stores/review-notes-store.ts` | Browses, opens, edits and diffs files; LSP problems; review notes on diffs | daemon-connection 16, session-store 16, right sidebar 13, tab layout 4, app shell 4 |
| **Source control and checks** | `components/right-sidebar/SourceControl.tsx`, `right-sidebar/source-control/`, `right-sidebar/checks/`, `stores/hosting-store.ts`, `lib/hosting-*.ts` | Stages, commits, compares with base, opens pull requests, reads CI checks | session-store 10, daemon-connection 8, shared helpers 5 |
| **Right sidebar shell** | the rest of `components/right-sidebar/` (`RightSidebar.tsx`, `AgentPanel.tsx`, `SideChatPanel.tsx`, `session-panel/`, ports) | The per-pane side panel and the session panel (connectors, environment, usage limits) | chat 17, session-store 8, workflows 6, daemon-connection 5, sidebar 4, app shell 4 |
| **Terminal** | `components/terminal/` (16), `components/TerminalView.tsx`, `lib/terminal-*.ts`, `lib/quick-commands.ts`, `lib/agent-terminal-launch.ts` | Runs shells and agent CLIs, splits terminal panes, quick commands | session-store 10, daemon-connection 9, shared helpers 4, tab layout 4 |
| **Workflows** | `components/workflows/` (33), `stores/{workflows, workflow-runs, workflow-agents, workflow-experiments}-store.ts`, `lib/run-interruptions.ts`, `lib/workflow-*.ts` | Edits workflow graphs, runs and inspects runs, compares experiments | daemon-connection 13, terminal 6, session-store 5 |
| **Automations** | `components/automations/`, `stores/automation-store.ts`, `lib/automation-draft.ts` | Schedules prompts and bot-triggered runs | bots 6, session-store 4, shared helpers 4 |
| **Bots** | `components/bots/`, `stores/bots-store.ts`, `lib/bot-state.ts` | Chat-platform bots and their access requests | session-store 4, chat 4, shared helpers 4 |
| **Inbox and tasks** | `components/inbox/`, `components/tasks/`, `stores/{inbox,tasks}-store.ts` | Todos for the person; issue/task list that starts workspaces | bots 5, daemon-connection 5, session-store 4, app shell 4 |
| **Settings** | `components/settings/` (27, without Devices/Relay), `stores/{settings, host-settings, claude-cli}-store.ts` | App and per-host settings, agents, hosts, appearance | app shell 14, session-store 10, daemon-connection 8, terminal 7, chat 6, bots 5, sidebar 5 |
| **Remote devices** | `components/settings/{DevicesPane,Relay*}.tsx`, `stores/devices-store.ts`, `lib/relay-*.ts` | Pairs phones, relay and connectors | settings 3, shared helpers 3 |
| **Projects and hosts** | `components/{projects,import,ssh,layout-preview}/`, `stores/{project-catalog, import, favicon}-store.ts`, `lib/host-*.ts`, `lib/project-*.ts`, `lib/catalog-*.ts`, `lib/ssh-*.ts`, `lib/window-role.ts` | Adds and groups projects across hosts, imports from Orca or agent CLIs, connects SSH and WSL hosts | sidebar 15, session-store 13, daemon-connection 11, shared helpers 11, chat 7, app shell 4 |
| **App shell** | `App.tsx`, `main.tsx`, `components/{CommandPalette, AgentDashboard, DashboardWindow}.tsx`, `components/{status-bar, tour, onboarding, skills}/`, `keybindings/`, `plugins/`, `stores/app-overlay-store.ts`, `lib/app-pages.ts`, `lib/theme.ts` | Window frame, command palette, dashboard, status bar, shortcuts, onboarding, tour, plugins | settings 17, session-store 16, projects 11, tab layout 10, chat 9, sidebar 7, workflows 7, daemon-connection 7, inbox 6, automations 5 |
| **Manager** | `manager/` (5 files, `manager-tool-runner.ts` 643 lines) | Carries a manager agent's calls to sessions on any host (daemon → window → daemon) | workflows 3, daemon-connection 2, session-store 2 |
| **Dev tools** | `dev/feedback/` (5) | Dev-only feedback overlay | tab layout 4 |
| **Shared modules** | `session-store.ts`, `daemon-connection.ts`, `chat-actions.ts` (chat area), `stores/external-store.ts`, `i18n/`, `components/ui/`, `lib/utils.ts` | — | see [desktop-state.md](desktop-state.md) and [desktop-daemon-connection.md](desktop-daemon-connection.md) |

# How files were grouped

First matching rule wins; paths are relative to `apps/desktop/src`. 41 files (2,948 lines) match no
feature rule and stay in "unassigned shared helpers": for example `lib/link-routing.ts`,
`lib/link-targets.ts`, `lib/legacy-storage.ts`, `components/AgentStateDot.tsx`,
`components/workspace-dialogs.tsx`, `shared/bounded-map.ts`, `hooks/use-git-status.ts`.

| Area | Rule (path prefix or pattern) |
|---|---|
| session-store / daemon-connection | the two files |
| i18n, UI kit | `i18n/`; `components/ui/`, `lib/utils.ts` |
| dev tools, manager | `dev/`; `manager/` |
| chat | `components/native-chat/`, `components/markdown-editor/`, `components/ThreadView*`, `components/QuickStart*`, `components/SendToAgentMenu*`, `chat-*`, `side-chat*`, `stopped-tools*`, `turn-end-meta*`, `agent-notifications*`, the chat stores listed above, `lib/{chat-, mention, sends-in-flight, replay-splice, expired-approval, child-threads, turn-phase, default-chat-agent, run-status, thread-}*` |
| sidebar | `components/sidebar/`, `components/Sidebar*`, `stores/{sidebar-store, sidebar-width-store, list-selection}`, `lib/{workspace-status, workspace-sort}*` |
| tab layout | `components/tab-layout/`, `components/Workspace{Tabs,Columns,Window}*`, `components/pane-drop*`, `components/floating-workspace/`, `components/FloatingWorkspace*`, `components/PointerDragLayer*`, the layout stores listed above, `lib/{pane-, workspace-window, untitled-files, new-tab-, new-window-target, pointer-drag}*` |
| terminal | `components/terminal/`, `components/TerminalView*`, `lib/{terminal-, quick-commands, agent-terminal-launch, same-terminal}*` |
| editor and files | `components/editor/`, `components/EditorTabViews*`, `components/QuickOpen*`, `components/problems/`, `components/FileIcon*`, `components/right-sidebar/{FileExplorer, SearchPanel}*`, `lib/{lsp/, monaco, syntax-highlighting/, file-icons/, open-file, native-file-drop}*`, `stores/review-notes-store` |
| source control | `components/right-sidebar/{SourceControl, source-control/, checks/}*`, `stores/hosting-store`, `lib/hosting-*` |
| right sidebar | the rest of `components/right-sidebar/` |
| workflows | `components/workflows/`, `stores/workflow*`, `lib/{run-interruptions, workflow-}*` |
| automations, bots, inbox and tasks | `components/automations/`, `stores/automation-store`, `lib/automation-draft`; `components/bots/`, `stores/bots-store`, `lib/bot-*`; `components/{inbox,tasks}/`, `stores/{inbox,tasks}-store` |
| remote devices | `components/settings/{Devices,Relay}*`, `stores/devices-store`, `lib/relay-*` |
| settings | `components/settings/`, `stores/{settings, host-settings, claude-cli}-store` |
| projects and hosts | `components/{projects,import,ssh,layout-preview}/`, `stores/{project-catalog, import, favicon}-store`, `lib/{host-, project-, catalog-, ssh-, import-, window-role, detected-agents}*` |
| app shell | `App.tsx`, `main.tsx`, `components/{CommandPalette, AgentDashboard, DashboardWindow}*`, `components/{status-bar,tour,onboarding,skills}/`, `keybindings/`, `plugins/`, `stores/app-overlay-store`, `lib/{dashboard-window, app-, theme, ui-zoom, tray-sync, close-guard, migrate-legacy}*` |
