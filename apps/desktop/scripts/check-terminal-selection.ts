// Checks selecting text in a terminal with real mouse events, in a dev-server preview:
//   bun scripts/preview.ts start <slot>
//   bun scripts/check-terminal-selection.ts <slot> <folder id>     the playground's folderId, which start prints
// It opens a terminal there, drags over known text and compares what was selected, and where the
// highlight and the glyphs are, with the cells the pointer passed over. Exits 1 when a case fails.
const slot = Number(process.argv[2]);
const folderId = process.argv[3];
if (!(slot >= 1 && slot <= 9) || !folderId) {
  console.error("usage: bun scripts/check-terminal-selection.ts <slot 1-9> <folder id>");
  process.exit(2);
}
const CDP = `http://127.0.0.1:${9300 + slot}`;
const APP = `http://localhost:${1430 + slot}/`;
const CTRL = 2;
const SHIFT = 8;
const NL = "\r\n";
const ESC = "\x1b";

type Page = { id: string; type: string; url: string; webSocketDebuggerUrl: string };
const pages = async (): Promise<Page[]> => ((await (await fetch(`${CDP}/json`)).json()) as Page[]).filter((p) => p.type === "page" && /^https?:/.test(p.url));
const app = (await pages()).find((p) => p.url.startsWith(APP));
if (!app) throw new Error(`no preview page on ${CDP}`);
const socket = new WebSocket(app.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.onopen = resolve;
  socket.onerror = reject;
});
let nextId = 1;
const pending = new Map<number, (msg: any) => void>();
socket.onmessage = (event) => {
  const msg = JSON.parse(String(event.data));
  pending.get(msg.id)?.(msg);
  pending.delete(msg.id);
};
const send = (method: string, params: object = {}) =>
  new Promise<any>((resolve, reject) => {
    const id = nextId++;
    pending.set(id, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)));
    socket.send(JSON.stringify({ id, method, params }));
  });
const evaluate = async (expression: string): Promise<any> => {
  const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
};

const id: string = await evaluate(`__harness.createTerminal(${JSON.stringify(folderId)})`);
await Bun.sleep(3000);
// The terminal's xterm, read from the refs of the React component that shows it.
await evaluate(`(() => {
  const el = document.querySelector('[data-terminal-id="${id}"]')
  for (let f = el[Object.keys(el).find((k) => k.startsWith('__reactFiber$'))]; f; f = f.return)
    for (let h = f.memoizedState; h && typeof h === 'object' && 'next' in h; h = h.next)
      if (typeof h.memoizedState?.current?.getSelection === 'function') return void (window.__xterm = h.memoizedState.current)
  throw new Error('no xterm')
})()`);
const write = (data: string) => evaluate(`new Promise((r) => __xterm.write(${JSON.stringify(data)}, () => requestAnimationFrame(() => requestAnimationFrame(r))))`);
/** A cleared screen with these lines and no cursor. */
const show = (...lines: string[]) => write(`${ESC}c${ESC}[?25l${lines.join(NL)}`);
const selection = (): Promise<string> => evaluate("__xterm.getSelection()");
const screen = (): Promise<{ left: number; top: number; w: number; h: number; cols: number }> =>
  evaluate(`(() => { const r = __xterm.element.querySelector('.xterm-screen').getBoundingClientRect(); return { left: r.left, top: r.top, w: r.width / __xterm.cols, h: r.height / __xterm.rows, cols: __xterm.cols } })()`);
