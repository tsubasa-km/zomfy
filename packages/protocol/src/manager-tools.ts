// The manager agent's tools as agents see them: each one's name, description, input schema and who
// may call it without asking. The wire methods that route a call and the prompts are in manager.ts.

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
    name: 'list_projects',
    description:
      'Projects and their folders (git worktrees or plain folders) on every connected host, with ids, paths, branches and how many sessions each has.',
    inputSchema: { type: 'object', properties: { hostId: str('Only this host (from list_hosts).') } },
    readOnly: true
  },
  {
    name: 'list_sessions',
    description:
      'Agent chat sessions across hosts with their status (idle, working, needs-you, error, unverifiable), folder, agent, whether the person has not seen the latest result, and pending approvals.',
    inputSchema: {
      type: 'object',
      properties: {
        hostId: str('Only this host.'),
        folderId: str('Only this folder.'),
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
      'Starts a new agent chat in an existing folder (any host), optionally with a first prompt. For folder projects, use the project\'s primary folder. With a prompt, Zomfy tells you when that turn stops (it starts your next turn with the chat\'s report), so end your turn instead of polling.',
    inputSchema: {
      type: 'object',
      properties: {
        folderId: str('Folder to start in (from list_projects).'),
        agent: str('Agent id: claude (default), codex, gemini, opencode…'),
        prompt: str('First prompt; omit to start idle.')
      },
      required: ['folderId']
    },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'create_worktree',
    description:
      'Creates a new git worktree in a project (on that project\'s host) and starts an agent in it with a prompt. Only for git projects; reuse an existing folder unless isolation is needed. Zomfy tells you when the agent\'s turn stops (it starts your next turn with its report), so end your turn instead of polling.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: str('Project (from list_projects).'),
        name: str('Worktree name; also names the branch.'),
        baseRef: str("Ref to branch from; defaults to the project's base."),
        startIn: str('In a project with repositories (list_projects shows them): the repository the agent starts in.'),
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
      "Moves THIS chat into another folder on its host: an existing one, a folder (added as a project when it is not one yet), or a new git worktree of a project. Use it when the task belongs somewhere other than the chat's current folder, e.g. a quick chat started in a scratch folder. The move happens when your current turn ends and the conversation then continues there by itself, so end your turn right after calling it with one short line. Give exactly one of folderId, folder or newWorktree.",
    inputSchema: {
      type: 'object',
      properties: {
        folderId: str('Existing folder on this host (from list_projects).'),
        folder: str('Absolute folder path on this host.'),
        newWorktree: {
          type: 'object',
          description: "New git worktree for parallel work on a branch.",
          properties: { projectId: str('Git project (from list_projects).'), name: str('Worktree and branch name.') },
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
        projectId: str('Project (from list_projects).'),
        path: str("Absolute path of the folder on the project's host.")
      },
      required: ['projectId', 'path']
    },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'add_project',
    description:
      "Adds a folder that already exists on a host as a Zomfy project, as the person's Add project dialog does: a git repository is added from its top folder with its worktrees; it creates nothing on disk. A folder already added (or inside one) returns that project with alreadyAdded: true and is left as it is. A folder outside git is refused unless allowNonGit is true, since it gets no worktrees or branches: pass it only when the person wants a plain folder.",
    inputSchema: {
      type: 'object',
      properties: {
        path: str('Absolute path of the folder on the host.'),
        hostId: str('Host the folder is on (from list_hosts); this computer when left out.'),
        displayName: str("Name shown for the project, when it should differ from the folder's name."),
        repos: { type: 'array', items: { type: 'string' }, description: 'For a folder that holds several git repositories: their paths, relative to the folder.' },
        allowNonGit: { type: 'boolean', description: 'Add a folder outside git as a plain folder project. Default false.' }
      },
      required: ['path']
    },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'create_project',
    description:
      "Makes a new project on a host, as the person's New project dialog does: a folder in that host's Projects folder, as a git repository with a first commit (no remote, nothing published), whose new threads work in the folder itself. For something new that has no folder yet; a folder that already holds files is refused, use add_project for it. Returns the projectId, folderId and path: work there with create_session, or take this chat there with move_chat.",
    inputSchema: {
      type: 'object',
      properties: {
        folder: str("Name of the folder to make, not a path: short, in lower-case English letters, digits and hyphens, such as estimate-tool, whatever language the project's name is in."),
        name: str("Name shown for the project, in the person's language; the folder's name when left out."),
        hostId: str('Host to make it on (from list_hosts); this computer when left out.')
      },
      required: ['folder']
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
      "Puts a question or task in the person's inbox, optionally linked to a session or folder. Use it for decisions only the person should make.",
    inputSchema: {
      type: 'object',
      properties: {
        text: str('What the person needs to do or decide.'),
        sessionId: str('Session it is about.'),
        folderId: str('Folder it is about.')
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
        folderId: str('The other worktree, as your instructions or list_projects give it.'),
        repo: str("In a project with repositories: a repository of your own worktree that is a read-only link or checkout, to change from now on on your branch (give it instead of folderId).")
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
      "Splits a large task into parts that run at the same time, each by a helper agent in a git worktree of its own branched from your last commit. It returns at once; end your turn. When every part is done and your turn has ended, the harness merges each finished part into your branch, one at a time and in the order given, and starts your next turn with every part's report and merge outcome. Use it for work with parts that touch different files; do shared groundwork (types, schemas, interfaces) yourself and commit it first. Your folder must have no uncommitted changes. It works in any folder of a project, its main checkout included; a folder that is not a git repository yet becomes one first (the person's approval of the split covers it). A part that conflicts is not merged: its worktree and branch are kept and the report says how to bring it in. The person is asked to approve each split; manage_split stops a running one or tidies up after one.",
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
        projectId: str('Another project (from list_projects); default this chat\'s project.'),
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
      'Picks a stopped or failed workflow run up again at the step it ended on, in its own folder with its work so far (resumable in get_workflow_run). Prefer it over starting a new run for the same task.',
    inputSchema: { type: 'object', properties: { runId: str('A resumable run.') }, required: ['runId'] },
    readOnly: false,
    managerAllowed: true
  },
  {
    name: 'terminal_list',
    description:
      "Lists the terminal tabs open in your folder, which the person sees too: local shells and logins to saved SSH servers, with each server's environment (production, staging, development). Read one with terminal_read and type into it with terminal_send; the person watches and can take a terminal back at any time.",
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
    name: 'create_master_automation',
    description:
      "Only in a chat with the Master: saves a schedule or an event trigger for the Master (\"every weekday at 9, summarise yesterday's merged PRs into #eng\"). It runs in the Master's home with its instructions, on this computer, while Zomfy runs. Give `schedule` (an RRULE in the computer's local time, e.g. FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0) or `trigger` (an event in one of the Master's sources), never both. `resultsTo` is where the result is posted: 'thread' (this conversation's thread, the default when it came from a source), 'chat' (only the run's Zomfy chat), 'none', or a place's ref (discord:<guild>:<channel>, slack:<team>:<channel>, linear:<org>:<issue>). Say what you saved in your reply.",
    inputSchema: {
      type: 'object',
      properties: {
        name: str('A short name, shown in Zomfy.'),
        prompt: str('What the Master does on each run, as a prompt to itself.'),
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

/**
 * What the daemon adds to a split_work request's input, under SPLIT_FACTS_KEY, for the person's
 * approval card (docs/specs/split-work.md).
 */
export interface SplitApprovalFacts {
  /** The branch the finished parts are merged into: the one checked out in the chat's folder, or the new repository's. */
  mergeInto: string
  /** Set when approving first makes the chat's folder a git repository. */
  newRepository?: {
    /** Files over the size limit, left out of the repository (paths relative to the folder). */
    leftOut: string[]
  }
}

export const SPLIT_FACTS_KEY = 'zomfySplitFacts'
