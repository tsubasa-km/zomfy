// Measures pane and tab operations in a profiling preview with a heavy seed:
//   bun scripts/preview.ts start <slot> --profile --seed --heavy
//   bun scripts/perf-panes.ts <slot> [out.json] [--setup-only] [--only <operation,...>]
// It lays the window out as a long-used app is (four panes; long chats from several projects;
// terminals and file tabs), then repeats each operation and reports, per operation (medians):
// the time to the next frame, long tasks, React commits and their render time, style recalcs and
// layouts (counts and ms), and which components rendered or mounted. It also reports what the
// window does while nothing changes. Writes only to the preview.
import { writeFile } from "node:fs/promises";

const slot = Number(process.argv[2]);
if (!(slot >= 1 && slot <= 9)) {
  console.error("usage: bun scripts/perf-panes.ts <slot 1-9> [out.json]");
  process.exit(2);
}
const args = process.argv.slice(3);
const out = args[0]?.endsWith(".json") ? args[0] : undefined;
const setupOnly = args.includes("--setup-only");
const only = args.includes("--only") ? args[args.indexOf("--only") + 1]!.split(",") : null;
const PORT = 9300 + slot;
const ROUNDS = 6;

type Send = (method: string, params?: object) => Promise<any>;

async function connect(): Promise<{ send: Send; close: () => void }> {
  const targets: { type: string; url: string; webSocketDebuggerUrl: string }[] = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const page = targets.find((t) => t.type === "page" && /^https?:/.test(t.url));
  if (!page) throw new Error(`no page on port ${PORT}`);
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let next = 1;
  const pending = new Map<number, (msg: any) => void>();
  socket.onmessage = (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)!(msg);
      pending.delete(msg.id);
    }
  };
  const send: Send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = next++;
      pending.set(id, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)));
      socket.send(JSON.stringify({ id, method, params }));
    });
  return { send, close: () => socket.close() };
}

const cdp = await connect();
const evaluate = async (expression: string): Promise<any> => {
  const result = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
};

// React's commits, read through the DevTools hook the profiling build reports to: the render time
// of each commit, and in census mode which components rendered (PerformedWork) or mounted.
const HOOK = `(() => {
  const stats = { commits: 0, renderMs: 0, census: false, rendered: {}, mounted: {} }
  window.__perfReact = stats
  const name = (f) => {
    const t = f.type
    if (!t || typeof t === 'string') return null
    return t.displayName || t.name || (t.render && (t.render.displayName || t.render.name)) || (t.type && (t.type.displayName || t.type.name)) || null
  }
  const walk = (fiber) => {
    const stack = [fiber]
    while (stack.length) {
      const f = stack.pop()
      const n = name(f)
      if (n) {
        if (!f.alternate) stats.mounted[n] = (stats.mounted[n] || 0) + 1
        else if (f.flags & 1) stats.rendered[n] = (stats.rendered[n] || 0) + 1
      }
      // An untouched subtree keeps its children; a new one is all mounts.
      if (f.child && !(f.alternate && f.alternate.child === f.child)) stack.push(f.child)
      if (f.sibling) stack.push(f.sibling)
    }
  }
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject(renderer) { const id = this.renderers.size + 1; this.renderers.set(id, renderer); return id },
    onScheduleFiberRoot() {},
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    checkDCE() {},
    onCommitFiberRoot(_id, root) {
      stats.commits++
      stats.renderMs += root.current.actualDuration || 0
      if (stats.census) walk(root.current.child)
    }
  }
})()`;

await cdp.send("Page.enable");
await cdp.send("Performance.enable", { timeDomain: "timeTicks" });
const { identifier } = await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: HOOK });
await cdp.send("Page.reload");
await waitFor("window.__perfReact && !window.__zomfyPerf", 20_000).catch(() => {});
await waitFor("window.__zomfyPerf && document.querySelector('[data-tab-pane]') && window.__zomfyPerf.store.getState().sessions.length > 50", 60_000);
await Bun.sleep(3000);

