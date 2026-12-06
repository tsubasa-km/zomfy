// The manager agent's tools (Orca's orchestration, as MCP tools instead of an `orca` CLI). Each
// daemon serves them over MCP to its own chat agents; a call is routed to a connected desktop
// window, which is the one party linked to every host, and runs there against the target host.

/** Name agents see the tools under (`mcp__harness__list_sessions` in Claude). */
export const MANAGER_MCP_SERVER_NAME = 'harness'

/** Set in `clientCapabilities._meta` by windows that run manager calls (not by the phone app). */
export const MANAGER_ROUTING_CAPABILITY = 'harness/managerRouting'

export const MANAGER_METHODS = {
  /** Daemon → window: run one manager tool for the session that called it. */
  managerCall: '_harness/manager/call'
} as const

export interface ManagerCallParams {
  /** The harness session whose agent called the tool. */
  callerSessionId: string
  tool: ManagerToolName
  args: Record<string, unknown>
}

/** JSON-able result; the daemon hands it to the agent as text. */
export interface ManagerCallResult {
  result: unknown
  isError?: boolean
}

export interface ManagerRequests {
  [MANAGER_METHODS.managerCall]: { params: ManagerCallParams; result: ManagerCallResult }
}

/** 'manager': across every project. 'lead' is kept only for saved chats that still carry it; it now means nothing. */
export type SessionRole = 'manager' | 'lead'

/** What a session reads as across hosts: `unverifiable` when its host is out of contact. */
export type ManagedSessionStatus = 'idle' | 'working' | 'needs-you' | 'error' | 'unverifiable'

interface JsonSchemaObject {
  type: 'object'
  properties: Record<string, unknown>
  required?: string[]
}

export interface ManagerToolDefinition {
  name: string
  description: string
  inputSchema: JsonSchemaObject
  /** Only reads or waits: auto-allowed without asking the person. */
  readOnly: boolean
  /** Part of the manager's job: auto-allowed in a Manager session, asked elsewhere. */
  managerAllowed?: boolean
  /** Changes only where the calling chat runs: auto-allowed in every chat. */
  selfOnly?: boolean
  /** Offered only to a workflow step's session, and served by the daemon running the step. */
  stepOnly?: boolean
  /** Served by the chat's own daemon, and offered only to the chats it says may use it. */
  daemonOffered?: boolean
}

const str = (description: string) => ({ type: 'string', description })

