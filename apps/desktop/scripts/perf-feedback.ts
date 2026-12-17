// Measures the feedback tool in a preview as heavy as a long-used window: how long the main thread
// is blocked at each moment (the mode turned on, the pointer moving, a pin, a drawing, the page left
// alone with marks on it, the marks handed over) and by what; and for a pin, how soon what is typed into
// its comment shows, and whether the box keeps the focus and an input method's composition meanwhile.
//   bun scripts/preview.ts start <slot> --profile --seed --heavy
//   bun scripts/perf-feedback.ts <slot> --layout         once: four panes with long chats, an editor, terminals
//   bun scripts/perf-feedback.ts <slot> [out.json] [--dialog] [--trace <dir>] [--shots <dir>] [--native] [--slow <ms>] [--size WxH@dpr|window]
// --dialog marks with a modal dialog (Quick open) open. --trace writes a DevTools
// trace per moment (and slows every one), --shots the window with its marks and the pictures they got. --native answers the Tauri capture command over the
// DevTools protocol, as the installed app's web view does, so the installed app's path is measured;
// --slow makes that answer late. --size window leaves the size as it is, for a real web view on a real screen. Nothing leaves the preview: the issue composer is opened, never sent.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const slot = Number(process.argv[2]);
if (!(slot >= 1 && slot <= 9)) {
  console.error("usage: bun scripts/perf-feedback.ts <slot 1-9> [out.json] [--trace <dir>] [--native] [--slow <ms>] [--size WxH@dpr|window]");
  process.exit(2);
}
const args = process.argv.slice(3);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const out = args[0]?.endsWith(".json") ? args[0] : undefined;
const traceDir = option("--trace");
const shotsDir = option("--shots");
const native = args.includes("--native");
const slow = Number(option("--slow") ?? 0);
let [, width = 1920, height = 1080, dpr = 1.5] = (/^(\d+)x(\d+)@([\d.]+)$/.exec(option("--size") ?? "") ?? []).map(Number);
/** A moment that has not settled by then counts as a hang. */
const GIVE_UP = Number(option("--give-up") ?? 120) * 1000;
const QUIET = 1500;

const targets: { type: string; url: string; webSocketDebuggerUrl: string }[] = await (await fetch(`http://127.0.0.1:${9300 + slot}/json`)).json();
const page = targets.find((t) => t.type === "page" && /^https?:/.test(t.url));
if (!page) throw new Error("no page");
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve) => (socket.onopen = resolve));
let next = 1;
const pending = new Map<number, (msg: any) => void>();
let traced: any[] = [];
let traceDone: () => void = () => {};
const send = (method: string, params: object = {}) =>
  new Promise<any>((resolve, reject) => {
    const id = next++;
    pending.set(id, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)));
    socket.send(JSON.stringify({ id, method, params }));
  });
socket.onmessage = (event) => {
  const msg = JSON.parse(String(event.data));
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)!(msg);
    pending.delete(msg.id);
  } else if (msg.method === "Tracing.dataCollected") traced.push(...msg.params.value);
  else if (msg.method === "Tracing.tracingComplete") traceDone();
  else if (msg.method === "Runtime.bindingCalled" && msg.params.name === "__nativeCapture") void answerCapture(msg.params.payload);
};
async function evaluate(expression: string): Promise<any> {
  const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}

/** The web view's own picture of the page, which is what the Tauri command returns. */
async function answerCapture(id: string): Promise<void> {
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  if (slow) await Bun.sleep(slow);
  await evaluate(`window.__nativeAnswers[${JSON.stringify(id)}](${JSON.stringify(data)})`);
}