async function waitFor(test: string, ms: number): Promise<void> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await evaluate(`Boolean(${test})`).catch(() => false)) return;
    await Bun.sleep(200);
  }
  throw new Error(`timed out waiting for ${test}`);
}

// ---- Layout: four panes, long chats of several projects, terminals and file tabs ----
const P = "window.__zomfyPerf";
const keepLayout = args.includes("--keep-layout");
const setup = keepLayout
  ? await evaluate(`(() => {
      const L = ${P}.layout.layoutFor(${P}.layout.WINDOW_TABS)
      const of = (id) => Object.values(L.groups).find((g) => g.tabOrder.includes(id))?.id
      return { groups: ['seed-storefront-0', 'seed-docs-site-0', 'seed-mobile-app-0', 'seed-search-service-0'].map(of), nodes: document.getElementsByTagName('*').length }
    })()`)
  : await evaluate(`(async () => {
  const { store, layout, groups, daemon } = ${P}
  // The guided tour's card would sit over the panes a drag drops on.
  ${P}.settings.setSetting('tourDone', true)
  const W = layout.WINDOW_TABS
  const s = store.getState()
  const ws = (key) => 'seed-workspace-' + key
  const chat = (key, i) => 'seed-' + key + '-' + i
  // Start clean: every chat tab closed, one pane.
  for (const id of Object.keys(layout.getTabLayoutState().open)) layout.hideChats([id])
  for (const g of layout.leafGroupIds(layout.layoutFor(W).root).slice(1)) layout.closeGroupLayout(W, g)
  const firstGroup = () => layout.layoutFor(W).focusedGroupId
  const open = (id, group) => groups.openChatAt(W, id, { kind: 'move', groupId: group })
  const g1 = firstGroup()
  // Pane 1: two sets (storefront, billing-api), long chats in each.
  for (const id of [chat('storefront', 0), chat('storefront', 1), chat('storefront', 2), chat('billing-api', 0), chat('billing-api', 1)]) open(id, g1)
  // Pane 2: docs-site, split off pane 1.
  open(chat('docs-site', 0), g1)
  groups.splitTabTo(W, chat('docs-site', 0), g1, 'right')
  const g2 = firstGroup()
  open(chat('docs-site', 1), g2)
  // Pane 3: mobile-app, under pane 2.
  open(chat('mobile-app', 0), g2)
  groups.splitTabTo(W, chat('mobile-app', 0), g2, 'down')
  const g3 = firstGroup()
  open(chat('mobile-app', 1), g3)
  // Pane 4: search-service, under pane 1.
  open(chat('search-service', 0), g1)
  groups.splitTabTo(W, chat('search-service', 0), g1, 'down')
  const g4 = firstGroup()
  open(chat('search-service', 1), g4)
  // Terminals and file tabs in the panes' projects.
  for (const [key, group] of [['storefront', g1], ['docs-site', g2], ['mobile-app', g3]]) {
    groups.focusGroup(W, group)
    await daemon.createTerminal(ws(key))
    store.openEditorTab({ workspaceId: ws(key), kind: 'file', path: 'src/routes.ts', staged: false })
    const editor = store.getState().editorTabs.find((t) => t.workspaceId === ws(key) && t.path === 'src/routes.ts')
    if (editor) { layout.keepTab(editor.id); layout.placeTab(W, editor.id, group, 99) }
  }
  await new Promise((r) => setTimeout(r, 1500))
  // Every chat shown once, so each pane keeps its recent ones mounted as it would after use.
  const L = layout.layoutFor(W)
  for (const g of Object.values(L.groups)) for (const id of g.tabOrder) if (store.getState().sessions.some((x) => x.id === id)) {
    groups.focusGroup(W, g.id); ${P}.model.activateTab(W, g.id, id)
    await daemon.ensureSessionLoaded(id)
    await store.whenState((x) => x.sessions.find((y) => y.id === id)?.loaded === true, 20000)
    await new Promise((r) => setTimeout(r, 300))
  }
  // Each pane shows its first chat.
  for (const [group, id] of [[g1, chat('storefront', 0)], [g2, chat('docs-site', 0)], [g3, chat('mobile-app', 0)], [g4, chat('search-service', 0)]]) ${P}.model.activateTab(W, group, id)
  groups.focusGroup(W, g1)
  const items = store.getState().sessions.filter((x) => x.loaded).reduce((n, x) => n + x.items.length, 0)
  return { groups: [g1, g2, g3, g4], items, nodes: document.getElementsByTagName('*').length }
})()`);
console.log("layout", setup);
// Long transcripts add their older rows and colour their code in slices for a while after they
// mount; measuring waits until React has been quiet for five seconds (three minutes at most).
for (let waited = 0, last = -1; waited < 180_000; waited += 5000) {
  const commits: number = await evaluate("window.__perfReact.commits");
  if (commits === last) break;
  last = commits;
  await Bun.sleep(5000);
}
const [g1, g2, g3, g4] = setup.groups as string[];
// A guided tour already open goes away with Escape.
for (const type of ["keyDown", "keyUp"]) await cdp.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
if (setupOnly) {
  await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  cdp.close();
  process.exit(0);
}
const wanted = (name: string) => !only || only.some((o) => name.startsWith(o));

