// Which screen ("view") the person is marking (docs/specs/dev-feedback-overlay.md): marks made on
// one view share a screenshot; moving to another screen, or opening a dialog, menu or popover,
// starts another. Nothing here touches the DOM until called, so tests can import `sameView`.

/** A coarse fingerprint of what is on screen: the app's topmost element at a grid of points, and the open layers. */
export interface ViewPrint {
  url: string;
  cells: number[];
  /** Open dialogs, menus, listboxes and popovers, by element. */
  layers: number[];
}

const COLUMNS = 8;
const ROWS = 6;
/** The share of grid points that must show the same element for two prints to be one view. */
const SAME_CELLS = 0.75;
const LAYERS = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper]';

const ids = new WeakMap<Element, number>();
let nextId = 1;
function idOf(element: Element): number {
  let id = ids.get(element);
  if (!id) {
    id = nextId++;
    ids.set(element, id);
  }
  return id;
}

/**
 * Lifts the body's `pointer-events: none` (set by an open Radix modal) until the returned function is
 * called; for as long as feedback mode is on, whose own layer takes every click anyway. The property
 * is inherited, so each change of it restyles every element of the page (a quarter of a second in a
 * window used all day): lifting it for each hit test alone froze the window behind an open dialog.
 */
export function keepPointerEvents(): () => void {
  document.body.setAttribute("data-feedback-mode", "");
  return () => document.body.removeAttribute("data-feedback-mode");
}

/**
 * Runs `test` with the body's `pointer-events: none` lifted, so `elementsFromPoint` sees everything
 * that is on screen. While `keepPointerEvents` holds it lifted there is nothing to do.
 */
export function withPointerEvents<T>(test: () => T): T {
  const body = document.body;
  const blocked = getComputedStyle(body).pointerEvents === "none";
  const inline = body.style.pointerEvents;
  if (blocked) body.style.pointerEvents = "auto";
  try {
    return test();
  } finally {
    if (blocked) body.style.pointerEvents = inline;
  }
}

/**
 * Runs `test` with the topmost element of the app at a point, the overlay's own skipped. The overlay
 * steps aside rather than being filtered out of `elementsFromPoint`, which collects everything under
 * the point and takes eight times as long: too much for what runs as often as this.
 */
function withTopElement<T>(host: Element | undefined, test: (at: (x: number, y: number) => Element | null) => T): T {
  host?.setAttribute("data-hit-test", "");
  try {
    return withPointerEvents(() => test((x, y) => document.elementFromPoint(x, y)));
  } finally {
    host?.removeAttribute("data-hit-test");
  }
}

export function viewPrint(host: Element): ViewPrint {
  const layers = [...document.querySelectorAll(LAYERS)].filter((layer) => !host.contains(layer) && onScreen(layer, host)).map(idOf).sort((a, b) => a - b);
  return withTopElement(host, (at) => {
    const cells: number[] = [];
    for (let row = 0; row < ROWS; row++) {
      for (let column = 0; column < COLUMNS; column++) {
        const x = ((column + 0.5) * innerWidth) / COLUMNS;
        const y = ((row + 0.5) * innerHeight) / ROWS;
        const element = at(x, y);
        cells.push(element ? idOf(element) : 0);
      }
    }
    return { url: location.href, cells, layers };
  });
}

/** Whether two prints are the same screen: same URL, same open layers, and mostly the same elements. */
export function sameView(a: ViewPrint, b: ViewPrint): boolean {
  if (a.url !== b.url || a.cells.length !== b.cells.length || a.layers.join() !== b.layers.join()) return false;
  const same = a.cells.filter((cell, index) => cell === b.cells[index]).length;
  return same >= a.cells.length * SAME_CELLS;
}

/**
 * Whether an element can be seen: on the page, inside the viewport, not hidden, and not covered by
 * another screen (a page the app shows over it keeps it in the DOM). A hover-only button counts.
 */
export function onScreen(element: Element, host?: Element): boolean {
  if (!element.isConnected) return false;
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) return false;
  if (typeof element.checkVisibility === "function" && !element.checkVisibility({ visibilityProperty: true })) return false;
  const left = Math.max(rect.left, 0);
  const right = Math.min(rect.right, innerWidth);
  const top = Math.max(rect.top, 0);
  const bottom = Math.min(rect.bottom, innerHeight);
  const points: Array<[number, number]> = [
    [(left + right) / 2, (top + bottom) / 2],
    [left + (right - left) * 0.2, top + (bottom - top) * 0.2],
    [left + (right - left) * 0.8, top + (bottom - top) * 0.2],
    [left + (right - left) * 0.2, top + (bottom - top) * 0.8],
    [left + (right - left) * 0.8, top + (bottom - top) * 0.8],
  ];
  return withTopElement(host, (at) =>
    points.some(([x, y]) => {
      const hit = at(x, y);
      // An element with pointer-events: none of its own is skipped by the hit test, which then lands on its parent.
      return !!hit && hit !== document.body && hit !== document.documentElement && (element.contains(hit) || hit.contains(element));
    }),
  );
}
