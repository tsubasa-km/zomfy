// Traces one action in a preview and says what made the browser restyle and lay out: each style
// recalc's element count and time, and the invalidations behind them (which attribute, class or
// property changed on which element). For finding why an operation restyles thousands of nodes.
//   bun scripts/perf-trace.ts <slot> "<js action>" [ms to keep tracing after it, default 1000]
// The action runs in the page (window.__zomfyPerf has the stores in a --profile preview).
const [slotArg, action = "", afterArg] = process.argv.slice(2);
const slot = Number(slotArg);
if (!(slot >= 1 && slot <= 9)) {
  console.error('usage: bun scripts/perf-trace.ts <slot 1-9> "<js action>" [ms]');
  process.exit(2);
}
const targets: { type: string; url: string; webSocketDebuggerUrl: string }[] = await (await fetch(`http://127.0.0.1:${9300 + slot}/json`)).json();
const page = targets.find((t) => t.type === "page" && /^https?:/.test(t.url));
if (!page) throw new Error("no page");
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => (socket.onopen = resolve));
let next = 1;
const pending = new Map<number, (msg: any) => void>();
const events: any[] = [];
let complete: () => void = () => {};
socket.onmessage = (event) => {
  const msg = JSON.parse(String(event.data));
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)!(msg);
    pending.delete(msg.id);
  } else if (msg.method === "Tracing.dataCollected") events.push(...msg.params.value);
  else if (msg.method === "Tracing.tracingComplete") complete();
};
const send = (method: string, params: object = {}) =>
  new Promise<any>((resolve, reject) => {
    const id = next++;
    pending.set(id, (msg) => (msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)));
    socket.send(JSON.stringify({ id, method, params }));
  });

await send("Tracing.start", {
  categories: ["devtools.timeline", "disabled-by-default-devtools.timeline.invalidationTracking", "blink"].join(","),
  transferMode: "ReportEvents",
});
await Bun.sleep(300);
await send("Runtime.evaluate", { expression: `(async () => { ${action} })()`, awaitPromise: true });
await Bun.sleep(Number(afterArg ?? 1000));
const done = new Promise<void>((resolve) => (complete = resolve));
await send("Tracing.end");
await done;
socket.close();

const recalcs = events.filter((e) => e.name === "UpdateLayoutTree" && e.ph === "X");
const layouts = events.filter((e) => e.name === "Layout" && e.ph === "X");
console.log(`style recalcs: ${recalcs.length}, ${Math.round(recalcs.reduce((a, e) => a + e.dur, 0) / 1000)} ms`);
for (const e of recalcs.filter((e) => e.dur > 2000)) console.log(`  ${Math.round(e.dur / 1000)} ms, ${e.args?.elementCount ?? "?"} elements`);
console.log(`layouts: ${layouts.length}, ${Math.round(layouts.reduce((a, e) => a + e.dur, 0) / 1000)} ms`);
for (const e of layouts.filter((e) => e.dur > 2000)) console.log(`  ${Math.round(e.dur / 1000)} ms, ${e.args?.beginData?.dirtyObjects ?? "?"} dirty of ${e.args?.beginData?.totalObjects ?? "?"}`);

// Why: the invalidations, grouped by reason and what changed.
const counts = new Map<string, number>();
for (const e of events) {
  if (!/Invalidation/.test(e.name)) continue;
  const d = e.args?.data ?? {};
  const what = [
    e.name.replace("InvalidationTracking", ""),
    d.reason ?? d.invalidationList?.map((i: any) => [i.classes, i.attribute, i.id, i.tagNames, i.customProperty].filter(Boolean).join("|")).join(",") ?? "",
    d.nodeName ?? "",
    d.changedClass ?? d.changedAttribute ?? d.changedId ?? d.changedPseudo ?? d.selectors?.map((s: any) => s.selector).join(" ; ") ?? "",
    d.extraData ?? "",
  ]
    .filter(Boolean)
    .join(" · ");
  counts.set(what, (counts.get(what) ?? 0) + 1);
}
for (const [what, n] of [...counts].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`${String(n).padStart(6)}  ${what.slice(0, 220)}`);