// ---- Measuring ----
interface Sample {
  frameMs: number;
  longTasks: number;
  longTaskMs: number;
  commits: number;
  renderMs: number;
  recalcs: number;
  recalcMs: number;
  layouts: number;
  layoutMs: number;
  scriptMs: number;
  taskMs: number;
}

async function metrics(): Promise<Record<string, number>> {
  const { metrics } = await cdp.send("Performance.getMetrics");
  return Object.fromEntries(metrics.map((m: { name: string; value: number }) => [m.name, m.value]));
}

await evaluate(`(() => {
  window.__perfLong = []
  new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__perfLong.push(e.duration) }).observe({ type: 'longtask' })
})()`);

/** Runs `action` (page script that returns when the operation was issued) and measures until two frames after it. */
async function measure(action: string): Promise<Sample> {
  await evaluate(`(window.__perfLong = [], window.__perfReact.commits = 0, window.__perfReact.renderMs = 0)`);
  const before = await metrics();
  const frameMs = await evaluate(`(async () => {
    const t0 = performance.now()
    await (async () => { ${action} })()
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)))
    return performance.now() - t0
  })()`);
  await Bun.sleep(600);
  const after = await metrics();
  const page = await evaluate(`({ long: window.__perfLong, commits: window.__perfReact.commits, renderMs: window.__perfReact.renderMs })`);
  const d = (k: string) => (after[k]! - before[k]!) ;
  return {
    frameMs,
    longTasks: page.long.length,
    longTaskMs: page.long.reduce((a: number, b: number) => a + b, 0),
    commits: page.commits,
    renderMs: page.renderMs,
    recalcs: d("RecalcStyleCount"),
    recalcMs: d("RecalcStyleDuration") * 1000,
    layouts: d("LayoutCount"),
    layoutMs: d("LayoutDuration") * 1000,
    scriptMs: d("ScriptDuration") * 1000,
    taskMs: d("TaskDuration") * 1000,
  };
}

/** Which components rendered and mounted during `action`. */
async function census(action: string): Promise<{ rendered: Record<string, number>; mounted: Record<string, number> }> {
  await evaluate(`(window.__perfReact.census = true, window.__perfReact.rendered = {}, window.__perfReact.mounted = {})`);
  await evaluate(`(async () => { ${action}; await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0))) })()`);
  await Bun.sleep(600);
  const result = await evaluate(`({ rendered: window.__perfReact.rendered, mounted: window.__perfReact.mounted })`);
  await evaluate(`(window.__perfReact.census = false)`);
  return result;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
function summarize(samples: Sample[]): Record<string, number> {
  const keys = Object.keys(samples[0]!) as (keyof Sample)[];
  return Object.fromEntries(keys.map((k) => [k, Math.round(median(samples.map((s) => s[k])) * 10) / 10]));
}
const top = (counts: Record<string, number>, n = 14) =>
  Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([k, v]) => `${k}×${v}`)
    .join(" ");

