import { defaultUrlTransform, type UrlTransform } from 'react-markdown'
import { defaultSchema } from 'rehype-sanitize'
import type { Options as SanitizeSchema } from 'rehype-sanitize'
import { folderRelativePath } from '@/lib/link-targets'

// Where the links and images of a Markdown file point. A full local path (`C:/shots/a.png`,
// `C:\shots\a.png`) reads as a URL with the scheme `c:` to the Markdown tools, which drop it as
// unsafe, so it becomes a `file:` URL before sanitizing, and `file:` is let through for images only.

const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const DRIVE = /^[a-z]:[\\/]/i

/** A percent-encoded path decoded, or kept as written when it is not one (a `%` in a file name). */
function decodePath(path: string): string {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

/** Resolves a link or image path in a markdown file to a workspace-relative path, or null for URLs. */
export function resolveMarkdownTarget(markdownPath: string, target: string): string | null {
  if (!target || SCHEME.test(target) || target.startsWith('//') || target.startsWith('#')) return null
  const clean = decodePath(target.split(/[?#]/)[0]!)
  const base = clean.startsWith('/') ? [] : markdownPath.split('/').slice(0, -1)
  for (const part of clean.split('/')) {
    if (part === '..') base.pop()
    else if (part && part !== '.') base.push(part)
  }
  return base.join('/')
}

/** Where an image's bytes come from: the workspace, elsewhere on this computer, or the web. */
export type MarkdownImageSource =
  | { kind: 'folder'; path: string }
  | { kind: 'local'; path: string }
  | { kind: 'web'; src: string }

/**
 * An image address in a Markdown file at `markdownPath` (workspace-relative), for a workspace at
 * `folderRoot`: relative to the file, from the workspace's root (`/docs/a.png`, as GitHub reads it),
 * or a full path or `file:` URL, inside the workspace or not.
 */
export function markdownImageSource(markdownPath: string, src: string, folderRoot: string | null): MarkdownImageSource {
  const file = /^file:\/\/\/?(.*)$/i.exec(src)
  if (file || DRIVE.test(src)) {
    const raw = file ? file[1]! : src
    const decoded = decodePath(raw.split(/[?#]/)[0]!).replaceAll('\\', '/')
    const path = DRIVE.test(decoded) ? decoded : `/${decoded.replace(/^\/+/, '')}`
    const inside = folderRelativePath(path, folderRoot)
    return inside !== null ? { kind: 'folder', path: inside } : { kind: 'local', path }
  }
  // A full path on a Linux host (WSL, SSH) names the workspace's own files; any other leading `/`
  // starts at the workspace's root.
  if (src.startsWith('/') && !src.startsWith('//')) {
    const inside = folderRelativePath(decodePath(src.split(/[?#]/)[0]!), folderRoot)
    if (inside !== null) return { kind: 'folder', path: inside }
  }
  const target = resolveMarkdownTarget(markdownPath, src)
  return target === null ? { kind: 'web', src } : { kind: 'folder', path: target }
}

interface HastNode {
  type: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

/** Rehype step, before sanitizing: an image's full local path becomes a `file:` URL. */
export function rehypeLocalImagePaths() {
  const visit = (node: HastNode) => {
    const src = node.tagName === 'img' ? node.properties?.src : undefined
    if (typeof src === 'string') {
      const path = decodePath(src).replaceAll('\\', '/')
      if (DRIVE.test(path)) node.properties!.src = `file:///${encodeURI(path)}`
    }
    node.children?.forEach(visit)
  }
  return (tree: HastNode) => visit(tree)
}

/** The default sanitizing, with `file:` images allowed: they are read through the workspace, never loaded by the page. */
export const markdownSanitizeSchema: SanitizeSchema = {
  ...defaultSchema,
  protocols: { ...defaultSchema.protocols, src: [...(defaultSchema.protocols?.src ?? []), 'file'] }
}

/** react-markdown's own URL check, which would drop `file:` images too. */
export const markdownUrlTransform: UrlTransform = (url, key, node) =>
  key === 'src' && node.tagName === 'img' && /^file:/i.test(url) ? url : defaultUrlTransform(url)
