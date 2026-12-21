---
type: Research
title: "Claude's Projects as of December 2026"
description: "What Anthropic's own pages say Claude's Projects are on 2026-12-21 (knowledge, instructions, per-project memory, and the coordinator that starts threads and reports back), as the model for Zomfy's Master."
status: draft
tags: [master, research]
sources:
  - id: what-are-projects
    resource: https://support.claude.com/en/articles/9517075-what-are-projects
    title: What are projects? (Claude Help Center)
  - id: rag
    resource: https://support.claude.com/en/articles/11473015-retrieval-augmented-generation-rag-for-projects
    title: Retrieval augmented generation (RAG) for projects
  - id: memory-blog
    resource: https://claude.com/blog/memory
    title: Memory (Claude blog)
  - id: chat-search
    resource: https://support.claude.com/en/articles/11817273-use-claude-s-chat-search-and-memory-to-build-on-previous-context
    title: Use Claude's chat search and memory to build on previous context
  - id: cowork-projects
    resource: https://support.claude.com/en/articles/14116274-organize-your-tasks-with-projects-in-claude-cowork
    title: Organize your tasks with projects in Claude Cowork
  - id: claude-projects-docs
    resource: https://code.claude.com/docs/en/claude-projects
    title: Claude Projects (Claude Code docs)
  - id: projects-redesigned
    resource: https://claude.com/resources/articles/projects-redesigned
    title: "Projects redesigned: from folder to conversation"
  - id: projects-beta-team
    resource: https://claude.com/resources/articles/claude-projects-beta-on-team-and-enterprise
    title: Claude Projects beta on Team and Enterprise
  - id: cowork-changelog
    resource: https://claude.com/docs/cowork/changelog
    title: Cowork changelog
  - id: changelog
    resource: https://claude.com/changelog
    title: Claude changelog
  - id: one-claude
    resource: https://support.claude.com/en/articles/16761823-claude-cowork-and-chat-are-one-claude
    title: Claude Cowork and chat are one Claude
generated: { by: "claude-code/opus-5.5", at: "2026-12-21T00:00:00Z" }
---

# Claude's Projects as of December 2026

On 2026-12-21 the person asked for Zomfy's bots to become one **Master**, a secretary that "works
the way Claude's latest Projects feature does". This note records what Anthropic's own pages say
that feature is. It uses only Anthropic pages, read on 2026-12-21, with generic searches. Nothing
about the person or Zomfy was sent anywhere. Where a page gave no date, or a fact was seen only in
a search snippet, the note says so.

Two generations of Projects exist side by side. The **classic** project groups chats around shared
knowledge and instructions. The **redesigned** project (2026-09) is one conversation with a
**coordinator** that starts threads, follows them and reports back. The redesigned project is
the closer model for the Master.

# Classic projects: knowledge, instructions, sharing

- A project is a "self-contained workspace" with its own chat histories and knowledge base. Files
  uploaded as project knowledge are used in every chat of the project, and project instructions
  shape the replies (a tone, a role).[^what-are-projects]
- On paid plans, a project whose knowledge approaches the context limit switches to retrieval
  (RAG) by itself, which expands what it can hold "by up to 10x". It switches back when the
  knowledge shrinks.[^rag]
- Classic projects on Team and Enterprise can be shared as "Can view" or "Can
  edit".[^what-are-projects]

# Memory

- Memory was announced for Team and Enterprise on 2025-09-11 and extended to Pro and Max on
  2025-10-23. Claude keeps **a separate memory for each project**. A memory summary shows the
  memories in one place, where the person can view and edit them, and the person can also change
  them by asking in a chat. Incognito chats stay out of memory and history.[^memory-blog]
- Inside a project, chat search covers only that project's chats. The project's memory is used
  together with the account's memory, but never with another project's.[^chat-search]
- A Cowork project has its own instructions, files, memory and scheduled tasks. Its memory is not
  shared with other projects.[^cowork-projects]
- In the redesigned project, Claude keeps notes (requirements, decisions, pitfalls) as files. Each
  thread reads the index `MEMORY.md` when it starts and opens the other files only when it needs
  them. The person can ask Claude to remember or forget something, and can read and delete the
  files under Project settings › Memory. Claude saves the person's coordination preferences there
  as well, and the page warns: "They're instructions Claude keeps to, not enforced
  settings."[^claude-projects-docs]

# The redesigned project: a coordinator with threads