/** The center of an element, in viewport pixels. */
async function centerOf(selector: string): Promise<{ x: number; y: number }> {
  return evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`);
}
async function mouse(type: string, x: number, y: number, buttons = 1): Promise<void> {
  await cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons, clickCount: 1 });
}

const results: Record<string, { median: Record<string, number>; rendered: string; mounted: string }> = {};
async function operation(name: string, rounds: { action: string; undo?: string }[], count = ROUNDS): Promise<void> {
  if (!wanted(name)) return;
  const samples: Sample[] = [];
  for (let i = 0; i < count; i++) {
    const round = rounds[i % rounds.length]!;
    samples.push(await measure(round.action));
    if (round.undo) {
      await evaluate(`(async () => { ${round.undo} })()`);
      await Bun.sleep(800);
    }
  }
  const round = rounds[0]!;
  const c = await census(round.action);
  if (round.undo) {
    await evaluate(`(async () => { ${round.undo} })()`);
    await Bun.sleep(800);
  }
  // Back where the rounds started, for the next operation.
  if (rounds[1] && !rounds[1].undo) {
    await evaluate(`(async () => { ${rounds[1].action} })()`);
    await Bun.sleep(800);
  }
  results[name] = { median: summarize(samples), rendered: top(c.rendered), mounted: top(c.mounted) };
  console.log(`\n## ${name}\n${JSON.stringify(results[name].median)}\nrendered: ${results[name].rendered}\nmounted: ${results[name].mounted}`);
}

const W = `${P}.layout.WINDOW_TABS`;
const chat = (key: string, i: number) => `seed-${key}-${i}`;
const tabSel = (id: string) => `[data-tab-pane="${g1}"] [data-tab-id="${id}"]`;
const hasTabIds = await evaluate(`Boolean(document.querySelector('[data-tab-id]'))`);

// Switch tab: within pane 1's storefront set.
await operation("switch tab", [
  { action: `${P}.model.activateTab(${W}, '${g1}', '${chat("storefront", 1)}')` },
  { action: `${P}.model.activateTab(${W}, '${g1}', '${chat("storefront", 0)}')` },
]);
// Switch the pane's set: storefront ↔ billing-api, as picking a thread of the other project in the sidebar does.
await operation("switch project set", [
  { action: `${P}.store.selectSession('${chat("billing-api", 0)}')` },
  { action: `${P}.store.selectSession('${chat("storefront", 0)}')` },
]);
// Focus another pane, as a press in it does.
await operation("focus pane", [{ action: `${P}.groups.focusGroup(${W}, '${g2}')` }, { action: `${P}.groups.focusGroup(${W}, '${g1}')` }]);
// Split: the chat in front of pane 1 goes to a new pane on its right; undone by moving it back.
const splitUndo = `const L = ${P}.layout.layoutFor(${W}); const g = Object.values(L.groups).find((x) => x.tabOrder.includes('${chat("storefront", 0)}')); ${P}.groups.moveTabTo(${W}, '${chat("storefront", 0)}', '${g1}', 0); ${P}.model.activateTab(${W}, '${g1}', '${chat("storefront", 0)}')`;
await operation("split", [{ action: `${P}.groups.splitTabTo(${W}, '${chat("storefront", 0)}', '${g1}', 'right')`, undo: splitUndo }], 3);
// Close a pane: a split made first (not measured), then closed; its chat reopened in pane 1.
await operation("close pane", [
  {
    action: `const L = ${P}.layout.layoutFor(${W}); const g = Object.values(L.groups).find((x) => x.tabOrder.includes('${chat("storefront", 2)}')); const session = ${P}.store.getState().sessions.find((x) => x.id === '${chat("storefront", 2)}'); ${P}.groups.closeGroup(${W}, g.id, [{ kind: 'chat', id: session.id, createdAt: session.createdAt, session }])`,
    undo: `${P}.groups.openChatAt(${W}, '${chat("storefront", 2)}', { kind: 'move', groupId: '${g1}' }); ${P}.model.activateTab(${W}, '${g1}', '${chat("storefront", 2)}'); await new Promise((r) => setTimeout(r, 400)); ${P}.groups.splitTabTo(${W}, '${chat("storefront", 2)}', '${g1}', 'right'); await new Promise((r) => setTimeout(r, 400)); ${P}.groups.focusGroup(${W}, '${g1}')`,
  },
], 3);