/** A point in the middle of a row, at a column (a little past a cell's start: 5.2). */
const point = async (col: number, row: number): Promise<[number, number]> => {
  const s = await screen();
  return [s.left + col * s.w, s.top + (row + 0.5) * s.h];
};
const mouse = (type: string, [x, y]: [number, number], more: object = {}) => send("Input.dispatchMouseEvent", { type, x, y, ...more });
async function drag(from: [number, number], to: [number, number], modifiers = 0, midway?: () => Promise<unknown>): Promise<void> {
  await mouse("mouseMoved", from, { modifiers });
  await Bun.sleep(400); // links under the pointer are looked up as it rests
  await mouse("mousePressed", from, { button: "left", buttons: 1, clickCount: 1, modifiers });
  for (let i = 1; i <= 8; i++) {
    await mouse("mouseMoved", [from[0] + ((to[0] - from[0]) * i) / 8, from[1] + ((to[1] - from[1]) * i) / 8], { button: "left", buttons: 1, modifiers });
    if (i === 4) await midway?.();
  }
  await mouse("mouseReleased", to, { button: "left", clickCount: 1, modifiers });
  await Bun.sleep(100);
}
const dragCells = async (a: [number, number], b: [number, number], modifiers = 0, midway?: () => Promise<unknown>) => drag(await point(...a), await point(...b), modifiers, midway);

let failed = 0;
function check(name: string, got: unknown, want: unknown): void {
  const ok = Bun.deepEquals(got, want);
  if (!ok) failed++;
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${ok ? "" : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
}

// Glyphs on their cells to the end of the line, and the highlight on both.
const { cols } = await screen();
const digits = "0123456789".repeat(40).slice(0, cols);
await show(digits, digits);
const last = cols - 12;
await dragCells([last + 0.2, 1], [last + 8.2, 1]);
check("a drag near the end of a line", await selection(), digits.slice(last, last + 8));
const drawn = await evaluate(`(() => {
  const screen = __xterm.element.querySelector('.xterm-screen').getBoundingClientRect()
  const cell = screen.width / __xterm.cols
  const range = document.createRange()
  range.selectNodeContents(__xterm.element.querySelector('.xterm-rows > div'))
  const mark = __xterm.element.querySelector('.xterm-selection > div').getBoundingClientRect()
  return { drift: range.getBoundingClientRect().width / cell - ${cols}, from: (mark.left - screen.left) / cell, to: (mark.right - screen.left) / cell }
})()`);
check("its highlight", [Math.round(drawn.from), Math.round(drawn.to)], [last, last + 8]);
// xterm rounds its glyph widths to 1/32 px, which adds up to half a cell on the longest lines.
check(`the line's glyphs end at its last cell (off by ${drawn.drift.toFixed(2)})`, Math.abs(drawn.drift) < 0.6, true);

await show("first line", "日本語 x😀y end");
{
  const s = await screen();
  const [, y] = await point(0, 0);
  await drag([s.left - 6, y], [s.left + 5.2 * s.w, y]);
  check("a drag from beside the first column", await selection(), "first");
}
await dragCells([0.2, 1], [6.2, 1]);
check("Japanese", await selection(), "日本語");
await dragCells([8.2, 1], [10.2, 1]);
check("an emoji", await selection(), "😀");

// Links (docs/specs/terminal-links.md): a click opens one, a double click and a drag are about the text.
await show("https://example.com/a/b/c end");
const opened = async () => {
  await Bun.sleep(700); // a plain click waits for a second press before it opens
  const extra = (await pages()).filter((p) => !p.url.startsWith(APP));
  for (const p of extra) await fetch(`${CDP}/json/close/${p.id}`);
  if (extra.length) await send("Page.bringToFront");
  return extra.length;
};
await dragCells([8.2, 0], [19.2, 0]);
check("a drag over a URL", [await selection(), await opened()], ["example.com", 0]);
await Bun.sleep(600);
await dragCells([8.5, 0], [8.5, 0]);
check("a click on a URL", await opened(), 1);
await Bun.sleep(600);
for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, await point(8.5, 0), { button: "left", clickCount });
check("a double click on a URL", [await selection(), await opened()], ["https://example.com/a/b/c", 0]);
const cursor = async (modifiers: number) => {
  await mouse("mouseMoved", await point(9 + modifiers / 10, 0), { modifiers });
  return await evaluate("getComputedStyle(__xterm.element.querySelector('.xterm-screen')).cursor");
};
await evaluate("__xterm.clearSelection()");
await mouse("mouseMoved", await point(9, 0));
await Bun.sleep(400);
check("the cursor over a URL: alone, with Ctrl, with Shift", [await cursor(0), await cursor(CTRL), await cursor(SHIFT)], ["pointer", "pointer", "pointer"]);
await Bun.sleep(600);
await dragCells([8.5, 0], [8.5, 0], SHIFT);
check("Shift+click on a URL", await opened(), 1);
const browserTabs = () => evaluate("document.querySelectorAll('[role=tab]').length") as Promise<number>;
const tabs = await browserTabs();
await Bun.sleep(600);
await dragCells([8.5, 0], [8.5, 0], CTRL);
check("Ctrl+click on a URL: a tab in the app, none in the browser", [await opened(), (await browserTabs()) - tabs], [0, 1]);
for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "w", code: "KeyW", windowsVirtualKeyCode: 87, modifiers: CTRL });
await Bun.sleep(500);

