import type { FeedbackPayload, FeedbackSource } from '@zomfy/protocol'

// A dev build names a pin's source as the browser sees it; the bundle names it relative to the
// repository, so an agent can open it (docs/specs/dev-feedback-overlay.md).

const posix = (path: string) => path.replace(/\\/g, '/')

/**
 * Turns a source location as the browser sees it (`http://localhost:1433/src/App.tsx?t=1`,
 * `/src/App.tsx`, `/@fs/C:/repo/x.tsx`, an absolute path) into a path relative to the repository.
 */
export function repoRelativePath(file: string, viteRoot: string, repoRoot: string): string {
  let path = file.replace(/^file:\/\//i, '').replace(/^[a-z]+:\/\/[^/]+/i, '').replace(/[?#].*$/, '')
  try {
    path = decodeURIComponent(path)
  } catch {}
  path = posix(path)
  const fromFs = path.startsWith('/@fs/')
  if (fromFs) path = path.slice('/@fs'.length)
  path = path.replace(/^\/(?=[a-z]:\/)/i, '')
  const vite = posix(viteRoot).replace(/\/$/, '')
  const absolute = fromFs || /^[a-z]:\//i.test(path) || path.toLowerCase().startsWith(`${vite.toLowerCase()}/`)
  if (!absolute && path.startsWith('/')) path = `${vite}${path}`
  const root = posix(repoRoot).replace(/\/$/, '')
  return path.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? path.slice(root.length + 1) : path
}

/** Rewrites every source path in the payload relative to the repository. */
export function withRepoPaths(payload: FeedbackPayload, viteRoot: string, repoRoot: string): FeedbackPayload {
  const fix = (source: FeedbackSource | null): FeedbackSource | null => (source ? { ...source, file: repoRelativePath(source.file, viteRoot, repoRoot) } : null)
  return {
    ...payload,
    pins: payload.pins.map((pin) => ({ ...pin, source: fix(pin.source), stack: pin.stack.map((frame) => ({ ...frame, source: fix(frame.source) })) })),
  }
}