- 2026-09-17, "Projects redesigned: from folder to conversation": "Projects have threads that do
  the work and a coordinator that directs them." Each thread is a cloud session on its own branch
  with its own copy of the repository, and a thread can split its work further into subagents.
  Claude reviews what the threads produce and puts the result together. "Every thread now adds to
  and draws from a shared memory." The person sets how often Claude checks in and how detailed its
  updates are. A library holds the files the person adds and the artifacts Claude makes. Work can
  be steered from a phone.[^projects-redesigned]
- 2026-11-30: the redesigned projects reached Team and Enterprise in beta. The main chat, called
  the coordinator, starts the threads. These projects are private and cannot be shared with other
  members. They open from the Chat and Code tabs, on web, desktop and mobile.[^projects-beta-team]
- A project is "one ongoing conversation where Claude coordinates a stream of related work for
  you"; Claude "starts a thread for each piece of work or passes it to the thread already working
  in that area, and answers quick questions in place."[^claude-projects-docs]
- The coordinator "takes what you send, decides what becomes a thread, and keeps track of every
  thread it started. It sees what threads report back, not every step they take." Each thread has
  its own context window and reports back when it finishes.[^claude-projects-docs]
- An overview shows each thread's state: Ready for review, Waiting on you, Working, Landing, Idle,
  Resolved. A thread with no activity for a week is resolved by itself.[^claude-projects-docs]
- **Approvals stay in the thread.** Telling the coordinator "proceed" does not unblock a thread. A
  message written in a thread goes straight to that thread. A follow-up in the conversation
  reaches a thread only when Claude matches it to that thread.[^claude-projects-docs]
- The person steers the coordinator in plain words, for example "Propose threads and wait for my
  go-ahead", "Run at most two threads at a time" or "Give me a status update on every
  thread".[^claude-projects-docs]
- Project instructions, up to 16,000 characters, go to the coordinator and to every new thread.
  An edit reaches new threads only.[^claude-projects-docs]
- The coordinator works from "recent messages, recent threads, and project memory rather than its
  full history".[^claude-projects-docs]
- The coordinator's model can be chosen on its own. A whole project can be paused or archived, a
  chat can be moved into a project, Claude can set up cloud scheduled tasks from a project, and a
  thread can run on the person's own computer through Remote Control.[^claude-projects-docs]
- Classic projects "group conversations and reference files but have no
  threads".[^claude-projects-docs]

# Other recent additions

- 2026-12-08, Cowork: `projectCoordinatorEnabled` gives a Cowork project "a main chat: people ask
  for what they need, and Claude starts threads that work at the same time and reports back."
  From 2026-12-17 a session can run up to 64 subagents at once (20 before).[^cowork-changelog]
- 2026-12-18: project tags and skills from MCP servers are generally available, and Claude can
  send files to connected apps.[^changelog]
- Chat and Cowork are now one Claude, which decides for itself whether a request needs agentic
  work. Projects "work in every conversation", and memory from chats is used in tasks. The page
  gives no date.[^one-claude]

# Not confirmed

- The 2026 Cowork milestones (scheduled tasks in February, a persistent agent thread on desktop
  and mobile in March, web and mobile with cloud scheduled tasks in July) were seen only in search
  snippets, so their pages and dates are not confirmed here.
- No Anthropic page found describes skills scoped to a project, limits on project knowledge files,
  or the coordinator's default check-in frequency.

# What it means for Zomfy

The Master should be what the redesigned project's coordinator is: one conversation that takes
the person's requests, starts a thread for each piece of work (or passes it to the thread already
on it), sees what threads report rather than every step, and answers quick questions itself. It
should keep person-written instructions, person-added knowledge and its own memory, and let the
person read and edit the memory. Approvals stay in the thread that asked. The design is in
[the Master spec](../specs/master/overview.md).

[^what-are-projects]: What are projects?
[^rag]: RAG for projects
[^memory-blog]: Memory, Claude blog
[^chat-search]: Chat search and memory
[^cowork-projects]: Projects in Claude Cowork
[^claude-projects-docs]: Claude Projects, Claude Code docs
[^projects-redesigned]: Projects redesigned
[^projects-beta-team]: Claude Projects beta on Team and Enterprise
[^cowork-changelog]: Cowork changelog
[^changelog]: Claude changelog
[^one-claude]: Claude Cowork and chat are one Claude
