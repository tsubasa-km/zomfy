---
type: Spec
title: Every page a sidebar row opens stays beside the sidebar
description: Projects, Skills, Workflows, Automations, the Master, Tasks and the Agent dashboard all open in the main area, with the left sidebar still shown and their row highlighted; only Settings, which has its own section list, takes the whole window.
status: stable
x-zomfy-implementation: done
tags: [desktop, sidebar, navigation]
generated: { by: "claude-code/opus-5.5", at: "2026-12-01T00:00:00Z" }
---

# Problem

The rows at the top of the left sidebar open pages: Tasks, Projects, Skills, Workflows,
Automations, Bots and the Agent dashboard. All of them filled the main area and kept the sidebar
beside them, except Skills, which was laid over the whole window like Settings: the sidebar, and
with it the highlighted Skills row and the way to the other pages, disappeared while it was open.

# What it does

- A page opened from a sidebar row covers the **main area only**. The sidebar stays where it is,
  and the page's row is highlighted (`aria-current="page"`), so the person sees where they are and
  can go to another page or a thread in one click.
- One such page shows at a time; opening one closes the one before
  (`apps/desktop/src/lib/app-pages.ts`).
- Picking a thread from the sidebar, the palette or a notice leaves the pages that are laid over
  the main area (Projects, Skills, Automations, the Master) for the thread, also when its tab was
  already in front under the page. So does opening a file from the page. A Master chat is the
  exception: it opens [the Master's page](master/desktop.md#the-master-page).
- `Ctrl+W` closes a page laid over the main area; the tabs under it stay.
- A thread under such a page is not on screen: what ends there stays unread and is notified.
- **Settings** is not a sidebar row and keeps its own window-wide layout: it has its own list of
  sections down its left side, and two section lists side by side would compete.

# Where it lives

- `apps/desktop/src/App.tsx`: the pages over the main area sit inside the main column, under the
  sidebar's level; Settings sits over the whole window.
- `apps/desktop/src/components/sidebar/SidebarNav.tsx`: the rows and their highlight.