// Drag a tab to another pane with the mouse, and back.
async function dragTab(fromGroup: string, tabId: string, toGroup: string): Promise<Sample> {
  await evaluate(`document.querySelector('[data-tab-pane="${fromGroup}"] [data-tab-id="${tabId}"]').scrollIntoView({ block: 'nearest', inline: 'nearest' })`);
  const from = await centerOf(`[data-tab-pane="${fromGroup}"] [data-tab-id="${tabId}"]`);
  const to = await centerOf(`[data-tab-group-body-id="${toGroup}"]`);
  await evaluate(`(window.__perfLong = [], window.__perfReact.commits = 0, window.__perfReact.renderMs = 0)`);
  const before = await metrics();
  await mouse("mousePressed", from.x, from.y);
  for (let step = 1; step <= 12; step++) await mouse("mouseMoved", from.x + ((to.x - from.x) * step) / 12, from.y + ((to.y - from.y) * step) / 12);
  const t0 = await evaluate("performance.now()");
  await mouse("mouseReleased", to.x, to.y, 0);
  const frameMs = (await evaluate(`new Promise((r) => requestAnimationFrame(() => setTimeout(() => r(performance.now()), 0)))`)) - t0;
  await Bun.sleep(600);
  const after = await metrics();
  const page = await evaluate(`({ long: window.__perfLong, commits: window.__perfReact.commits, renderMs: window.__perfReact.renderMs })`);
  const d = (k: string) => after[k]! - before[k]!;
  return {
    frameMs,
    longTasks: page.long.length,
    longTaskMs: page.long.reduce((a: number, b: number) => a + b, 0),
    commits: page.commits,
    renderMs: page.renderMs,
    recalcs: d("RecalcStyleCount"),
    recalcMs: d("RecalcStyleDuration") * 1000,
    layouts: d("LayoutCount"),
    layoutMs: d("LayoutDuration") * 1000,
    scriptMs: d("ScriptDuration") * 1000,
    taskMs: d("TaskDuration") * 1000,
  };
}
if (hasTabIds && wanted("drag")) {
  // A chat of pane 1 that is not in front, as one picked up from its strip would be.
  const dragged: string = await evaluate(`document.querySelector('[data-tab-pane="${g1}"] [data-tab-kind="chat"]:not([data-tab-selected])').dataset.tabId`);
  const samples: Sample[] = [];
  for (let i = 0; i < ROUNDS; i++) {
    samples.push(await dragTab(g1, dragged, g2));
    await Bun.sleep(800);
    await dragTab(g2, dragged, g1);
    await Bun.sleep(800);
  }
  await evaluate(`(window.__perfReact.census = true, window.__perfReact.rendered = {}, window.__perfReact.mounted = {})`);
  await dragTab(g1, dragged, g2);
  const c = await evaluate(`({ rendered: window.__perfReact.rendered, mounted: window.__perfReact.mounted })`);
  await evaluate(`(window.__perfReact.census = false)`);
  await dragTab(g2, dragged, g1);
  await Bun.sleep(800);
  results["drag tab to another pane"] = { median: summarize(samples), rendered: top(c.rendered), mounted: top(c.mounted) };
  console.log(`\n## drag tab to another pane\n${JSON.stringify(results["drag tab to another pane"].median)}\nrendered: ${top(c.rendered)}\nmounted: ${top(c.mounted)}`);
} else console.log("no [data-tab-id] on tabs: drag skipped");