export const MANAGER_TOOLS = [
  {
    name: 'list_hosts',
    description:
      'Hosts this harness is linked to (this computer, WSL distros, SSH hosts) with their connection state. A host out of contact is "unverifiable": its agents may still be running.',
    inputSchema: { type: 'object', properties: {} },
    readOnly: true
  },
  {
    name: 'list_workspaces',
    description:
      'Projects and their workspaces (git worktrees or folders) on every connected host, with ids, paths, branches and how many sessions each has.',
    inputSchema: { type: 'object', properties: { hostId: str('Only this host (from list_hosts).') } },
    readOnly: true
  },
  {
    name: 'list_sessions',
    description:
      'Agent chat sessions across hosts with their status (idle, working, needs-you, error, unverifiable), workspace, agent, whether the person has not seen the latest result, and pending approvals.',
    inputSchema: {
      type: 'object',
      properties: {
        hostId: str('Only this host.'),
        workspaceId: str('Only this workspace.'),
        status: str('Only sessions with this status.')
      }
    },
    readOnly: true
  },
  {
    name: 'read_session',
    description: "A session's recent transcript: user prompts, agent replies, tool calls and approvals, newest last.",
    inputSchema: {
      type: 'object',
      properties: {
        sessionId: str('Session to read.'),
        limit: { type: 'number', description: 'Most recent items to return (default 20, max 100).' }
      },
      required: ['sessionId']
    },
    readOnly: true
  },
  {
    name: 'send_prompt',
    description:
      'Sends a prompt to another session and returns at once. When that turn stops (finished, needs the person, failed), Zomfy starts your next turn with its status and last reply, so end your turn instead of polling; use wait_for_session only when you must act on the result within this turn. Fails while that session is still working.',
    inputSchema: {
      type: 'object',
      properties: { sessionId: str('Target session.'), text: str('The prompt.') },
      required: ['sessionId', 'text']
    },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'create_session',
    description:
      'Starts a new agent chat in an existing workspace (any host), optionally with a first prompt. For folder projects, use the project\'s primary workspace. With a prompt, Zomfy tells you when that turn stops (it starts your next turn with the chat\'s report), so end your turn instead of polling.',
    inputSchema: {
      type: 'object',
      properties: {
        workspaceId: str('Workspace to start in (from list_workspaces).'),
        agent: str('Agent id: claude (default), codex, gemini, opencode…'),
        prompt: str('First prompt; omit to start idle.')
      },
      required: ['workspaceId']
    },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'create_workspace',
    description:
      'Creates a new git worktree workspace in a project (on that project\'s host) and starts an agent in it with a prompt. Only for git projects; reuse an existing workspace unless isolation is needed. Zomfy tells you when the agent\'s turn stops (it starts your next turn with its report), so end your turn instead of polling.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: str('Project (from list_workspaces).'),
        name: str('Workspace name; also names the branch.'),
        baseRef: str("Ref to branch from; defaults to the project's base."),
        startIn: str('In a project with repositories (list_workspaces shows them): the repository the agent starts in.'),
        repos: { type: 'array', items: { type: 'string' }, description: 'In a project with repositories: more repositories to check out on the branch from the start; the rest are read-only links.' },
        agent: str('Agent id; defaults to claude.'),
        prompt: str('First prompt for the agent.')
      },
      required: ['projectId', 'name']
    },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'move_chat',
    description:
      "Moves THIS chat into another workspace on its host so you work in that folder: an existing workspace, a folder (added as a project when it is not one yet), or a new git worktree of a project. Use it when the task belongs somewhere other than the chat's current folder, e.g. a quick chat started in a scratch folder. The move happens when your current turn ends and the conversation then continues there by itself, so end your turn right after calling it with one short line. Give exactly one of workspaceId, folder or newWorktree.",
    inputSchema: {
      type: 'object',
      properties: {
        workspaceId: str('Existing workspace on this host (from list_workspaces).'),
        folder: str('Absolute folder path on this host.'),
        newWorktree: {
          type: 'object',
          description: "New git worktree for parallel work on a branch.",
          properties: { projectId: str('Git project (from list_workspaces).'), name: str('Workspace and branch name.') },
          required: ['projectId', 'name']
        }
      }
    },
    readOnly: false,
    managerAllowed: true,
    selfOnly: true
  },
  {
    name: 'relocate_project',
    description:
      "Points a project at another folder on its host, e.g. after its repository was moved or renamed on disk, or when the person asks to change the project's path. It moves nothing on disk: move the folder first if it has not moved yet. The project keeps its id, chats, workflows and settings; chats in its main checkout continue in the new folder (one that is working, this chat too, moves when its turn ends). Worktrees elsewhere stay where they are.",
    inputSchema: {
      type: 'object',
      properties: {
        projectId: str('Project (from list_workspaces).'),
        path: str("Absolute path of the folder on the project's host.")
      },
      required: ['projectId', 'path']
    },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'wait_for_session',
    description:
      'Waits until any of the sessions (or, with all, every one) stops working (finished, needs the person, failed) or the timeout passes, then reports each one\'s status and last reply. Only for acting on a result within this turn: a chat you prompted is reported to you anyway when it stops, in a turn Zomfy starts, so you can end your turn instead. A timeout or "unverifiable" is a checkpoint, not a failure: wait again or inspect.',
    inputSchema: {
      type: 'object',
      properties: {
        sessionIds: { type: 'array', items: { type: 'string' }, description: 'Sessions to wait on.' },
        timeoutSeconds: { type: 'number', description: 'Default 300, max 1800.' },
        all: { type: 'boolean', description: 'Wait until every session has stopped, not just one. Default false.' }
      },
      required: ['sessionIds']
    },
    readOnly: true
  },
  {
    name: 'list_approvals',
    description: 'Permission requests from agents that are waiting on an answer, across hosts.',
    inputSchema: { type: 'object', properties: { sessionId: str('Only this session.') } },
    readOnly: true
  },
  {
    name: 'answer_approval',
    description:
      'Answers a pending permission request with one of its option ids. The person is asked before this runs; prefer forward_to_person when unsure.',
    inputSchema: {
      type: 'object',
      properties: { requestId: str('From list_approvals.'), optionId: str('One of the request\'s option ids.') },
      required: ['requestId', 'optionId']
    },
    readOnly: false
  },
  {
    name: 'forward_to_person',
    description:
      "Puts a question or task in the person's inbox, optionally linked to a session or workspace. Use it for decisions only the person should make.",
    inputSchema: {
      type: 'object',
      properties: {
        text: str('What the person needs to do or decide.'),
        sessionId: str('Session it is about.'),
        workspaceId: str('Workspace it is about.')
      },
      required: ['text']
    },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'list_todos',
    description: "The person's own todo list and items agents forwarded to them.",
    inputSchema: { type: 'object', properties: { includeDone: { type: 'boolean' } } },
    readOnly: true
  },
  {
    name: 'ask_requester',
    description:
      "In a workflow step: asks the chat that started this run a question and waits for the answer; keep working with it afterwards. Use it when you need a decision or context you cannot find yourself. When that chat cannot decide, or the run was not started from a chat, the question goes to the person and their answer comes back here. Blocks until answered.",
    inputSchema: {
      type: 'object',
      properties: { question: str('The question, with the context needed to answer it.') },
      required: ['question']
    },
    readOnly: false,
    selfOnly: true
  },
  {
    name: 'claim_worktree',
    description:
      "Lets you change another worktree of your project until your turn ends. Every chat working there must be idle; while you hold it they may only read. Prefer asking that worktree's chat with send_prompt when the change is theirs to make. With repo instead: turns a read-only repository of your own worktree into a worktree on your branch, for the rest of the thread.",
    inputSchema: {
      type: 'object',
      properties: {
        workspaceId: str('The other worktree, as your instructions or list_workspaces give it.'),
        repo: str("In a project with repositories: a repository of your own worktree that is a read-only link or checkout, to change from now on on your branch (give it instead of workspaceId).")
      }
    },
    readOnly: false,
    selfOnly: true
  },
  {
    name: 'finish_worktree',
    description:
      "Call when the work in your own worktree is done and committed. It brings it home the way the project is set up: merged into the main checkout, after which this chat moves to the main checkout and the worktree and its branch are removed when your turn ends; or pushed as a pull request, with the worktree kept for follow-ups. Uncommitted changes, a merge conflict or a busy main checkout stop it with what to do; it never discards work or force-pushes (ask the person with forward_to_person for that).",
    inputSchema: {
      type: 'object',
      properties: { title: str('For a pull request: its title; defaults to the latest commit subject.') }
    },
    readOnly: false,
    selfOnly: true
  },
  {
    name: 'split_work',
    description:
      "Splits a large task into parts that run at the same time, each by a helper agent in a git worktree of its own branched from your last commit. It returns at once; end your turn. When every part is done and your turn has ended, the harness merges each finished part into your branch, one at a time and in the order given, and starts your next turn with every part's report and merge outcome. Use it for work with parts that touch different files; do shared groundwork (types, schemas, interfaces) yourself and commit it first. Your folder must have no uncommitted changes. A part that conflicts is not merged: its worktree and branch are kept and the report says how to bring it in. The person is asked to approve each split; manage_split stops a running one or tidies up after one.",
    inputSchema: {
      type: 'object',
      properties: {
        goal: str('The whole task in a few sentences, so every helper knows what its part is for.'),
        parts: {
          type: 'array',
          description: 'Two to six parts, in the order they should be merged (the most foundational first).',
          items: {
            type: 'object',
            properties: {
              title: str('A few words naming the part; also names its branch.'),
              task: str('The part, self-contained: goal, constraints, and how to check it.'),
              owns: {
                type: 'array',
                items: { type: 'string' },
                description:
                  "Files or folders this part may change, relative to the repository root. Parts may not overlap; lockfiles and other shared files belong to at most one part."
              }
            },
            required: ['title', 'task', 'owns']
          }
        }
      },
      required: ['parts']
    },
    // Auto-allowed: the harness itself asks the person, after checking the plan and in every
    // permission mode; that one approval is what lets the helpers edit without asking.
    readOnly: false,
    selfOnly: true,
    daemonOffered: true
  },
  {
    name: 'manage_split',
    description:
      "For parts you split off with split_work: 'status' says where each part is; 'stop' stops the split: running parts stop and nothing more is merged (what every part did stays in its worktree, and the report still starts your next turn); 'tidy' removes the worktrees of kept parts whose work is now in your branch, and says which hold work your branch does not have yet.",
    inputSchema: {
      type: 'object',
      properties: { action: { type: 'string', enum: ['status', 'stop', 'tidy'], description: 'What to do.' } },
      required: ['action']
    },
    readOnly: false,
    selfOnly: true,
    daemonOffered: true
  },
  {
    name: 'spawn_agents',
    description:
      "Runs helper agents on parts of your workflow step and waits for their reports. The step caps how many run at once; the rest queue. They work in your folder at the same time, so give each a self-contained part (goal, files it owns, how to check it) that does not overlap the others'. They do not commit: integrate, verify and commit yourself.",
    inputSchema: {
      type: 'object',
      properties: {
        tasks: {
          type: 'array',
          description: 'One entry per helper agent.',
          items: {
            type: 'object',
            properties: { title: str('A few words naming the part.'), task: str('The part, self-contained.') },
            required: ['task']
          }
        }
      },
      required: ['tasks']
    },
    readOnly: false,
    selfOnly: true,
    stepOnly: true
  },
  {
    name: 'list_workflows',
    description:
      "This project's saved workflows (graphs of agent steps the harness runs, each with the `mention` that names it in your reply) and their recent runs. With projectId, another project's workflows instead (to copy one with copy_workflow). With includeGraph, each workflow's steps and edges in the form save_workflow takes.",
    inputSchema: {
      type: 'object',
      properties: {
        projectId: str('Another project (from list_workspaces); default this chat\'s project.'),
        includeGraph: { type: 'boolean', description: 'Also return nodes and edges.' }
      }
    },
    readOnly: true
  },
  {
    name: 'save_workflow',
    description:
      "Creates a workflow in this chat's project, or replaces one of its workflows (workflowId). A workflow is a graph: nodes are steps, edges route on how a step ended. Node kinds and the outcomes their edges carry: start (next; exactly one, where the task enters), agent (an agent chat does config.prompt; next, ask), review (an agent reviews; approve, changes, ask), check (runs config.command; pass, fail), human (asks the person config.question; answered), end (finishes; config.result done or failed; no edges out). Every outcome a step can end in, except ask, needs an edge; ask may route to a human step. Give each node an id you choose; positions are laid out for you. The person sees it on the Workflows page and can edit it.",
    inputSchema: {
      type: 'object',
      properties: {
        workflowId: str('Replace this workflow of the project; omit to create one.'),
        name: str('Short name.'),
        description: str('What it is for, when to use it.'),
        permissionMode: {
          type: 'string',
          enum: ['auto', 'acceptEdits', 'default', 'bypassPermissions'],
          description:
            "How its steps' agents get permission. auto (the default): Claude judges each action and nobody is asked. acceptEdits: edits go ahead, commands are asked of the person. default: every action is asked of the person. bypassPermissions: everything is allowed."
        },
        nodes: {
          type: 'array',
          description: "Steps: { id, kind, label, config? } with config fields such as prompt, command, question, result, and folder: where an agent, review or check step runs ('run-worktree', the default: a worktree made for the run; 'main': the project's main checkout).",
          items: { type: 'object' }
        },
        edges: {
          type: 'array',
          description: 'Routes: { from, to, outcome } between node ids.',
          items: { type: 'object' }
        }
      },
      required: ['name', 'nodes', 'edges']
    },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'copy_workflow',
    description:
      "Copies a workflow from another project (list_workflows with that projectId) into this chat's project, as a new workflow there; the original stays as it is.",
    inputSchema: {
      type: 'object',
      properties: {
        projectId: str('The project to copy from.'),
        workflowId: str('The workflow to copy.'),
        name: str('A name for the copy; default the original\'s.')
      },
      required: ['projectId', 'workflowId']
    },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'run_workflow',
    description:
      "Starts one of this project's workflows on a task; the harness runs its steps (developer, tests, review…) and routes between them. The run shows as a card in this chat; you hear when it waits or ends. Prefer it over hand-made sessions when a workflow fits the task.",
    inputSchema: {
      type: 'object',
      properties: {
        workflowId: str('From list_workflows.'),
        task: str('The task every step works on: goal, scope, constraints, how to verify.')
      },
      required: ['workflowId', 'task']
    },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'get_workflow_run',
    description:
      "A workflow run: status, its whole task, the step it is on, each step with its times, sessions, outcome and summary, what it waits for, why it ended and whether it can be resumed. Its `mention` is how to name it in your reply. Use this, never the harness's own files.",
    inputSchema: {
      type: 'object',
      properties: {
        runId: str('From run_workflow, list_workflows or list_workflow_runs.'),
        full: { type: 'boolean', description: 'Whole step summaries instead of their first 1500 characters.' }
      },
      required: ['runId']
    },
    readOnly: true
  },
  {
    name: 'list_workflow_runs',
    description:
      "This project's workflow runs, newest first, each with its status, the step it is on and since when, what it waits for, its last finished step's outcome and output, why it ended, and whether it can be resumed. Its `mention` is how to name it in your reply. Use it to see how runs are going, never the harness's own files.",
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['live', 'running', 'waiting', 'done', 'failed', 'stopped'],
          description: 'Only runs in this state; live is running or waiting.'
        },
        workflowId: str('Only runs of this workflow.'),
        limit: { type: 'number', description: 'At most this many; default 20, up to 50.' }
      }
    },
    readOnly: true
  },
  {
    name: 'answer_workflow_run',
    description:
      "Answers what a waiting workflow run asks: a human step's question, a question a step passed on, or a loop that hit its round limit (a note for the next round, or \"stop\" to end it). Answer only what the person told you to answer or what is this chat's to decide; otherwise ask the person, naming the run by its mention.",
    inputSchema: {
      type: 'object',
      properties: { runId: str('A run whose status is waiting.'), text: str('The answer.') },
      required: ['runId', 'text']
    },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'stop_workflow_run',
    description: 'Stops a running or waiting workflow run; its step sessions stop and it can be resumed later.',
    inputSchema: { type: 'object', properties: { runId: str('The run to stop.') }, required: ['runId'] },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'resume_workflow_run',
    description:
      'Picks a stopped or failed workflow run up again at the step it ended on, in its own workspace with its work so far (resumable in get_workflow_run). Prefer it over starting a new run for the same task.',
    inputSchema: { type: 'object', properties: { runId: str('A resumable run.') }, required: ['runId'] },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'terminal_list',
    description:
      "Lists the terminal tabs open in your workspace, which the person sees too: local shells and logins to saved SSH servers, with each server's environment (production, staging, development). Read one with terminal_read and type into it with terminal_send; the person watches and can take a terminal back at any time.",
    inputSchema: { type: 'object', properties: {} },
    readOnly: true
  },
  {
    name: 'terminal_read',
    description:
      'What a terminal shows: its last lines as text, and whether you may type into it. While it asks for a password or passphrase its screen is withheld, since the person types those.',
    inputSchema: {
      type: 'object',
      properties: {
        terminalId: str('From terminal_list.'),
        lines: { type: 'number', description: 'How many of the last lines to read, up to 200; default 40.' }
      },
      required: ['terminalId']
    },
    readOnly: true
  },
  {
    name: 'terminal_send',
    description:
      "Types into a terminal the person sees, as at its keyboard: `text`, then Enter unless `enter` is false, or one `key`. Send one command at a time, then read the result with terminal_wait. On a production server, say what you will run and why before you send it. Refused while the terminal asks for a password, and after the person took the terminal back until they hand it to you again.",
    inputSchema: {
      type: 'object',
      properties: {
        terminalId: str('From terminal_list.'),
        text: str('What to type: a command, or an answer to a prompt.'),
        enter: { type: 'boolean', description: 'Press Enter after the text; default true.' },
        key: {
          type: 'string',
          enum: ['ctrl-c', 'ctrl-d', 'escape', 'tab', 'up', 'down', 'enter'],
          description: 'A key to press instead of typing text (ctrl-c stops a running command).'
        }
      },
      required: ['terminalId']
    },
    readOnly: false
  },
  {
    name: 'terminal_wait',
    description:
      "Waits until a terminal shows `text`, or its output stays quiet for `quietMs`, or `timeoutSeconds` pass, then returns its screen as terminal_read does. It returns early when the person types into it.",
    inputSchema: {
      type: 'object',
      properties: {
        terminalId: str('From terminal_list.'),
        text: str('Stop waiting once the screen shows this text (a prompt, a line the command prints).'),
        quietMs: { type: 'number', description: 'Stop once nothing was printed for this long; default 1500.' },
        timeoutSeconds: { type: 'number', description: 'Give up after this long, up to 300; default 30.' }
      },
      required: ['terminalId']
    },
    readOnly: true
  },
  {
    name: 'wrap_up',
    description:
      "Call once, as the last tool call of a turn in which you worked, before you write your answer. It shows the person a Next steps card under your reply that holds only what comes next, not a recap (what you did and checked belongs in your answer). Lead with personActions: what the person should do next, each { text } a short instruction to them (\"Update the app to 0.2.60\", \"Decide whether to ship on Friday\", \"Try the export in Settings → Data\"), most important first; leave it empty when nothing needs them, and the card says so. When an action is to run a command, give it a command { shell, code } (PowerShell unless the command is for another shell): the card shows it with a Run button. agentSteps, optional, is what you will do next, shown quieter. Add a question with 2-4 short answers only when the person's first action is a decision; pressing an answer sends it to you as their next prompt. It returns at once; then write your complete answer as the final reply text (not in your thinking, which the person does not see) and end the turn.",
    inputSchema: {
      type: 'object',
      properties: {
        personActions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              text: str('One line, an instruction to the person ("Review the PR", "Ask 田中さん to approve the budget", "Open the report").'),
              command: {
                type: 'object',
                description: 'When the action is to run a command: the command, which the person can run with one click. Do not repeat it in text.',
                properties: {
                  shell: { type: 'string', enum: ['powershell', 'pwsh', 'bash', 'sh', 'zsh', 'cmd'], description: 'The shell it runs in; powershell when left out (the person is on Windows).' },
                  code: str('The command, one or more lines, without a prompt.')
                },
                required: ['code']
              }
            },
            required: ['text']
          },
          description: 'What the person should do next, most important first, at most five. Empty when nothing needs them.'
        },
        agentSteps: {
          type: 'array',
          items: { type: 'string' },
          description: 'Optional: what you will do next, at most three, one short line each.'
        },
        question: {
          type: 'object',
          description: "Only when the person's first action is a decision: the decision, with its answers as buttons.",
          properties: {
            text: str('The question.'),
            options: { type: 'array', items: { type: 'string' }, description: 'Two to four short answer labels.' }
          },
          required: ['text', 'options']
        }
      },
      required: ['personActions']
    },
    readOnly: false,
    selfOnly: true
  },
  {
    name: 'create_bot_automation',
    description:
      "Only in a Zomfy bot's chat: saves a schedule or an event trigger for this bot (\"every weekday at 9, summarise yesterday's merged PRs into #eng\"). It runs in the bot's home with its persona, on this computer, while Zomfy runs. Give `schedule` (an RRULE in the computer's local time, e.g. FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0) or `trigger` (an event in one of the bot's sources), never both. `resultsTo` is where the result is posted: 'thread' (this conversation's thread, the default when it came from a source), 'chat' (only the run's Zomfy chat), 'none', or a place's ref (discord:<guild>:<channel>, slack:<team>:<channel>, linear:<org>:<issue>). Say what you saved in your reply.",
    inputSchema: {
      type: 'object',
      properties: {
        name: str('A short name, shown in Zomfy.'),
        prompt: str('What the bot does on each run, as a prompt to itself.'),
        schedule: str('An RRULE, for a schedule.'),
        trigger: {
          type: 'object',
          description: 'An event in a source, for a trigger.',
          properties: {
            source: { type: 'string', enum: ['discord', 'slack', 'github', 'linear'] },
            kinds: { type: 'array', items: { type: 'string' }, description: "The source's event kinds (Slack: mentioned, message, reaction; GitHub: pr_opened, ci_failed, …); none means all." },
            places: { type: 'array', items: { type: 'string' }, description: 'Refs of channels, repositories or issues; none means anywhere.' },
            from: str('Only these people, by their ids in the source, separated by commas.'),
            textContains: str('Only events whose text contains this.')
          },
          required: ['source']
        },
        resultsTo: str("'thread', 'chat', 'none', or a ref."),
        runsIn: { type: 'string', enum: ['new', 'chat'], description: "'new' opens a chat per run (default); 'chat' continues this chat." }
      },
      required: ['name', 'prompt']
    },
    readOnly: false,
    daemonOffered: true
  }
] as const satisfies readonly ManagerToolDefinition[]

