import { describe, expect, test } from 'bun:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import rehypeSanitize from 'rehype-sanitize'
import {
  markdownImageSource,
  markdownSanitizeSchema,
  markdownUrlTransform,
  rehypeLocalImagePaths,
  resolveMarkdownTarget
} from '@/components/editor/markdown-targets'

const root = 'C:/work/repo'
const doc = 'docs/readme.md'

/** What the preview's `img` receives for each image, through the same plugins it uses. */
function imageSources(markdown: string): (string | null)[] {
  const html = renderToStaticMarkup(
    createElement(Markdown, {
      remarkPlugins: [remarkGfm],
      rehypePlugins: [rehypeLocalImagePaths, [rehypeSanitize, markdownSanitizeSchema]],
      urlTransform: markdownUrlTransform,
      components: { img: ({ src }) => createElement('i', { 'data-src': typeof src === 'string' ? src : 'none' }) },
      children: markdown
    })
  )
  return [...html.matchAll(/data-src="([^"]*)"/g)].map((m) => m[1]!.replaceAll('&amp;', '&'))
}

const sourceOf = (markdown: string) => {
  const [src] = imageSources(markdown)
  return src === undefined ? undefined : markdownImageSource(doc, src!, root)
}

describe('an image in the Markdown preview', () => {
  test('next to the file, in a subfolder, above it, or from the workspace root', () => {
    expect(sourceOf('![a](sample.png)')).toEqual({ kind: 'folder', path: 'docs/sample.png' })
    expect(sourceOf('![a](./img/sub.png)')).toEqual({ kind: 'folder', path: 'docs/img/sub.png' })
    expect(sourceOf('![a](../out.png)')).toEqual({ kind: 'folder', path: 'out.png' })
    expect(sourceOf('![a](/docs/photo.jpg)')).toEqual({ kind: 'folder', path: 'docs/photo.jpg' })
  })

  test('spaces and Japanese in the name', () => {
    expect(sourceOf('![a](<my image.png>)')).toEqual({ kind: 'folder', path: 'docs/my image.png' })
    expect(sourceOf('![a](my%20image.png)')).toEqual({ kind: 'folder', path: 'docs/my image.png' })
    expect(sourceOf('![a](画像.png)')).toEqual({ kind: 'folder', path: 'docs/画像.png' })
    expect(sourceOf('![a](100%.png)')).toEqual({ kind: 'folder', path: 'docs/100%.png' })
  })

  test('a full local path or file URL is kept, inside the workspace or not', () => {
    expect(sourceOf('![a](C:/work/repo/docs/photo.jpg)')).toEqual({ kind: 'folder', path: 'docs/photo.jpg' })
    expect(sourceOf('![a](C:\\work\\repo\\docs\\photo.jpg)')).toEqual({ kind: 'folder', path: 'docs/photo.jpg' })
    expect(sourceOf('![a](file:///C:/work/repo/docs/photo.jpg)')).toEqual({ kind: 'folder', path: 'docs/photo.jpg' })
    expect(sourceOf('![a](<C:/shots/my shot.png>)')).toEqual({ kind: 'local', path: 'C:/shots/my shot.png' })
  })

  test("a full path on a Linux host names the workspace's file", () => {
    const [src] = imageSources('![a](/home/me/repo/docs/a.png)')
    expect(markdownImageSource(doc, src!, '/home/me/repo')).toEqual({ kind: 'folder', path: 'docs/a.png' })
  })

  test('the default Markdown tools drop a full local path: why the preview showed nothing', () => {
    const html = renderToStaticMarkup(
      createElement(Markdown, { rehypePlugins: [rehypeSanitize], children: '![a](C:/work/repo/docs/photo.jpg)' })
    )
    expect(html).not.toContain('photo.jpg')
  })

  test('a web image stays a web image; other schemes are still dropped', () => {
    expect(sourceOf('![a](https://example.com/a.png)')).toEqual({ kind: 'web', src: 'https://example.com/a.png' })
    expect(imageSources('![a](javascript:alert(1))')).toEqual(['none'])
    expect(renderToStaticMarkup(createElement(Markdown, { urlTransform: markdownUrlTransform, rehypePlugins: [rehypeLocalImagePaths, [rehypeSanitize, markdownSanitizeSchema]], children: '[x](file:///C:/a.md)' }))).not.toContain('file:')
  })

  test('a reference image needs its definition, as in CommonMark, GitHub and VS Code', () => {
    expect(imageSources('![image][sample.png]')).toEqual([])
    expect(sourceOf('![image][sample.png]\n\n[sample.png]: sample.png')).toEqual({ kind: 'folder', path: 'docs/sample.png' })
  })

  test('a link target with a stray % does not throw', () => {
    expect(resolveMarkdownTarget(doc, '100%.md')).toBe('docs/100%.md')
  })
})
