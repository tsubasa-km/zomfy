import type { FeedbackBox } from '@zomfy/protocol'
import type { FeedbackShot } from './feedback-store'

/** The pixels of a shot that show `box` (CSS px) and a margin around it, kept inside the shot; null when none do. */
export function cropArea(
  image: { width: number; height: number },
  viewportWidth: number,
  box: FeedbackBox,
  margin: number
): FeedbackBox | null {
  // From the shot itself, not devicePixelRatio: a capture is at the display's scale and the page's zoom, or capped.
  const scale = image.width / viewportWidth
  const x = Math.max(0, Math.floor((box.x - margin) * scale))
  const y = Math.max(0, Math.floor((box.y - margin) * scale))
  const width = Math.min(image.width, Math.ceil((box.x + box.width + margin) * scale)) - x
  const height = Math.min(image.height, Math.ceil((box.y + box.height + margin) * scale)) - y
  return width > 0 && height > 0 ? { x, y, width, height } : null
}

/** A PNG data URL of `box` and a margin around it, cut from a shot; null when it is outside the shot. */
export async function cropShot(shot: FeedbackShot, box: FeedbackBox, margin = 24): Promise<string | null> {
  const image = new Image()
  image.src = shot.png
  await image.decode()
  const area = cropArea({ width: image.naturalWidth, height: image.naturalHeight }, shot.width, box, margin)
  if (!area) return null
  const canvas = document.createElement('canvas')
  canvas.width = area.width
  canvas.height = area.height
  canvas.getContext('2d')!.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, area.width, area.height)
  return blobToDataUrl(await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png')))
}

export function blobToDataUrl(blob: Blob | null): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!blob) return reject(new Error('No image.'))
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
