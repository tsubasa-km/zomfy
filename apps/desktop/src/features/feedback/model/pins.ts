import type { FeedbackBox, FeedbackFrame, FeedbackPin, FeedbackSource } from '@zomfy/protocol'
import type { ElementMark } from './feedback-store'

// What a pin says about its element. A dev build knows the React component that rendered it and its
// source `file:line`; a production build does not (minified names, no debug stacks), so a pin there
// keeps its selector, text, box and styles only (docs/specs/feedback-to-issues.md).

/** Whether this build knows components and sources. */
export const DEV_BUILD = import.meta.env.DEV

export const boxOf = (element: Element): FeedbackBox => {
  const rect = element.getBoundingClientRect()
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
}

const sourceOf = (file: string | null | undefined, line?: number | null, column?: number | null): FeedbackSource | null =>
  file ? { file, line: line ?? null, column: column ?? null } : null

interface FiberLike {
  type?: unknown
  return?: FiberLike | null
  _debugStack?: { stack?: string } | null
}

/** React keeps the fiber on the DOM node; its parents lead to the components that rendered it. */
function fiberOf(element: Element): FiberLike | undefined {
  const key = Object.keys(element).find((name) => name.startsWith('__reactFiber$'))
  return key ? (element as unknown as Record<string, FiberLike | undefined>)[key] : undefined
}

/**
 * The module paths behind the element's owner stack, keyed by `<file name>:<line>:<column>` as
 * they appear in the served code. Vite's source maps name a source by its file name alone, so
 * react-grab's frames say `ChatList.tsx`; React's own `_debugStack` still has the module's URL.
 */
export function modulePaths(element: Element): Map<string, string> {
  const paths = new Map<string, string>()
  if (!DEV_BUILD) return paths
  for (let fiber = fiberOf(element); fiber; fiber = fiber.return ?? undefined) {
    for (const match of (fiber._debugStack?.stack ?? '').matchAll(/(https?:\/\/[^\s()]+?):(\d+):(\d+)/g)) {
      const path = match[1]!.replace(/^https?:\/\/[^/]+/, '').replace(/[?#].*$/, '')
      const name = path.slice(path.lastIndexOf('/') + 1)
      paths.set(`${name}:${match[2]}:${match[3]}`, path)
      if (!paths.has(name)) paths.set(name, path)
      else if (paths.get(name) !== path) paths.set(name, '')
    }
  }
  return paths
}

/** A frame's file with its directory, when react-grab gave the file name alone. */
function framePath(frame: { fileName?: string; source?: string }, paths: Map<string, string>): string | undefined {
  const file = frame.fileName
  if (!file || file.includes('/')) return file
  const at = /\(([^()]+):(\d+):(\d+)\)\s*$/.exec(frame.source ?? '')
  return (at && paths.get(`${at[1]}:${at[2]}:${at[3]}`)) || paths.get(file) || file
}

/** The nearest component that rendered the element; null in a production build, whose names are minified. */
export function componentName(element: Element): string | null {
  if (!DEV_BUILD) return null
  let fiber = fiberOf(element)
  while (fiber) {
    const type = fiber.type as { displayName?: string; name?: string } | string | undefined
    if (typeof type === 'function' || (type && typeof type === 'object')) {
      const name = (type as { displayName?: string; name?: string }).displayName ?? (type as { name?: string }).name
      if (name) return name
    }
    fiber = fiber.return ?? undefined
  }
  return null
}

/** Everything the bundle says about a pin; `shot` is where its view's shot and crop are. */
export async function describePin(mark: ElementMark, shot: Pick<FeedbackPin, 'view' | 'onOverview' | 'crop'>): Promise<FeedbackPin> {
  const context = await mark.context
  const live = mark.element.isConnected
  const base = {
    n: mark.n,
    kind: 'element' as const,
    comment: mark.comment.trim(),
    selector: context?.selector ?? null,
    tag: mark.element.tagName.toLowerCase(),
    text: ((mark.element as HTMLElement).innerText ?? mark.element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 300),
    box: live ? boxOf(mark.element) : mark.box,
    styles: context?.styles ?? '',
    ...shot,
  }
  if (!DEV_BUILD) return { ...base, component: null, source: null, stack: [] }
  const paths = new Map([...mark.paths, ...(live ? modulePaths(mark.element) : [])])
  const frames = (context?.stack ?? []).filter((frame) => !frame.isIgnoreListed && !(frame.fileName ?? '').includes('node_modules'))
  const stack: FeedbackFrame[] = frames.map((frame) => ({
    name: frame.functionName ?? null,
    source: sourceOf(framePath(frame, paths), frame.lineNumber, frame.columnNumber),
  }))
  // react-grab's own source is the nearest frame with a file; take the same frame with its path.
  const nearest = frames.find((frame) => frame.fileName && frame.fileName === context?.filePath && frame.lineNumber === context?.lineNumber)
  return {
    ...base,
    // The component in the app's own code that rendered it, not a library's wrapper (Radix's PopperAnchor).
    component: nearest?.functionName ?? context?.componentName ?? componentName(mark.element),
    source: sourceOf(nearest ? framePath(nearest, paths) : context?.filePath, context?.lineNumber, context?.columnNumber),
    stack,
  }
}
