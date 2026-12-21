import React, { useEffect, useRef, useState } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSanitize from 'rehype-sanitize'
import { Check, Copy } from 'lucide-react'
import { HARNESS_METHODS } from '@zomfy/protocol'
import { isTauri } from '@tauri-apps/api/core'
import { harnessRequest } from '@/daemon-connection'
import { LOCAL_HOST } from '@/daemon/hosts'
import { findFolder, openEditorTab } from '@/session-store'
import { readDroppedImage } from '@/lib/chat-file-drop'
import { NativeChatHighlightedCode } from '@/components/native-chat/NativeChatHighlightedCode'
import { imageMimeType } from './editor-file-kind'
import {
  markdownImageSource,
  markdownSanitizeSchema,
  markdownUrlTransform,
  rehypeLocalImagePaths,
  resolveMarkdownTarget
} from './markdown-targets'
import { t } from '@/i18n/i18n'
import './markdown-preview.css'

/** GitHub-style heading anchors so `#section` links resolve. */
function headingSlug(children: React.ReactNode): string {
  const text = React.Children.toArray(children)
    .map((child) => (typeof child === 'string' || typeof child === 'number' ? String(child) : ''))
    .join('')
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-')
}

function codeText(children: React.ReactNode): string {
  return React.Children.toArray(children)
    .map((child) =>
      typeof child === 'string'
        ? child
        : React.isValidElement<{ children?: React.ReactNode }>(child)
          ? codeText(child.props.children)
          : ''
    )
    .join('')
}

function CodeBlock({ language, code }: { language?: string; code: string }): React.JSX.Element {
  const [copied, setCopied] = useState(false)
  return (
    <div className="code-block-wrapper">
      <pre>
        <code>{language ? <NativeChatHighlightedCode code={code} language={language} /> : code}</code>
      </pre>
      <button
        type="button"
        className="code-block-copy-btn"
        aria-label={t('Copy code')}
        onClick={() =>
          void navigator.clipboard.writeText(code).then(() => {
            setCopied(true)
            window.setTimeout(() => setCopied(false), 1200)
          })
        }
      >
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </button>
    </div>
  )
}

/** The image's bytes as a data URL: the workspace's through its host, any other through this computer. */
async function localImageData(folderId: string, path: string, inFolder: boolean, mime: string): Promise<string> {
  if (inFolder) {
    const file = await harnessRequest(HARNESS_METHODS.fsReadBinary, { folderId, path })
    return `data:${mime};base64,${file.base64}`
  }
  if (!isTauri() || (findFolder(folderId)?.hostId ?? LOCAL_HOST) !== LOCAL_HOST) throw new Error(`${path} is outside the workspace`)
  const image = await readDroppedImage(path)
  return `data:${image.mimeType};base64,${image.data}`
}

/** Local images go through the daemon; the app's CSP only allows data: images. */
function LocalImage({
  folderId,
  path,
  inFolder,
  alt,
  title
}: {
  folderId: string
  path: string
  inFolder: boolean
  alt?: string
  title?: string
}) {
  const [src, setSrc] = useState<string | null>(null)
  const mime = imageMimeType(path)
  useEffect(() => {
    if (!mime) return
    let cancelled = false
    void localImageData(folderId, path, inFolder, mime)
      .then((data) => !cancelled && setSrc(data))
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [folderId, path, inFolder, mime])
  return src ? <img src={src} alt={alt} title={title} /> : <span className="text-muted-foreground">{alt || path}</span>
}

/** Orca's MarkdownPreview: GFM rendered with its `.markdown-body` typography. */
export function MarkdownPreview({
  content,
  folderId: folderId,
  filePath
}: {
  content: string
  folderId: string
  filePath: string
}): React.JSX.Element {
  const rootRef = useRef<HTMLDivElement>(null)
  const heading =
    (Tag: 'h1' | 'h2' | 'h3' | 'h4' | 'h5' | 'h6') =>
    ({ children }: { children?: React.ReactNode }) => <Tag id={headingSlug(children)}>{children}</Tag>

  const components: Components = {
    h1: heading('h1'),
    h2: heading('h2'),
    h3: heading('h3'),
    h4: heading('h4'),
    h5: heading('h5'),
    h6: heading('h6'),
    pre: ({ children }) => {
      const child = React.Children.toArray(children)[0]
      const props = React.isValidElement<{ className?: string; children?: React.ReactNode }>(child) ? child.props : {}
      const language = /language-([\w-]+)/.exec(props.className ?? '')?.[1]
      return <CodeBlock language={language} code={codeText(props.children).replace(/\n$/, '')} />
    },
    a: ({ href, children }) => (
      <a
        href={href}
        target={href?.startsWith('#') ? undefined : '_blank'}
        rel="noreferrer"
        onClick={(event) => {
          if (!href) return
          if (href.startsWith('#')) {
            event.preventDefault()
            rootRef.current?.querySelector(`[id="${CSS.escape(decodeURIComponent(href.slice(1)))}"]`)?.scrollIntoView()
            return
          }
          const target = resolveMarkdownTarget(filePath, href)
          if (target !== null) {
            event.preventDefault()
            openEditorTab({ folderId: folderId, kind: 'file', path: target, staged: false })
          }
        }}
      >
        {children}
      </a>
    ),
    img: ({ src, alt, title }) => {
      if (typeof src !== 'string' || !src) return <span className="text-muted-foreground">{alt}</span>
      const source = markdownImageSource(filePath, src, findFolder(folderId)?.path ?? null)
      return source.kind === 'web' ? (
        <img src={source.src} alt={alt} title={title} />
      ) : (
        <LocalImage folderId={folderId} path={source.path} inFolder={source.kind === 'folder'} alt={alt} title={title} />
      )
    }
  }

  return (
    // Relative links resolve against this file, so its anchors route paths themselves.
    <div
      ref={rootRef}
      className="scrollbar-sleek h-full min-h-0 overflow-auto bg-editor-surface"
      data-markdown-preview
      data-link-paths-self
      data-link-workspace-id={folderId}
    >
      <div className="markdown-preview markdown-body mx-auto max-w-[900px] text-sm text-foreground">
        <Markdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={[rehypeLocalImagePaths, [rehypeSanitize, markdownSanitizeSchema]]}
          urlTransform={markdownUrlTransform}
          components={components}
        >
          {content}
        </Markdown>
      </div>
    </div>
  )
}