await send("Runtime.enable");
if (option("--size") === "window") [width, height, dpr] = await evaluate("[innerWidth, innerHeight, devicePixelRatio]");
else await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: dpr, mobile: false });
if (native) {
  await send("Runtime.addBinding", { name: "__nativeCapture" });
  await evaluate(`(() => {
    window.__nativeAnswers = {}
    window.isTauri = true
    let n = 0
    window.__TAURI_INTERNALS__ = { invoke: (command) => {
      if (command !== 'capture_webview') return Promise.reject(new Error('not in a preview: ' + command))
      return new Promise((resolve) => {
        const id = String(++n)
        window.__nativeAnswers[id] = (data) => { delete window.__nativeAnswers[id]; resolve(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer) }
        window.__nativeCapture(id)
      })
    } }
  })()`);
}
if (args.includes("--layout")) {
  console.log("layout", await evaluate(`(async () => {
    const { store, layout, groups, model, settings } = window.__zomfyPerf
    const W = 'window'
    settings.setSetting('tourDone', true)
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const focused = () => layout.layoutFor(W).focusedGroupId
    for (const id of Object.keys(layout.getTabLayoutState().open)) layout.hideChats([id])
    for (const g of layout.leafGroupIds(layout.layoutFor(W).root).slice(1)) layout.closeGroupLayout(W, g)
    const chat = (key, i) => 'seed-' + key + '-' + i
    groups.openChatAt(W, chat('storefront', 0), { kind: 'move', groupId: focused() })
    const open = [focused()]
    for (const [key, from, side] of [['docs-site', 0, 'right'], ['mobile-app', 1, 'down'], ['search-service', 0, 'down']]) {
      groups.openChatAt(W, chat(key, 0), { kind: 'split', groupId: open[from], side, mode: 'auto' })
      open.push(focused())
      await wait(1500)
    }
    // Every pane's recent tabs stay mounted behind its front one, as after a day's use.
    for (const [i, key] of ['storefront', 'docs-site', 'mobile-app', 'search-service'].entries()) {
      groups.focusGroup(W, open[i])
      for (const n of [1, 2]) {
        groups.openChatAt(W, chat(key, n), { kind: 'move', groupId: open[i] })
        model.activateTab(W, open[i], chat(key, n))
        await wait(1500)
      }
      if (i < 3) {
        await model.newTerminalTab('seed-workspace-' + key)
        await wait(800)
        groups.openFilesAt(W, 'seed-workspace-' + key, ['src/routes.ts'], { kind: 'move', groupId: open[i] })
        await wait(1500)
      }
      // In front: a long chat, an editor, a terminal, a long chat.
      const tabs = layout.layoutFor(W).groups[open[i]].tabOrder
      const terminal = Object.values(store.getState().hosts).flatMap((h) => h.terminals ?? []).find((t) => tabs.includes(t.id))?.id
      const front = i === 1 ? store.getState().editorTabs.find((t) => tabs.includes(t.id))?.id : i === 2 ? terminal : null
      model.activateTab(W, open[i], front ?? chat(key, 0))
      await wait(1500)
    }
    return open.map((g) => layout.layoutFor(W).groups[g]?.tabOrder)
  })()`));
  // Long transcripts add their older rows and colour their code for a while after they mount.
  for (let last = -1, nodes = 0; nodes !== last; ) {
    last = nodes;
    await Bun.sleep(6000);
    nodes = await evaluate("document.getElementsByTagName('*').length");
    console.log("nodes", nodes);
  }
  const { data } = await send("Page.captureScreenshot", { format: "png" });
  if (out) await writeFile(out.replace(/json$/, "png"), Buffer.from(data, "base64"));
  process.exit(0);
}
await evaluate(`(() => {
  if (window.__feedbackLong) return
  window.__feedbackLong = []
  new PerformanceObserver((list) => { for (const e of list.getEntries()) window.__feedbackLong.push({ at: e.startTime, ms: e.duration }) }).observe({ type: 'longtask' })
  const dev = window.__zomfyPerf
  if (dev) dev.settings.setSetting('developerTools', true)
})()`);
await Bun.sleep(2500);
const dialogs = () => evaluate("document.querySelectorAll('[role=dialog]').length") as Promise<number>;
if (await dialogs()) throw new Error("a dialog is open already: reload the preview");