// A program that takes every mouse event and sends its modes again.
const MOUSE_ON = `${ESC}[?1000h${ESC}[?1002h${ESC}[?1003h${ESC}[?1006h`;
await show("row0 abcdefghij", "row1 abcdefghij");
await write(MOUSE_ON);
await dragCells([5.2, 1], [15.2, 1], SHIFT, () => write(MOUSE_ON));
check("Shift+drag in a program with the mouse", await selection(), "abcdefghij");
await mouse("mouseMoved", await point(30, 8));
await mouse("mouseMoved", await point(34, 9));
check("  after moving away", await selection(), "abcdefghij");
await mouse("mousePressed", await point(34, 9), { button: "right", buttons: 2, clickCount: 1, modifiers: SHIFT });
await mouse("mouseReleased", await point(34, 9), { button: "right", clickCount: 1, modifiers: SHIFT });
await Bun.sleep(300);
check("  after a right-click for the menu", await selection(), "abcdefghij");
for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await Bun.sleep(300);
check("  the menu gives the keys back", await evaluate("document.activeElement.className"), "xterm-helper-textarea");

// Without a key, a click on a link is the program's.
await show("https://example.com/a/b/c end");
await write(MOUSE_ON);
await dragCells([8.5, 0], [8.5, 0]);
check("a click on a URL in a program with the mouse, and its cursor", [await opened(), (await cursor(0)) === "pointer"], [0, false]);

// A path opens in the editor.
if (await evaluate(`__harness.harnessRequest('_harness/terminals/resolvePaths', { terminalId: ${JSON.stringify(id)}, paths: ['README.md'] }).then((r) => Boolean(r[0]))`)) {
  await show("see README.md for more");
  const before = await browserTabs();
  await Bun.sleep(600);
  for (const clickCount of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, await point(6.5, 0), { button: "left", clickCount });
  await Bun.sleep(700);
  check("a double click on a path", [await selection(), (await browserTabs()) - before], ["README.md", 0]);
  await Bun.sleep(600);
  await dragCells([6.5, 0], [6.5, 0]);
  await Bun.sleep(700);
  check("a click on a path: a tab in the app", (await browserTabs()) - before, 1);
  for (const type of ["rawKeyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "w", code: "KeyW", windowsVirtualKeyCode: 87, modifiers: CTRL });
  await Bun.sleep(500);
}

// Resizes: the selection stays on its text. Drawn anew for each, as the shell repaints its own screen after one.
for (const [name, width, height] of [["fewer rows", 1440, 700], ["fewer columns", 1100, 700]] as const) {
  await Bun.sleep(1500); // the shell is done repainting after the resize before
  await show(digits.slice(0, cols - 4), "keep me", "other text");
  await dragCells([0.2, 1], [7.2, 1]);
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
  check(`a resize to ${name}`, await selection(), "keep me");
}
await send("Emulation.clearDeviceMetricsOverride");

await evaluate(`__harness.harnessRequest('_harness/terminals/close', { terminalId: ${JSON.stringify(id)} })`);
socket.close();
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
