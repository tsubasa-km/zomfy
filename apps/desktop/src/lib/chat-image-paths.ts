import { isImagePath, looksLikeFilePath } from './link-targets'

// Which images a chat message names: paths in inline code, and Markdown images of local files.
// NativeChatPathCode shows them under the message.

/** The local file a Markdown image's address names (`C:/a.png`, `file:///C:/a.png`, `out/a.png`), or null for a web address. */
export function localImagePath(url: string): string | null {
  let path = url.trim().replace(/^<|>$/g, '')
  const file = /^file:\/\/\/?(.*)$/i.exec(path)
  if (file) path = /^[A-Za-z]:/.test(file[1]!) ? file[1]! : `/${file[1]!}`
  try {
    path = decodeURI(path)
  } catch {
    // Not percent-encoded after all: keep it as written.
  }
  return looksLikeFilePath(path) && isImagePath(path) ? path : null
}

/** Image paths a message names in inline code or as a Markdown image, each once, in order. */
export function imagePathsIn(markdown: string): string[] {
  const found = new Set<string>()
  // Outside fenced blocks: a fence's content is code, not a reference.
  const text = markdown.replace(/```[\s\S]*?(```|$)/g, '')
  for (const match of text.matchAll(/!\[[^\]]*\]\(\s*(<[^>]+>|[^)\s]+)[^)]*\)|`([^`\n]+)`/g)) {
    if (match[1] !== undefined) {
      const path = localImagePath(match[1])
      if (path) found.add(path)
      continue
    }
    const path = match[2]!.trim()
    if (looksLikeFilePath(path) && isImagePath(path)) found.add(path.replace(/(?::\d+){1,2}$/, ''))
  }
  return [...found]
}
