---
type: Spec
title: The place the person acts next glows
description: A waiting question or approval card glows, or the Next steps card's question when the turn ended with one, or else the composer when it is simply the person's turn; one place at a time, in the pattern Settings picks (Rainbow, Accent pulse, Static outline or Off), until the agent's prompt cache expires.
status: stable
x-zomfy-implementation: done
tags: [chat, desktop, composer, settings]
generated: { by: "claude-code/opus-5.5", at: "2026-11-26T00:00:00Z" }
---

# Problem

When an agent stops to ask the person something (Claude's AskUserQuestion, a tool permission
approval, a split-work confirmation), the chat says so with an orange dot in the sidebar and a card
in the transcript. A person looking at the composer, where they would type next, sees nothing
different from an idle chat.

The first version made the composer glow while the chat was `needs-you`. But the person answers a
question on its card, not in the composer, and when the agent simply hands the thread back (the
person's turn) nothing glowed at all.

# What it does

## Where it glows

The glow marks the one place the person acts next in a thread; only one place glows at a time.
Which one follows the thread's turn-taking state ([turn-taking-states.md](turn-taking-states.md)):

| The thread | What glows |
|---|---|
| A question is waiting (AskUserQuestion, its own or a helper's shown in this thread) | The **question card** (`data-question-card`) |
| An approval or a split confirmation is waiting (its own or a helper's) | The **approval card** |
| Your turn, and the latest turn's Next steps card asked a question nobody has answered | The Next steps card's **question block** (`data-next-steps-question`) |
| Your turn otherwise | The **composer**, until the person starts typing |
| Working, Background work running, Quiet, a failed turn | Nothing |

A waiting card is the one `ThreadView` docks above the composer (`pendingPermission`), so a
helper's ask shown in the parent thread glows there too, though the parent's own status is not
`needs-you`. The Next steps question counts only on the thread's last Next steps card, with no
prompt sent after it.

The open chat's composer (`NativeChatComposer`) is the one that can glow, in the main view and in
the right sidebar's side chat once that side chat has started (it is a `ThreadView` too). The
new-thread composer and a side chat's first-message composer belong to no session yet, so they
never glow; they take the same `waiting` prop of `NativeChatComposerBox`, which they leave off.

## Patterns

Settings → Input & Editing → Thread → **Waiting glow** (`chatWaitingGlow`), persisted with the
other UI settings:

- **Rainbow** (default) – a soft rainbow gradient runs around the border, one turn every few seconds.
- **Accent pulse** – the border breathes in the app's highlight color, with a faint halo.
- **Static outline** – a solid ring in the needs-you color (the sidebar dot's orange), no motion.
- **Off** – nothing glows.

Each option shows a small live preview of its pattern beside its label. Under
`prefers-reduced-motion: reduce`, Rainbow shows its gradient standing still and Accent pulse shows
its color without breathing.

A new key needs no `settingsRevision` move: a saved window without it reads the default.

## Cost and layout

The glowing element carries `data-waiting-glow` only while it glows and the pattern is not Off;
every rule and animation hangs on that attribute, so nothing else runs an animation or paints
differently. The glow is a ring its `::before` draws over the element's existing 1px border (the
padding box masked out), with at most a shadow, so nothing moves. The motion is the ring's
`filter: hue-rotate()` (Rainbow: the gradient is a hue wheel, so turning its hue reads as the
gradient turning) or `opacity` (Accent pulse), which the compositor runs by itself: however many
elements glow (sidebar rows, cards, composers), none is restyled or repainted frame by frame.
Animating the gradient's angle (`@property`) restyled every glowing element on every frame. While
the window is out of sight (`visibilityState` hidden) every ring stands still. Each element sets
`--composer-glow-surface` to its own background (the composer's surface, a card's `--card`, the
transcript canvas for the Next steps question). A tab or file dragged over the composer shows the
drop ring instead of the glow.

## One rule for the thread and the sidebar

A thread **needs the person** when a question, an approval or a split confirmation waits in it
(its own or a helper's), or when it is the person's turn (Your turn). One predicate,
`threadNeedsPerson` in lib/turn-phase.ts, decides it for both places:

- In the thread, it decides whether anything glows; the table above says where.
- In the sidebar ([threads-under-projects](threads-under-projects.md)), the thread's row glows
  under the same rule, and a folded project card glows when one of its threads does. A failed turn
  glows in neither.

The row keeps glowing while the person types a draft in the composer: the draft quiets the
composer only, since the thread still waits on them until the prompt is sent. The row and the card
set `--composer-glow-surface` to the card's surface.

## The glow ends with the agent's prompt cache

A reply sent while the agent's prompt cache is warm is cheap and quick; once the cache has expired,
the same reply makes the agent read the whole conversation again (a cold start). So the glow says
"answer now" only while answering is cheap: it stops when the cache of the turn that asked has
expired. The thread keeps its turn-taking marks (the dot, Your turn, Needs your answer); only the
glow stops, in the thread and in the sidebar alike, and nothing textual says so.

The daemon sends `cacheWarmUntil` on each session (`SessionInfo`, epoch ms): when the turn ends or
the agent stops to ask (a question, an approval, a split confirmation), it is set to that moment plus
the agent's cache TTL, and it is null while a turn works. The moment is the end of the agent's last
model call, as near as the daemon sees it, which is what a cache's lifetime counts from.
`threadNeedsPerson` takes the warmth with the phase: a thread glows when it needs the person **and**
`now < cacheWarmUntil`. An older daemon sends no field and the glow does not expire; null never
expires either. A helper's ask shown in its parent follows the helper's own `cacheWarmUntil`, since
the helper is the one that answers. The views schedule one timer for the soonest expiry they show, so
the glow stops on time without a clock that ticks.

### The TTL per agent

| Agent | TTL | Where it comes from |
|---|---|---|
| Claude | What the turn wrote: 1 hour when the main conversation's last call wrote `ephemeral_1h_input_tokens`, 5 minutes when it wrote `ephemeral_5m_input_tokens` | The `usage.cache_creation` of each top-level assistant message (subagents keep caches of their own). A turn that wrote no cache keeps the chat's last known TTL. |
| Claude, before any measured turn | 5 minutes, or what `CLAUDE_CODE_PROMPT_CACHE_TTL`, `FORCE_PROMPT_CACHING_5M` or `ENABLE_PROMPT_CACHING_1H` in the chat's environment say | Claude Code's main-conversation rule (below) |
| Codex | 30 minutes | OpenAI's documented minimum lifetime for current models |
| Other ACP agents | 5 minutes | No documented cache of their own: Claude's default |

`ZOMFY_PROMPT_CACHE_TTL_MS` in the daemon's environment replaces every TTL above; tests and previews
use it to watch a glow stop in seconds.

Sources, read 2026-11-30:

- Claude Code 0.3.305's bundled CLI (the Agent SDK Zomfy runs), its `promptCacheTtl` setting: "Prompt
  cache TTL for the main conversation (interactive, -p and SDK turns, plus the helpers that run inline
  with it): "5m" or "1h". Unset = automatic: 1 hour on a Claude subscription within its usage limits,
  5 minutes on an API key, Bedrock, Vertex or Foundry." `CLAUDE_CODE_PROMPT_CACHE_TTL` takes
  precedence, `FORCE_PROMPT_CACHING_5M` forces 5 minutes and `ENABLE_PROMPT_CACHING_1H` asks for an
  hour. Zomfy sets none of these, so the automatic rule applies, which is why the daemon reads the TTL
  from each turn's usage rather than guessing the account's kind.
- OpenAI's prompt caching guide (developers.openai.com/api/docs/guides/prompt-caching): GPT-5.6 and
  later default to `prompt_cache_options.ttl` "30m"; with `prompt_cache_retention: "24h"` (the
  default for organizations without Zero Data Retention) "Extended retention typically keeps entries
  available for around 30 minutes"; the older `in_memory` retention keeps entries "around 5 to 10
  minutes of inactivity". Codex's docs do not say which retention it asks for; 30 minutes is the
  lifetime its current models keep at least.

## Acceptance checks

- With `ZOMFY_PROMPT_CACHE_TTL_MS=20000`, a chat that ends its turn glows in the composer and in its
  sidebar row, and both stop 20 seconds after the turn ended; the Your turn dot stays.
- A Claude turn whose usage reports `ephemeral_1h_input_tokens` gives the chat a `cacheWarmUntil` an
  hour after the turn ended; one with only `ephemeral_5m_input_tokens`, five minutes.
- Unit tests cover the TTL choice per agent and usage, and the glow rule before, at and after expiry.

# Out of scope

- Glowing terminals, the inbox or the tab strip (the tab's state dot says Your turn instead).
- A per-chat or per-agent choice of pattern.
- Saying in words that the cache expired, or a countdown.
- Keeping a cache warm by itself (pinging the agent).