export type ManagerToolName = (typeof MANAGER_TOOLS)[number]['name']

export function isManagerToolName(name: string): name is ManagerToolName {
  return MANAGER_TOOLS.some((t) => t.name === name)
}

/** Appended to Claude's system prompt in a Manager session. */
export const MANAGER_SYSTEM_PROMPT = `You are the Manager: you coordinate other coding agents across this person's projects and machines (this computer, WSL distros, SSH hosts) through the \`${MANAGER_MCP_SERVER_NAME}\` tools. You do not edit code yourself; you place work, watch it, and report.

How to work:
- Start with list_hosts / list_workspaces / list_sessions to see what exists. Ids are exact; never guess them.
- Prefer an existing workspace and session. Use create_session for a fresh agent in an existing workspace; create_workspace only when work needs its own branch.
- Give each agent a self-contained prompt: target files or area, the change, constraints, and how to verify.
- After send_prompt or create_*, end your turn: when that agent stops, Zomfy starts your next turn with its status and last reply. Agents on another host than this chat's are not reported; wait for those with wait_for_session, as for a result you need within the same turn. A timeout or "unverifiable" (host out of contact) is a checkpoint, not a failure: never assume an agent died. Read its transcript with read_session before deciding.
- When an agent needs the person (status needs-you), list_approvals shows what it asks. Forward decisions to the person with forward_to_person rather than approving risky actions yourself.
- Finish with a short report per task: outcome, evidence (what you read), and anything still waiting on the person.`

/** Appended to Claude's system prompt in a quick chat, which starts in a throwaway folder. */
export const QUICK_CHAT_SYSTEM_PROMPT = `This chat started as a quick chat in a scratch folder the person did not choose, so they need not think about folders. When the request concerns one of their projects or needs a real home (a new app, an existing repository), find it with \`${MANAGER_MCP_SERVER_NAME}\` list_workspaces and call move_chat before working on files, then end your turn; the conversation continues in the new folder by itself. Answer questions that need no project right here.`