// Resize: drag the seam between the left and right halves across 40 steps, a frame each.
if (wanted("resize")) {
  const handle = await evaluate(`(() => { const h = [...document.querySelectorAll('[data-split-handle="horizontal"]')].sort((a, b) => b.parentElement.getBoundingClientRect().height - a.parentElement.getBoundingClientRect().height)[0]; h.setAttribute('data-perf-handle', ''); const r = h.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`);
  const samples: (Sample & { worstFrameMs: number })[] = [];
  for (let i = 0; i < ROUNDS; i++) {
    await evaluate(`(window.__perfLong = [], window.__perfReact.commits = 0, window.__perfReact.renderMs = 0, window.__perfFrames = [], window.__perfStop = false, (function loop(t) { window.__perfFrames.push(t); if (!window.__perfStop) requestAnimationFrame(loop) })(performance.now()))`);
    const before = await metrics();
    await mouse("mousePressed", handle.x, handle.y);
    for (let step = 1; step <= 40; step++) {
      await mouse("mouseMoved", handle.x - step * 6 * (i % 2 ? -1 : 1), handle.y);
      await evaluate(`new Promise((r) => requestAnimationFrame(r))`);
    }
    await mouse("mouseReleased", handle.x - 240 * (i % 2 ? -1 : 1), handle.y, 0);
    await evaluate(`new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)))`);
    await Bun.sleep(600);
    const after = await metrics();
    const page = await evaluate(`(window.__perfStop = true, { long: window.__perfLong, commits: window.__perfReact.commits, renderMs: window.__perfReact.renderMs, frames: window.__perfFrames })`);
    const gaps = (page.frames as number[]).slice(1).map((t, j) => t - page.frames[j]);
    const d = (k: string) => after[k]! - before[k]!;
    samples.push({
      frameMs: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : 0,
      worstFrameMs: Math.max(0, ...gaps),
      longTasks: page.long.length,
      longTaskMs: page.long.reduce((a: number, b: number) => a + b, 0),
      commits: page.commits,
      renderMs: page.renderMs,
      recalcs: d("RecalcStyleCount"),
      recalcMs: d("RecalcStyleDuration") * 1000,
      layouts: d("LayoutCount"),
      layoutMs: d("LayoutDuration") * 1000,
      scriptMs: d("ScriptDuration") * 1000,
      taskMs: d("TaskDuration") * 1000,
    });
    // The seam goes back where it was for the next round.
    handle.x = handle.x - 240 * (i % 2 ? -1 : 1);
  }
  results["resize drag (40 moves)"] = { median: summarize(samples), rendered: "", mounted: "" };
  console.log(`\n## resize drag (40 moves; frameMs = mean frame interval)\n${JSON.stringify(results["resize drag (40 moves)"].median)}`);
}

// Idle: nothing changes for five seconds.
if (wanted("idle")) {
  await Bun.sleep(1500);
  await evaluate(`(window.__perfLong = [], window.__perfReact.commits = 0, window.__perfReact.renderMs = 0)`);
  const before = await metrics();
  await Bun.sleep(5000);
  const after = await metrics();
  const page = await evaluate(`({ long: window.__perfLong, commits: window.__perfReact.commits })`);
  const d = (k: string) => after[k]! - before[k]!;
  const idle = {
    taskMsPerSec: Math.round((d("TaskDuration") * 1000) / 5),
    scriptMsPerSec: Math.round((d("ScriptDuration") * 1000) / 5),
    recalcsPerSec: Math.round(d("RecalcStyleCount") / 5),
    recalcMsPerSec: Math.round((d("RecalcStyleDuration") * 1000) / 5),
    layoutsPerSec: Math.round(d("LayoutCount") / 5),
    commits: page.commits,
    longTasks: page.long.length,
    glowing: await evaluate(`document.querySelectorAll('[data-waiting-glow]').length`),
    animations: await evaluate(`document.getAnimations().filter((a) => a.playState === 'running').length`),
  };
  results.idle = { median: idle, rendered: "", mounted: "" };
  console.log(`\n## idle (5 s)\n${JSON.stringify(idle)}`);
}

await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
if (out) await writeFile(out, JSON.stringify({ setup, results }, null, 2));
cdp.close();
