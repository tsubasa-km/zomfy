---
type: Spec
title: Splitting panes, in half or equally
description: "Dropping on a pane's middle replaces, on the ring around it splits that pane in half, on its outer edge adds a pane to the row and makes the whole row equal, the highlight showing the result; splits made without dragging keep an equal row equal; closing keeps it equal; a divider's double-click makes it equal."
status: stable
x-zomfy-implementation: in-progress
tags: [desktop, panes, drag-and-drop, layout]
generated: { by: "claude-code/opus-5.5", at: "2026-12-07T15:00:00Z" }
---

# Problem

A split always halves one pane, so a third pane beside two equal ones makes 50/25/25, and the person has to
drag the dividers to get thirds. Agreed with the person on 2026-12-07.

# Rows

A **row** is a run of panes side by side, a **column** a run one above the other, however the split tree nests
them: three panes in a row are two nested splits and one row of three. A column inside a row counts as **one
share** of the row, and the other way round. Equal panes have exactly the same size, the dividers' own width
left out. All of this holds in the main window and in every pane window; the floating panel does not split.

# Dropping on a pane

For a tab, a thread, a file or a project. From the middle outwards:

| Zone | Result | Highlight |
|---|---|---|
| **Middle** | Replace: a project switches the pane to it; a tab joins the pane's tabs | the pane |
| **Ring** around the middle | The pane is split in half on that side; the others keep their size | the new half |
| **Outer edge** | The new pane joins the row (left, right) or column (top, bottom) the pane is in, on that side, and all of it becomes equal | every share of the row as it will be, the new one filled |

- The side is the nearest edge, in proportion to the zones, so corners divide along their diagonals.
- The outer edge is a tenth of the pane, the ring reaches a quarter in; at least 24 px and 28 px. A pane under
  152 px across keeps no ring that way: its outer 30% is the edge, the rest the middle.
- A pane in a column of a row joins the **row** at its left and right edge: the new pane stands beside the
  whole column. With no row to join, the pane alone makes one with the new pane: half and half.
- The pane's right sidebar is the right side: its edge at the pane's outer edge, the ring elsewhere.
- The tab row still takes tabs at a place among the others.
- The highlight is the result, the pane a dragged last tab leaves behind already closed. It has no words.

# Splitting without dragging

`Split right`, `Move Tab to Split`, the split keys, a file opened to the side: if the panes of the row (column)
the pane stands in are equal, they are equal with the new one too; if the person has resized them, only the
split pane is halved. A pane alone is halved.

# Closing, and dividers

- A pane of an equal row that closes leaves the rest equal. In a resized one its neighbour takes its space.
- Double-clicking a divider makes its row (column) equal.

# Acceptance checks

- Two equal panes; a project dropped on the right one's outer right edge: thirds, the highlight showing them.
  On the ring: 50/25/25. In the middle: the pane switches.
- `Split right` on one of two equal panes: thirds; after dragging a divider, only that pane is halved.
- Closing the middle one of three equal panes leaves two halves.
- Double-clicking either divider of a resized row of three: thirds.
- Unit tests cover nested rows, mixed directions, resized rows, closing, the zones and the highlight.
