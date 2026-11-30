---
type: Spec
title: The tool drawer's tabs are tabs
description: The tool drawer shows its terminals and browsers with the tab strip's own tab component, and they drag between the drawer and panes, reorder within the drawer, and drop into a composer as mentions, as the strip's tabs do.
status: stable
x-zomfy-implementation: in-progress
tags: [ui, tabs, drawer, agents]
generated: { by: "claude-code/opus-5.5", at: "2026-11-30T00:00:00Z" }
---

# Problem

The tool drawer ([drawer-edge-docking.md](drawer-edge-docking.md)) lists its terminals and browsers as
small chips of its own design. They look unlike the tabs of a pane, and they do less: a chip cannot be
dragged into a pane, a pane's tab cannot be dragged into the drawer, chips cannot be reordered, and a
drawer terminal cannot be dropped into a chat's composer to mention it. Moving a tab between the two
needs the context menu ("Move to Drawer") or the drawer's "Open as tab" button.

# What it does

## One look

The drawer's row of terminals and browsers is a tab row drawn with the tab strip's `TabItem`: the same
width, height, icon, title over place, close button, unsaved and agent markers, active underline,
insertion bar, rename on double-click, middle-click close and context menu. The row has the strip's
background and bottom border. The drawer's `+` (new terminal or browser), its panel buttons and its
"Open as tab" button stay at the row's end.

In the drawer a tab's context menu offers **Move to Tab Strip** where the strip offers **Move to
Drawer**, and has no **Move Tab to Split** (the drawer has no splits). Closing, pinning, colours,
copying and closing others work on the drawer's tabs among themselves.

Clicking a drawer tab shows it in the drawer, as before: a terminal takes the keys.

## Drag and drop

The drawer's tabs use the strip's tab drag (`tabDrag`), so every target a strip tab has, a drawer tab
has too:

| Drag | Drop on | Result |
|---|---|---|
| Drawer tab | the drawer's tab row | moves to that place in the drawer (insertion bar) |
| Drawer tab | a pane's tab row | becomes a tab of that pane at that place |
| Drawer tab | a pane's edge | opens a new split with it |
| Drawer tab | a pane's body | becomes that pane's last tab |
| Drawer tab | a chat composer | a mention, as a strip tab gives (a terminal's chip) |
| A pane's terminal or browser tab | an open drawer of the same workspace | moves into the drawer at that place, and the drawer shows it |
| A pane's panel tab (explorer, search, ...) | an open drawer of the same workspace | the tab closes and the drawer shows that panel |
| A pane's terminal, browser or panel tab | a closed drawer's handle | the drawer springs open after the hover delay; dropping on the handle puts it at the end of the drawer |

The drawer takes only tabs of its own workspace, and of the kinds it holds (terminals, browsers,
panels); chats and files dragged over it fall through to the pane under it. Over the drawer, outside its
tab row, the drop places the tab last, and the drawer's surface is outlined in the accent colour while it
would take the drop.

A drawer opened by a drag closes again when the drag leaves it, unless it is pinned or opened by click.

The drawer's order is kept per tab (`TabMeta.drawerRank`): tabs without one, new ones, come last in the
order they were made.

## Agents

The `terminal_*` harness tools (`packages/daemon/src/terminal-agent-tools.ts`) address
terminals by id in the caller's workspace wherever they are shown, so a drawer terminal is listed, read,
typed into and waited on exactly as a strip terminal is; the daemon does not know where a terminal is
shown. No harness tool opens, closes or focuses tabs or browsers today; when one comes, it treats drawer
tabs as tabs.

While an agent types into a drawer terminal (`agentControl.state === 'driving'`), the drawer tab shows
the strip tab's agent marker, and the closed drawer's handle shows it too, in the accent colour, so the
person sees that something is typing behind the closed drawer.

# Not in scope

- Mentioning a browser tab or a panel in a chat; strip tabs cannot do it either.
- Splitting the drawer, or several drawers per pane.
- Dragging several selected tabs at once (the strip cannot either).

# Acceptance

- In a preview, the drawer's tabs look like the strip's tabs (same width, two lines, close button,
  underline on the active one).
- Drag a drawer terminal onto a pane's tab row: it becomes a tab there and leaves the drawer. Drag it to
  a pane's right edge: a new split opens with it.
- Drag a pane's terminal over the closed drawer handle: the drawer opens; drop it on the drawer's tab
  row between two tabs: it lands there, and the drawer shows it.
- Drag a drawer tab along the drawer's row: the insertion bar shows and the order changes.
- Drag a drawer terminal into a chat composer: a terminal mention chip appears.
- A drawer terminal shows in `terminal_list` and takes `terminal_send`; while it does, the closed
  handle shows the agent marker.
