---
type: Spec
title: A waiting question card can be resized and folded
description: "The question, plan and split cards docked above the composer leave the chat readable: at most half the chat by default, a top edge to drag (remembered), and a fold to one line in the question colour that keeps the answers picked so far while the agent goes on waiting."
status: stable
x-zomfy-implementation: in-progress
tags: [chat, desktop, questions, approvals]
generated: { by: "claude-code/opus-5.5", at: "2026-12-07T12:00:00Z" }
---

# Problem

An agent's question card takes as much of the chat as its choices need, up to all of it, so the person
cannot read what the question is about ("エージェントからの質問でチャットが隠れてしまう。高さを調節したり
閉じたりできると良いかも", the person, 2026-12-07).

# What it does

The **docked card** is what `ThreadView` shows between the transcript and the composer while the agent
waits for the person.

| What waits | Where | Size and fold |
|---|---|---|
| A question (AskUserQuestion) | Docked card | Yes |
| A plan to approve, a split of the work, text to type into a terminal (approvals with details) | Docked card | Yes |
| A plain approval | Docked card, two or three lines | No: there is nothing to give back |
| A workflow run's question | In the transcript's run card; on the Workflows page, above the run's steps | No: the run card scrolls with the chat; on the page a long question scrolls in itself, so the steps stay in sight |

## Height

- With no height set, a card is as tall as its content, at most **half** the chat.
- Dragging its **top edge** (a short grip) changes that limit. The height is remembered for every card, across
  restarts; a card with less in it stays shorter. Double-clicking the edge goes back to half.
- The chat above always keeps a readable strip. The card's choices or details scroll inside it, and its
  buttons stay in sight below them.
- The edge takes the keyboard focus: Up and Down resize, Home goes back to half.

## Fold

- The chevron at the right end of the card's header folds it to **one line**, filled with the question
  colour: the question's icon, its tag and its text (with several questions, the first not answered, and how
  many are: `1/3`). A plan or a split shows its title.
- Clicking the line anywhere, or the chevron again (same place, so Enter or Space on it goes back and
  forth), opens it. What was picked and typed is still there.
- Folding is not dismissing: the agent waits, the line keeps the waiting glow
  ([composer-waiting-glow](composer-waiting-glow.md)), and the thread keeps its needs-you marks. A new
  question opens unfolded.

# Acceptance checks

- A tall question takes at most half the chat; its Send button is in sight and its choices scroll.
- Dragging the edge up and down resizes it, never past the strip of chat; after a reload the height is kept.
- Picking a choice, folding and unfolding keeps the pick; the folded line is in the question colour and opens
  on a click, Enter or Space.
- The same for a plan; a plain approval looks as before.
