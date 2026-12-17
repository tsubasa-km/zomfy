---
type: Decision
title: "The feedback tool's UI loads on demand from one place in its feature"
description: "The person accepted one dynamic import() for the feedback tool: its heavy UI (react-grab, modern-screenshot, perfect-freehand) is loaded from features/feedback/model/overlay-loader.ts, which carries the arch-exception, while the feature's index.ts exports only light parts; main.tsx's dev-only import goes away."
status: stable
tags: [architecture, desktop, feedback, refactoring]
generated: { by: "claude-code/opus-5.5", at: "2026-12-07T00:00:00Z" }
sources:
  - { id: spec, resource: "/specs/feedback-to-issues.md", title: "Spec: feedback becomes GitHub issues" }
  - { id: baselines, resource: "/decisions/refactor-rule-baselines.md", title: "Decision: first baselines of the hidden-dependency rules" }
---

# Context

[Feedback becomes GitHub issues](../specs/feedback-to-issues.md) moves the feedback overlay into the
app as a developer tool behind a switch in Settings, off by default, with the rule that **none of
the tool's code loads while the switch is off**. Its UI brings large libraries (react-grab,
modern-screenshot, perfect-freehand) that the app must not carry at start-up. (modern-screenshot was
dropped on 2026-12-17: [how a shot is taken](../specs/dev-feedback-overlay.md).)

Loading code later needs a dynamic `import()`. `R1-no-dynamic-import` allows a new one only in a file
whose `// arch-exception:` comment names an accepted decision
([first baselines](refactor-rule-baselines.md)). Until now the overlay was a dev-server tool loaded
by `main.tsx` (`import("./dev/feedback/install")`, in the rule's baseline).

Two shapes were considered:

| | Shape | Cost |
|---|---|---|
| A | The feature `features/feedback/` exports only light parts from its `index.ts` (the mode, the title bar button, the bundle's marks for the issue composer, types); one file of the feature loads the heavy UI with one `import()` | One exception, in one named place |
| B | `main.tsx` keeps the `import()`, now of the feature's `index.ts`, which becomes the heavy UI | The title bar and Settings cannot import the feature without loading all of it; the button would be portalled into a DOM slot and the composer would pull the heavy index |

# Decision

Accepted 2026-12-07 by the person ("案 A で進める"). This is the person's approval, recorded by the
agent; the agent did not approve anything itself.

1. The feedback tool's heavy UI is loaded on demand from one place in the feature,
   `apps/desktop/src/features/feedback/model/overlay-loader.ts`, which carries
   `// arch-exception: docs/decisions/feedback-tool-on-demand.md`. No other file of the feature
   imports the UI dynamically.
2. The feature's `index.ts` exports only light parts; nothing it exports statically reaches the
   UI's libraries.
3. `main.tsx`'s dev-only `import("./dev/feedback/install")` goes away, so the count of
   `R1-no-dynamic-import` does not go up; it goes down by one and the baseline is lowered with it.

# Consequences

- With the switch off, the app's start-up code holds nothing of the overlay; turning it on loads the
  chunk once.
- The issue composer imports the bundle's marks and the toolbar's button from the feature's
  `index.ts` and is rendered by the overlay, so it loads with the tool.
- A second on-demand load in the feature needs its own decision.
