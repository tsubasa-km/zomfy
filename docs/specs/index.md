# Specs

* [Documentation-driven development](documentation-driven-development.md) - how specs, decisions and research are written and kept true
* [One right sidebar per project pane](pane-sidebars.md) - planned: each project pane of every window has its own right sidebar showing the pane's project at the tools' folder (the folder of the project's thread last in front); its buttons sit at the right end of the pane's header row
* [Copy external files into the Explorer](explorer-file-drop.md) - Drop files from another app into the sidebar or tool drawer Explorer for a local or WSL workspace.
* [UI principles - show, don't tell](ui-principles.md) - state and structure are shown with colour, shape, marks, glow and place, not explanatory words; words stay for content, field labels, errors and destructive warnings
* [Summarize the first message into a thread title](thread-title-summaries.md) - One title rule for every agent (the person's name, then, with the host's switch on, one summary title in the conversation's language from a single summarizer, else the agent's own title, then the first prompt), set per host under Settings › Agents.

* [Docking the tool drawer](drawer-edge-docking.md) - Drag the tool drawer's handle along an edge or dock it to any edge of the pane.
* [The tool drawer's tabs are tabs](drawer-tabs.md) - the drawer's terminals and browsers use the tab strip's tab, drag between the drawer and panes, reorder in the drawer and drop into a composer as mentions.

# Bots

* [Zomfy Bots](bots/overview.md) - named agents in a folder on the person's computer, asked from Zomfy, Discord, Slack, GitHub, Linear, webhooks and schedules, copied from Orca Bots
* [Bots connector (Zomfy Relay Worker)](bots/connector.md) - the Cloudflare Worker and Durable Object each person deploys to receive source events, check Who can ask, queue deliveries and post replies
* [Running Zomfy Relay on your own machine](bots/self-host.md) - the same Relay Worker on local workerd with durable storage, behind a Cloudflare Tunnel or Tailscale Funnel, started with `bun run relay:local`
* [Bots connector contract](bots/contract.md) - the versioned messages between the daemon and Zomfy Relay, in packages/relay-contract
* [Bots in the daemon](bots/daemon.md) - bot records and homes, deliveries to chats and turns, replies, questions and approvals, schedules and triggers
* [Bots in the desktop app](bots/desktop.md) - the Bots settings pane, the sidebar's bots, Needs you, and talking to a bot from Zomfy itself

## Sources

* [Discord source](bots/sources/discord.md) - mention, DM or slash command in Discord, threads, buttons, through one Discord application per deployment
* [Slack source](bots/sources/slack.md) - mention or DM in Slack, thread replies, Block Kit questions, approvals, Stop and status edits, one Slack app per deployment
* [GitHub source](bots/sources/github.md) - mentions on issues and PRs through the person's own GitHub App, replies, review notes, PR events and triggers
* [Linear source](bots/sources/linear.md) - mention or bot label on a Linear issue, replies with an asked-by line, Linear triggers
* [Webhook source](bots/sources/webhooks.md) - a keyed URL per hook that starts a bot run, with signatures, filters, redaction, caps and retention

# Phone

* [Zomfy for Android](mobile/overview.md) - an APK-sideloaded Android app that watches and steers the agents on the person's hosts from anywhere
* [Pairing hosts and phones](mobile/pairing.md) - host-key registration with the relay at first run, QR pairing into revocable, scoped device records
* [Phone relay](mobile/relay.md) - the phone routes on the shared Worker, splicing end-to-end encrypted frames to the host's link
* [The Android app](mobile/app.md) - screens, Expo stack, connection and offline behaviour, APK build
* [Push notifications on the phone](mobile/push.md) - when the daemon notifies a phone, sent through Expo's free push service by the relay
* [Usage limits by the context ring, and connector icons](usage-limits-and-connector-icons.md) - the context card shows the account's usage limits; Connectors show each server's icon
* [Retire the acp-harness home and executable name](retire-legacy-home.md) - rewrites stored paths to ~/.zomfy, removes the old home's link, and installs the app as zomfy.exe
* [Wake a Claude chat when its background work finishes](background-task-wake.md) - a turn that ends with background tasks running keeps its Claude process, and the chat resumes on its own when a task finishes
* [Tool calls a stopped turn leaves open read as stopped](stopped-tool-calls.md) - Stop, a failed turn or a daemon restart closes every pending or running tool call as stopped, live and on replay
* [The Next steps card](next-steps-card.md) - the card a turn ends with, from the `next-steps` block that ends the reply, holds only what comes next: the person's next actions first, the question, the agent's steps quieter below
* [Direct Codex connection](codex-app-server.md) - Choose how a host runs Codex chats, through ACP or directly through Codex App Server.
* [Fork a Codex thread](codex-thread-fork.md) - Branch a Codex conversation at its latest exchange or a selected earlier exchange over ACP or Direct.
* [Zomfy's own skills, and worktrees that do not fill the disk](worktree-skills-and-storage.md) - bundled skills turned on per project and agent, worktree sizes, merged judged against the main checkout's branch, cleanup by dialog or policy, freed build output, long-path deletes
* [Thinking that holds the answer shows open](visible-thinking.md) - a short reply after long thinking shows that thinking expanded and marked; Settings picks collapsed, expand when the reply is short, or always expanded
* [Claude in Chrome from Zomfy](claude-in-chrome.md) - a per-host switch with a per-project override that starts Claude chats with `--chrome`, listed in Connectors with Chrome's icon
* [Skills and connectors in the composer](composer-skills-and-connectors.md) - the `/` menu splits commands from skills, the `+` menu lists skills and connected MCP servers, and an `@mcp:` chip asks the agent to use a server
* [Signing in to Claude from a chat](claude-sign-in.md) - a signed-out or expired Claude sign-in ends the turn with "Sign in to Claude" (a terminal running `claude auth login`) and "Try again"; the usage limits show it too
* [A waiting question card can be resized and folded](question-card-size.md) - the question, plan and split cards take at most half the chat, drag by their top edge and fold to one line that still says the agent waits
* [A project's mark is its own icon](project-icons.md) - the favicon, app icon or logo found in the project's folder, changed in Project Settings, the initials otherwise
* [Splitting panes, in half or equally](splitting-panes.md) - a drop's middle replaces, the ring halves, the outer edge makes the row equal; equal rows stay equal
* [The place the person acts next glows](composer-waiting-glow.md) - a waiting question or approval card, the Next steps question, or the composer on Your turn glows in Rainbow (default), Accent pulse or Static outline, picked in Settings, or Off
* [The thinking effort shows in the composer](composer-effort.md) - the model button reads "Opus · High", the default included, and the picker always selects a level
* [A GitHub or GitLab account per project](project-hosting-accounts.md) - each project picks the account Zomfy, its agents and git use for its remote, through the CLI's env and a repo-local credential helper, never by switching
* [The Add a project dialog](add-project-dialog.md) - one dialog with Open folder, Clone and New repository tabs, an inline host row only when there are several hosts, and the project's account
* [The Import dialog](import-dialog.md) - one Import… with a source picker listing what is found on the host: Orca's projects and each agent CLI's recorded conversations
* [Stop ends a turn at once, and the Send and Stop buttons stay true](reliable-stop.md) - Stop ends a Claude turn when pressed whatever its process does, says "Stopping…" while an agent winds down, and a prompt just sent keeps its chat working until the host reports the turn
* [Save is offered only when something changed](save-buttons.md) - settings with a Save step compare the form with what is saved: Save is disabled or hidden until something differs, reads "Saving…" while it runs, and closes or says "Saved" when done
* [Zomfy Relay settings, its features, and setting it up with an agent](relay-settings.md) - a top-level Settings page for the one relay: pairing, health, the features the person picks and what each needs, and a chat that deploys it with an agent
* [Adding a tab: the "+" quick pick, pins in the header row, new threads and terminals in the pane's project](new-tab-menu-and-pins.md) - planned: any leaf of the "+" quick pick can be pinned as a button in the pane's header row; everything the "+" and the pins open opens as a tab of this pane, for the pane's project, a terminal on the picked host in the project's folder there
* [A repository's .zomfy folder shares its commands](repo-zomfy-folder.md) - done: `.zomfy/quick-commands.yaml` and `.zomfy/scripts.yaml` committed in a repository, read from the pane's tools' folder, shown next to the person's own commands
* [A split pane shows one workspace's tabs at a time, and its "+" is a quick pick](panes-as-workspaces.md) - deprecated, replaced by project panes; its "+" quick pick still holds: each pane of the window worked in the workspace of the tab it had in front and shows only that workspace's tabs, keeping the others to bring back; its "+", pins and sidebar act on it; "+" opens a filterable quick pick with Terminal, Agent and Panel scopes (being replaced by project panes)
* [A split area opens a project: its header row, +, pins, commands and sidebar act on that project](project-panes.md) - planned: every split area of every window opens one project (or No project), stored with the layout; a header row shows the project with a menu to open another, its pins, commands and the right sidebar's buttons; its tools act on the folder of the project's thread last in front; tabs of other projects carry their project's mark; opening a thread finds or makes a pane of its project; each project remembers its tabs; saved layouts are migrated
* [The window opens in one step](calm-startup.md) - the shell starts from a local snapshot of the hosts' projects and threads, Monaco loads with the first editor tab, and `record-startup.ts` records a startup filmstrip
* [Child threads stay quiet and report to the thread that launched them](child-threads-report-home.md) - helpers raise no notification, Inbox entry, unread mark or tray dot of their own, and the daemon tells the launching thread in one batched turn when they stop
* [Threads say whose turn it is](turn-taking-states.md) - Needs your answer, Your turn, Working, Background work running and Quiet replace "Done" and "Settled" in the sidebar, tabs, thread, session panel and phone
* [Scheduled wake-ups fire in a Zomfy chat](scheduled-wake-ups.md) - a chat that ends its turn with ScheduleWakeup, CronCreate or /loop keeps its Claude process until the wake-up fires, and the daemon fires one-shot wake-ups itself if the process goes
* [A workflow does not stay stopped on a failure](workflows-recover.md) - a step cut short for a passing reason or a usage limit runs again by itself, a run that really failed is handed to the chat that started it or the Inbox, and one nobody picked up in a day is closed
* [Finished helper threads are archived](archive-finished-helpers.md) - a thread another thread or a workflow started is archived by the daemon once its work is over, so the sidebar holds the person's own threads and the helpers still at work
* [Secrets agents get as environment variables, redacted everywhere Zomfy shows them](agent-secrets.md) - API keys in the OS credential store reach the chosen agents as environment variables (the agent can read them) and are redacted from transcripts, terminal reads and logs; the page is scoped to one host and agent
* [New terminals and agents get the current user environment](live-environment.md) - the daemon re-reads the Windows registry or a login-shell snapshot for each new terminal and agent process, and Reload environment forces it
* [Codex and ACP agents follow the thread's permission mode, instructions, moves and titles](codex-and-acp-parity.md) - Zomfy's permission modes, its own instructions, chat moves and thread titles reach Codex (ACP and Direct) and other ACP agents as they reach Claude
* [An imported conversation keeps its own folder](import-keeps-its-folder.md) - an import goes to the workspace that owns the recorded folder and runs in that folder, a subfolder included; only "Import into" places it elsewhere
* [The thread list is a stack of project cards](threads-under-projects.md) - the left sidebar is a card per project in its own order (and one for no project), each holding its threads pinned first, then most recent; rows keep their turn-taking marks, and a thread that needs the person (an answer or their turn), or a folded card holding one, glows under the composer's rule
* [Point at the UI instead of describing it - the dev feedback overlay](dev-feedback-overlay.md) - in the Vite dev server only, a floating toggle enters feedback mode to pin elements and draw with a comment each; Send saves screenshot.png, feedback.md and feedback.json to %TEMP%/zomfy-feedback/<timestamp>/ and sends a summary to the chat that started the preview (or copies it)
* [Settings pages scoped to a host and an agent](settings-host-agent-scope.md) - Secrets & environment and Agents › Chat agents pick a host and an agent at the top, remember the pair, and show only that pair's settings
* [A project lives on hosts; each thread picks its host](projects-across-hosts.md) - a project is one thing set up on one or more hosts; the New thread screen picks the host beside the project every time and offers to set the project up on a host that lacks it; the project card's menu keeps only project actions
* [Switching tabs and sets is instant, and a chat always opens at its latest message](fast-switching-and-chat-bottom.md) - a pane keeps its recently shown chats mounted behind the tab in front, skipped by content-visibility; a chat shown in any way starts at its bottom and follows what grows there until the person scrolls up
* [Long threads stay light](light-long-threads.md) - what long threads cost, measured at 1000 turns and at the size of the longest real thread, the waste fixed first, and the options for keeping long threads light, with a recommendation
* [Drag a project onto a split area to open it there](project-drag-to-panes.md) - a project card dragged to a pane's edge splits it and shows the project's latest thread (or New thread with the project picked); dropped on the centre, that pane switches to the project
* [Drag a project or a thread into a chat to mention it](thread-and-project-mentions.md) - a project card or thread row dropped on a composer becomes an `@project:` or `@thread:` chip; the daemon hands the agent the project's folder on the chat's host, or the thread's id, last reply and read_session
* [Every page a sidebar row opens stays beside the sidebar](sidebar-pages.md) - Projects, Skills, Workflows, Automations, Bots, Tasks and the Agent dashboard open in the main area with the sidebar shown and their row highlighted; only Settings takes the whole window
* [Shift turns a send into "send, then a new thread"](send-and-new-thread.md) - holding Shift turns the send button into the New thread mark; a click or Cmd/Ctrl+Shift+Enter sends and opens New thread; the "After sending" setting is gone
* [Projects that hold several repositories](multi-repo-projects.md) - a project lists more repositories or folders at relative paths; a thread's worktree mirrors the layout with worktrees for what it changes and read-only links for the rest
* [Every window has project panes; drag a tab, a thread, a project or a pane out to open it in a new one](open-in-new-window.md) - planned: a pop-out window is the same as the main window (split project panes, header rows, its own saved layout, Zomfy's title bar, tabs that move between windows); a tab, thread row, project card or pane header released outside opens a new window there
* [A chat stopped by a usage limit resumes by itself unless the person says no](auto-resume-by-default.md) - "Resume automatically when the limit resets" is on by default; unticking it in a chat keeps that chat's later limits off
* [Workflows and their runs, handled from the chat](workflows-in-chat.md) - workflows and runs are `@workflow:` and `@run:` chips in the composer and in agent replies; a run chip shows its state live and opens its card (answer, stop, resume); live runs sit above the composer; harness tools list, answer, stop and resume runs
* [Mentions split by sigil, the same whatever agent runs the chat](mention-sigils.md) - `/` commands, `$` skills and connectors, `@` files and folders, `#` threads, projects, workflows, runs, worktrees and branches; picks are `[label](zomfy://kind/ref)` chips the daemon translates per agent
* [A new untitled file from the "+" menu, saved where the person picks](new-untitled-file.md) - "+" › File opens Untitled-N at once; Ctrl+S asks where in the project folder and turns it into the file's tab; closing one with text asks Save / Don't Save / Cancel; its text survives a restart
* [A turn's reply comes after the turn's last update](turn-reply-after-its-updates.md) - the daemon answers session/prompt only once every update the turn emitted has been recorded and sent
* [Project defaults for new threads](project-thread-defaults.md) - Project Settings picks the model and effort for each host's new Claude and Codex threads, starting with the first message.
* [Releasing Zomfy: the app, its daemons, the relay and the phone app together](release.md) - every release is one version of everything that speaks the protocol; after `bun run release`, redeploy the relay and rebuild the phone app; the notes say so
