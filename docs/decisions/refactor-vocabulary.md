---
type: Decision
title: "Refactor: one word per thing"
description: "thread for a conversation, workspace for a split area, worktree/folder for places on disk, forge for GitHub/GitLab, and the other renames the glossary lists."
status: stable
tags: [refactoring, vocabulary]
generated: { by: "claude-code/opus-5.5", at: "2026-12-03T00:00:00Z" }
---

# Context

The [glossary candidates](../refactor/as-is/glossary-candidates.md) found nine words with two meanings
(workspace, agent, host, manager, helper, step, run, turn, lead) and synonyms for one thing (session =
chat = thread; daemon = harness). A word that means two things is where bugs and wrong agent edits
happen, and it hides the boundaries the refactor needs. The person already says "workspace" for a split
area of the window; the code says `Workspace` for a folder or worktree.

# Options

| | Option | Costs | Buys |
|---|---|---|---|
| A | **Follow the person's words** (recommended): thread, workspace = split area, worktree/folder on disk, forge = GitHub/GitLab, *-service for classes; rename in code over time by codemod | Many renames (types, files, protocol names via expand/contract); a period where old and new names coexist | Code, UI and conversation use the same words; agents stop confusing the two "workspaces" |
| B | Keep code names, fix only the UI | Little code churn | The code keeps meaning two things; every brief to an agent has to explain it |
| C | Pick neutral new names for both (e.g. "place", "area") | Renames everywhere, new words to learn | No collision, but nobody says these words today |

# Decision

Accepted 2026-12-03: A, with the renames done last (phase 5 tail), by codemod, once boundaries exist.

# Consequences

- The [to-be glossary](../refactor/to-be/design.md#1-glossary-decision) becomes the
  ubiquitous language; AGENTS.md points to it.
- Protocol method names change through expand/contract; persisted data keeps its keys or gets a
  migration.

# Amended

2026-12-05: [Projects open as panes](projects-open-as-panes.md) retires "workspace" altogether: the person and the UI say project, the code calls a split area a pane, and a place on disk is a worktree or folder.