interface Moment {
  /** Main-thread time over the tasks longer than 50 ms, the longest of them, and how many there were. */
  blockedMs: number;
  longestMs: number;
  longTasks: number;
  /** From the action to the end of the last long task. */
  settledMs: number;
  /** Everything the main thread did. */
  taskMs: number;
  recovered: boolean;
}
const results: Record<string, Moment & { by?: string[] }> = {};
const taskMs = async (): Promise<number> => (await send("Performance.getMetrics")).metrics.find((m: { name: string }) => m.name === "TaskDuration").value * 1000;
await send("Performance.enable");

async function moment(name: string, action: () => Promise<void>, watch = QUIET): Promise<void> {
  if (traceDir) {
    traced = [];
    await send("Tracing.start", { categories: "devtools.timeline,blink.user_timing,disabled-by-default-v8.cpu_profiler,v8.execute", transferMode: "ReportEvents" });
  }
  const before = await taskMs();
  const start: number = await evaluate("(window.__feedbackLong = [], performance.now())");
  const began = Date.now();
  await action();
  let recovered = false;
  while (Date.now() - began < GIVE_UP) {
    const quiet = await Promise.race([
      evaluate("performance.now() - Math.max(0, ...window.__feedbackLong.map((t) => t.at + t.ms))"),
      Bun.sleep(GIVE_UP - (Date.now() - began)).then(() => -1),
    ]);
    if (quiet < 0) break;
    if (quiet >= QUIET && Date.now() - began >= watch) {
      recovered = true;
      break;
    }
    await Bun.sleep(200);
  }
  if (!recovered) {
    results[name] = { blockedMs: GIVE_UP, longestMs: GIVE_UP, longTasks: 0, settledMs: GIVE_UP, taskMs: GIVE_UP, recovered };
    console.log(name, results[name]);
    // The page answers nothing any more, and may go on taking memory: stop the preview.
    console.error(`the page has not answered for ${GIVE_UP / 1000} s; stop the preview: bun scripts/preview.ts stop ${slot}`);
    if (out) await writeFile(out, JSON.stringify({ width, height, dpr, native, results }, null, 2));
    process.exit(1);
  }
  const long: { at: number; ms: number }[] = await evaluate("window.__feedbackLong");
  const after = await taskMs();
  const round = (n: number) => Math.round(n);
  results[name] = {
    blockedMs: round(long.reduce((sum, t) => sum + t.ms, 0)),
    longestMs: round(Math.max(0, ...long.map((t) => t.ms))),
    longTasks: long.length,
    settledMs: round(Math.max(0, ...long.map((t) => t.at + t.ms - start))),
    taskMs: round(after - before),
    recovered,
  };
  if (traceDir) {
    const done = new Promise<void>((resolve) => (traceDone = resolve));
    await send("Tracing.end");
    await done;
    await mkdir(traceDir, { recursive: true });
    await writeFile(join(traceDir, `${name.replace(/\W+/g, "-")}.json`), JSON.stringify({ traceEvents: traced }));
    results[name].by = spentBy(traced);
  }
  console.log(name, results[name]);
}

