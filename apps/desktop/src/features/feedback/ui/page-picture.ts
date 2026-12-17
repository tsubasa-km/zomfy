import { createPacer } from '../model/capture-limits'
import { blobToDataUrl } from '../model/crop'

// The viewport drawn by the page itself, for a plain browser, which has no capture a page may call
// (docs/specs/dev-feedback-overlay.md, "How a shot is taken"): a copy of the elements that show, with the
// page's stylesheets once, inside an SVG image drawn on a canvas. Copying no computed styles is what
// keeps it cheap: an element's are thousands of properties, the stylesheets are one text for all.

interface Area {
  left: number
  top: number
  right: number
  bottom: number
}

const LEFT_OUT = 'script, style, link, meta, template, noscript, [data-feedback-chrome]'
/**
 * Motion starts over in the copy; without a duration it is at its end, and what it faded in is there.
 * Content that waits to come near the screen (`content-visibility: auto`) never does in an image.
 */
const STILL = '*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; transition: none !important; content-visibility: visible !important; }'
const XHTML_FORBIDS = /[\u0000-\u0008\v\f\u000e-\u001f￾￿]/g

/** A PNG data URL of the viewport. The work runs in slices, and stops once `signal` is aborted. */
export async function drawPage(signal: AbortSignal): Promise<string> {
  const pace = createPacer(signal)
  const width = innerWidth
  const height = innerHeight
  const images: Promise<void>[] = []
  const root = document.documentElement
  const page = root.cloneNode(false) as HTMLElement
  const body = await copyElement(document.body, { left: 0, top: 0, right: width, bottom: height }, images, pace)
  if (body) page.append(body)
  const css = await pageStyles(pace)
  await Promise.all(images)
  signal.throwIfAborted()

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  // `:root` in the stylesheets is the SVG's root here, so it carries what they select the page's by.
  for (const { name, value } of root.attributes) svg.setAttribute(name, value)
  svg.setAttribute('width', String(width))
  svg.setAttribute('height', String(height))
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  style.textContent = `${css}\n${STILL}`
  const content = document.createElementNS('http://www.w3.org/2000/svg', 'foreignObject')
  content.setAttribute('width', '100%')
  content.setAttribute('height', '100%')
  content.append(page)
  svg.append(style, content)
  const source = new XMLSerializer().serializeToString(svg).replace(XHTML_FORBIDS, '')
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`
  await image.decode()
  signal.throwIfAborted()

  const scale = Math.min(devicePixelRatio, 2)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  const context = canvas.getContext('2d')!
  context.fillStyle = getComputedStyle(document.body).backgroundColor
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return blobToDataUrl(await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png')))
}

/**
 * A copy of `element` with what shows of it inside `around`; null when it is not rendered. One that is all
 * outside keeps its box, so the layout around it holds, but nothing in it.
 */
async function copyElement(element: Element, around: Area, images: Promise<void>[], pace: () => Promise<void>): Promise<Element | null> {
  if (element.matches(LEFT_OUT)) return null
  const html = element instanceof HTMLElement
  const style = getComputedStyle(element)
  // SVG definitions have no box either, but are needed.
  if (html && style.display === 'none') return null
  await pace()
  const box = element.getBoundingClientRect()
  let area = around
  // An element without a size may still hold some that show (a zero-height wrapper, `display: contents`),
  // and one in a line of text cannot be given a size, so without its text the line would move.
  if (box.width > 0 && box.height > 0 && style.display !== 'inline') {
    const inside = { left: Math.max(area.left, box.left), top: Math.max(area.top, box.top), right: Math.min(area.right, box.right), bottom: Math.min(area.bottom, box.bottom) }
    // What is see-through now may not be in the copy: an image is no device that hovers, and the app
    // shows hover-only buttons where there is none.
    if (inside.left >= inside.right || inside.top >= inside.bottom || style.opacity === '0') {
      const empty = element.cloneNode(false) as Element
      if (html) keepBox(empty as HTMLElement, element)
      return empty
    }
    if (style.overflow !== 'visible') area = inside
  }
  if (element instanceof HTMLCanvasElement || element instanceof HTMLIFrameElement) return pictureOf(element)
  const copy = element.cloneNode(false) as HTMLElement
  if (element instanceof HTMLImageElement) embedImage(element, copy as HTMLImageElement, images)
  if (element instanceof HTMLInputElement) {
    copy.setAttribute('value', element.value)
    copy.toggleAttribute('checked', element.checked)
  }
  if (element instanceof HTMLTextAreaElement) copy.textContent = element.value
  else {
    for (const child of element.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) copy.append(child.cloneNode())
      else if (child instanceof Element) {
        const copied = await copyElement(child, area, images, pace)
        if (copied) copy.append(copied)
      }
    }
  }
  // A copy cannot be scrolled; what it holds is moved instead.
  if (element.scrollTop || element.scrollLeft) {
    for (const child of copy.children) if (child instanceof HTMLElement) child.style.translate = `${-element.scrollLeft}px ${-element.scrollTop}px`
  }
  return copy
}

function keepBox(copy: HTMLElement, element: HTMLElement): void {
  // Not offsetWidth and offsetHeight, which are rounded: over a long chat that adds up to lines.
  const { boxSizing, width, height } = getComputedStyle(element)
  copy.style.cssText += `;box-sizing:${boxSizing};flex:none;width:${width};height:${height};min-height:0;max-height:none;`
}

/** An image in place of an element whose content is not in its DOM; another page's stays empty. */
function pictureOf(element: HTMLCanvasElement | HTMLIFrameElement): HTMLElement {
  const copy = document.createElement(element instanceof HTMLCanvasElement ? 'img' : 'div')
  copy.className = element.className
  copy.style.cssText = element.style.cssText
  keepBox(copy, element)
  try {
    if (element instanceof HTMLCanvasElement) (copy as HTMLImageElement).src = element.toDataURL()
  } catch {
    // A canvas another site's image was drawn on does not give its pixels.
  }
  return copy
}

/** An SVG image loads nothing from outside itself, so an image goes in as data; one not loaded yet, or that fails, stays empty. */
function embedImage(image: HTMLImageElement, copy: HTMLImageElement, images: Promise<void>[]): void {
  copy.removeAttribute('srcset')
  copy.removeAttribute('loading')
  if (!image.complete || !image.currentSrc || image.currentSrc.startsWith('data:')) return
  images.push(
    asDataUrl(image.currentSrc).then(
      (data) => void (copy.src = data),
      () => {},
    ),
  )
}

const embedded = new Map<string, Promise<string>>()
function asDataUrl(url: string): Promise<string> {
  let data = embedded.get(url)
  if (!data) {
    data = fetch(url).then(async (response) => blobToDataUrl(await response.blob()))
    embedded.set(url, data)
  }
  return data
}

/** The page's stylesheets as one text, with the fonts in use inside it. */
async function pageStyles(pace: () => Promise<void>): Promise<string> {
  const used = new Set([...document.fonts].filter((font) => font.status === 'loaded').map((font) => fontKey(font.family, font.unicodeRange)))
  const texts: string[] = []
  for (const sheet of [...document.styleSheets, ...document.adoptedStyleSheets]) {
    for (const rule of rulesOf(sheet)) {
      await pace()
      if (!(rule instanceof CSSFontFaceRule)) texts.push(rule.cssText)
      else if (used.has(fontKey(rule.style.getPropertyValue('font-family'), rule.style.getPropertyValue('unicode-range') || 'U+0-10FFFF'))) {
        const url = /url\("?([^")]+)"?\)/.exec(rule.cssText)?.[1]
        const data = url && (await asDataUrl(new URL(url, sheet.href ?? location.href).href).catch(() => null))
        if (url && data) texts.push(rule.cssText.replace(url, data))
      }
    }
  }
  return texts.join('\n')
}

const fontKey = (family: string, range: string) => `${family.replace(/["']/g, '')} ${range}`.toLowerCase()

function rulesOf(sheet: CSSStyleSheet): CSSRule[] {
  try {
    return [...sheet.cssRules]
  } catch {
    // Another site's stylesheet does not give its rules.
    return []
  }
}
