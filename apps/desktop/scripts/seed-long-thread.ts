#!/usr/bin/env bun
// Adds one thread with a very long transcript (id long-storefront-checkout-<turns>) to a stopped preview's home (no agent runs), to measure
// and check what long threads cost (docs/specs/light-long-threads.md).
//
//   bun scripts/seed-long-thread.ts <preview home> [turns] [tools per turn]     default: 1000 turns
//
// Real long threads hold many tool calls per prompt: the person's longest (45.7 MB, 48,083 updates) has
// about 900 prompts, which `900 25` approximates (about 48,600 updates).
//
// The preview must have been seeded (`bun scripts/preview.ts start <slot> --seed`): the thread copies
// seed-storefront-2's record. A turn is a prompt (every tenth a long one), a thought, one or three tool
// calls (a read, a test run, an edit) with their output, and a reply with code and sometimes a table.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** The updates of a `turns`-turn thread, as its transcript file holds them. */
/** `toolsPerTurn`: tool calls in every turn; by default one, three in every third (a light turn). */
export function longThreadUpdates(id: string, turns: number, toolsPerTurn?: number): object[] {
  const files = ["src/cart.ts", "src/checkout/flow.ts", "src/checkout/payment.ts", "src/router.ts", "src/cache.ts", "src/api/client.ts", "src/pages/product.tsx", "src/hooks/useCart.ts"];
  const asks = [
    "tighten the types", "add a test for the empty case", "remove the duplicated branch", "explain the retry logic",
    "speed up the hot loop", "split this function", "handle the error path", "rename it to match the glossary",
    "add logging around the network call", "check the edge case with a zero quantity",
  ];
    const lines: object[] = [];
  for (let t = 0; t < turns; t++) {
    const file = files[t % files.length]!;
    const ask = asks[(t * 7) % asks.length]!;
    const long = t % 10 === 0;
    const prompt = long
      ? `Step ${t + 1}. Before we go on, a longer note on \`${file}\`:\n\n` +
        Array.from({ length: 6 }, (_, i) => `${i + 1}. The ${["discount", "tax", "shipping", "coupon", "currency", "rounding"][i]} rule has to stay as it is today; when you touch it, keep the existing tests green and add one for the case we found in review.`).join("\n") +
        `\n\nThen ${ask}.`
      : `Step ${t + 1}: look at \`${file}\` and ${ask}.`;
    lines.push({ sessionUpdate: "user_message_chunk", messageId: `${id}-h${t}u`, content: { type: "text", text: prompt } });
    lines.push({ sessionUpdate: "agent_thought_chunk", messageId: `${id}-h${t}t`, content: { type: "text", text: `I should read ${file} first, see where it is called from, and check which test covers ${ask.split(" ").slice(-2).join(" ")}.` } });
    const tools = toolsPerTurn ?? (t % 3 === 0 ? 3 : 1);
    for (let k = 0; k < tools; k++) {
      const call = `${id}-h${t}c${k}`;
      const kind = (t + k) % 3; // 0 read, 1 execute, 2 edit
      const test = file.replace(/\.tsx?$/, ".test.ts");
      lines.push({
        sessionUpdate: "tool_call", toolCallId: call, status: "in_progress",
        title: kind === 0 ? `Read ${file}` : kind === 1 ? `bun test ${test}` : `Edit ${file}`,
        kind: kind === 0 ? "read" : kind === 1 ? "execute" : "edit",
        rawInput: kind === 1 ? { command: `bun test ${test}` } : { file_path: file },
      });
      const output = kind === 1
        ? Array.from({ length: 24 }, (_, i) => `(pass) ${test} > case ${i + 1} [${(i * 0.37).toFixed(2)}ms]`).join("\n") + "\n\n 24 pass\n 0 fail"
        : Array.from({ length: kind === 0 ? 60 : 12 }, (_, i) => `${i + 1}\texport function step${i}(input: Item[]): number { return input.reduce((sum, x) => sum + x.price * ${i + 1}, 0) }`).join("\n");
      lines.push({ sessionUpdate: "tool_call_update", toolCallId: call, status: "completed", content: [{ type: "content", content: { type: "text", text: output } }] });
    }
    const reply = [
      `Here is what I changed in \`${file}\` for step ${t + 1}:`,
      "",
      "- Narrowed `Item` so `price` is always a number",
      "- Moved the guard to the top of the loop",
      `- Added a test for ${ask.replace(/^add a test for /, "")}`,
      "",
      "```ts",
      ...Array.from({ length: long ? 10 : 3 }, (_, i) => `export function total${i}(items: readonly Item[]): number {\n  if (items.length === 0) return 0\n  return items.reduce((sum, item) => sum + item.price * ${i + 1}, 0)\n}`),
      "```",
      "",
      t % 4 === 0 ? "| Case | Before | After |\n|---|---|---|\n| empty | throws | 0 |\n| one item | 12.99 | 12.99 |\n| many | 1023.5 | 1023.5 |" : "All tests pass.",
    ].join("\n");
    lines.push({ sessionUpdate: "agent_message_chunk", messageId: `${id}-h${t}a`, content: { type: "text", text: reply } });
  }
  lines.push({ sessionUpdate: "user_message_chunk", messageId: `${id}-lastu`, content: { type: "text", text: "Great. Summarise everything we changed in the checkout flow." } });
  lines.push({ sessionUpdate: "agent_message_chunk", messageId: `${id}-lasta`, content: { type: "text", text: `Over ${turns} steps the checkout flow got stricter types, guards at the top of every loop, and a test for each edge case we found. All tests pass.` } });
  return lines;
}

if (import.meta.main) {
  const home = process.argv[2];
  if (!home) throw new Error("usage: bun scripts/seed-long-thread.ts <preview home> [turns]");
  const turns = Number(process.argv[3] ?? 1000);
  const toolsPerTurn = process.argv[4] ? Number(process.argv[4]) : undefined;
  const id = toolsPerTurn ? `long-storefront-checkout-${turns}x${toolsPerTurn}` : `long-storefront-checkout-${turns}`;
  const HOUR = 3_600_000;
  const now = Date.now();
  const indexPath = join(home, "sessions", "index.json");
  const index = JSON.parse(readFileSync(indexPath, "utf8")) as Record<string, unknown>[];
  const base = index.find((r) => r.id === "seed-storefront-2");
  if (!base) throw new Error("seed-storefront-2 not found; seed the preview first");
  const lines = longThreadUpdates(id, turns, toolsPerTurn);
  writeFileSync(join(home, "sessions", `${id}.jsonl`), lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const at = now - 0.5 * HOUR;
  const record: Record<string, unknown> = { ...base, id, title: `Long conversation: harden the checkout flow (${turns} turns${toolsPerTurn ? `, ${toolsPerTurn} tools each` : ''})`, createdAt: at - 30 * HOUR, lastActivityAt: at, yourTurnSince: at, seenAt: null, status: "idle", turnStartedAt: null };
  delete record.archived;
  delete record.background;
  writeFileSync(indexPath, JSON.stringify([...index.filter((r) => r.id !== id), record], null, 2));
  console.log(`added ${id}: ${turns} turns, ${lines.length} updates`);
}