/** Where the page's main thread spent its time: self time per function from the trace's CPU profile. */
function spentBy(events: any[]): string[] {
  const thread = events.filter((e) => e.name === "RunTask" || e.name === "FunctionCall").reduce((m, e) => m.set(`${e.pid}:${e.tid}`, (m.get(`${e.pid}:${e.tid}`) ?? 0) + (e.dur ?? 0)), new Map<string, number>());
  const [pid] = [...thread].sort((a, b) => b[1] - a[1])[0]?.[0].split(":") ?? [];
  const self = new Map<string, number>();
  const nodes = new Map<string, string>();
  for (const e of events.filter((e) => e.name === "ProfileChunk" && String(e.pid) === pid)) {
    const data = e.args.data;
    for (const n of data.cpuProfile?.nodes ?? []) {
      const c = n.callFrame;
      nodes.set(`${e.id}:${n.id}`, `${c.functionName || "(anonymous)"} ${(c.url ?? "").split("/").pop()}:${c.lineNumber ?? ""}`);
    }
    (data.cpuProfile?.samples ?? []).forEach((id: number, i: number) => {
      const name = nodes.get(`${e.id}:${id}`) ?? "?";
      self.set(name, (self.get(name) ?? 0) + (data.timeDeltas?.[i] ?? 0) / 1000);
    });
  }
  return [...self]
    .filter(([name]) => !/^\((idle|program|root)\)/.test(name))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([name, ms]) => `${Math.round(ms)} ms ${name}`);
}

const mouse = (type: string, x: number, y: number, buttons = 0) => send("Input.dispatchMouseEvent", { type, x, y, button: buttons || type === "mouseReleased" ? "left" : "none", buttons, clickCount: type === "mouseMoved" ? 0 : 1 });
const click = async (x: number, y: number) => {
  await mouse("mousePressed", x, y, 1);
  await mouse("mouseReleased", x, y);
};
const key = async (name: string, code: string, vk: number, modifiers = 0) => {
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: name, code, windowsVirtualKeyCode: vk, modifiers });
};
/** A toolbar button by its place (labels are in the app's language): toggle, select, pen, arrow, rectangle, clear, then Send (dev builds) and Issues. */
const press = (index: number) => evaluate(`document.querySelectorAll('.zf-toolbar .zf-tool')[${index}].click()`);
const at = (fx: number, fy: number): [number, number] => [Math.round(width * fx), Math.round(height * fy)];

if (args.includes("--dialog")) {
  await key("p", "KeyP", 80, 2);
  await Bun.sleep(1500);
  if ((await evaluate("getComputedStyle(document.body).pointerEvents")) !== "none") throw new Error("the dialog did not open");
}
console.log("window", await evaluate("({ nodes: document.getElementsByTagName('*').length, size: innerWidth + 'x' + innerHeight + '@' + devicePixelRatio, canvases: document.querySelectorAll('canvas').length, images: document.images.length })"));
await moment("turn on", () => key(">", "Period", 190, 10));
if (!(await evaluate("Boolean(document.querySelector('.zf-frame'))"))) throw new Error("feedback mode did not turn on");
await moment("move the pointer", async () => {
  for (let i = 0; i < 120; i++) await mouse("mouseMoved", ...at(0.05 + (0.9 * i) / 120, 0.15 + 0.7 * ((i % 24) / 24)));
});
// The tool stays as it was last picked: select.
await press(1);
// What the person sees after a click on an element: the comment box, and their text in it.
await evaluate(`(() => {
  const log = window.__typing = { clicked: 0, focused: 0, typed: 0, shown: 0, events: [] }
  const box = () => document.querySelector('.zf-comment textarea')
  addEventListener('pointerdown', () => Object.assign(log, { clicked: performance.now(), focused: 0, typed: 0, shown: 0, events: [] }), true)
  for (const type of ['focusin', 'focusout', 'compositionstart', 'compositionend']) addEventListener(type, (event) => {
    if (!event.target.closest?.('.zf-comment')) return
    log.events.push(type)
    if (type === 'focusin') log.focused ||= performance.now()
  }, true)
  const watch = () => {
    const now = performance.now()
    const area = box()
    if (log.clicked && area?.value) {
      log.typed ||= now
      if (!log.shown && getComputedStyle(area.closest('.zf-comment')).opacity === '1') setTimeout(() => (log.shown ||= performance.now()))
    }
    requestAnimationFrame(watch)
  }
  watch()
})()`);
/** Clicks, then types a letter every 60 ms as from a keyboard, or composes with an input method. */
async function pinAndWrite(x: number, y: number, ime: boolean): Promise<void> {
  await Promise.race([click(x, y), Bun.sleep(GIVE_UP)]);
  const steps = ime ? ["ｋ", "こ", "この", "このｇ", "このぎ", "このぎょ", "この行", "この行が"] : [..."This row is"];
  for (const step of steps) {
    await Bun.sleep(60);
    if (ime) void send("Input.imeSetComposition", { text: step, selectionStart: step.length, selectionEnd: step.length });
    else void send("Input.dispatchKeyEvent", { type: "keyDown", key: step, text: step });
  }
  if (ime) void send("Input.insertText", { text: "この行が" });
}
const typing = async (name: string) => {
  const log = await evaluate("(() => { const l = window.__typing; const r = (t) => t && Math.round(t - l.clicked); return { focusedMs: r(l.focused), firstCharacterShownMs: r(l.shown), text: document.querySelector('.zf-comment textarea')?.value, hasFocus: document.activeElement === document.querySelector('.zf-comment textarea'), events: l.events.join(' ') } })()");
  console.log(name, log);
  Object.assign(results[name]!, log);
};
await moment("pin 1", () => pinAndWrite(...at(0.35, 0.3), false));
await typing("pin 1");
if (args.includes("--only-pin")) {
  if (out) await writeFile(out, JSON.stringify({ width, height, dpr, native, results }, null, 2));
  process.exit(0);
}
await moment("pin 2, with an input method", () => pinAndWrite(...at(0.7, 0.3), true));
await typing("pin 2, with an input method");
await moment("draw", async () => {
  await press(4);
  const [x, y] = at(0.3, 0.6);
  await mouse("mousePressed", x, y, 1);
  for (let i = 1; i <= 20; i++) await mouse("mouseMoved", x + i * 10, y + i * 5, 1);
  await mouse("mouseReleased", x + 200, y + 100);
});
await moment("idle with marks, 5 s", async () => {}, 5000);
if (shotsDir) await mkdir(shotsDir, { recursive: true });
const shot = async (name: string) => shotsDir && writeFile(join(shotsDir, name), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
await shot("marks.png");
const dev = (await evaluate("document.querySelectorAll('.zf-toolbar .zf-tool').length")) === 8;
// With no chat to report to, Send copies the summary: not over what the person has on the clipboard.
if (dev) await evaluate("void (navigator.clipboard.writeText = async () => {})");
await moment(dev ? "send": "open the issue composer", () => press(6), 4000);
await Bun.sleep(1000);
await shot("after.png");
// The pictures the marks got, as the issue composer shows them, the last mark's as the whole view.
await evaluate("void [...document.querySelectorAll('[role=dialog] .lucide-maximize-2, [role=dialog] .lucide-maximize2')].pop()?.closest('button').click()");
await Bun.sleep(500);
const images: string[] = await evaluate("[...new Set([...document.querySelectorAll('[role=dialog] img')].map((i) => i.src).filter((s) => s.startsWith('data:image/png')))]");
console.log("images", images.length, "KB each:", images.map((image) => Math.round(image.length / 1400)).join(", "));
if (shotsDir) for (const [i, image] of images.entries()) await writeFile(join(shotsDir, `image-${i + 1}.png`), Buffer.from(image.slice(image.indexOf(",") + 1), "base64"));
// Leaves the window as it was: the composer closed, the marks cleared, the mode off.
if (!dev) {
  for (let i = 0; i < 3 && (await dialogs()); i++) {
    await key("Escape", "Escape", 27);
    await Bun.sleep(800);
  }
  await key(">", "Period", 190, 10);
  await Bun.sleep(500);
  await press(5);
  await key(">", "Period", 190, 10);
}
if (out) await writeFile(out, JSON.stringify({ width, height, dpr, native, results }, null, 2));
socket.close();
process.exit(0);
