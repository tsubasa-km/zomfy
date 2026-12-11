import { useState } from 'react'

/** Below this height a crop is unreadable on a card (a wide element's thin strip). */
const MIN_HEIGHT = 96

/**
 * A comment's image on its card. A crop that would be shorter than MIN_HEIGHT at the card's width
 * is shown at MIN_HEIGHT instead, cut to the card around the mark's number (`focus`). Only the card
 * changes: the issue publishes the image as it is.
 */
export function CardImage({ src, alt, focus }: { src: string; alt: string; focus?: { x: number; y: number } }) {
  const [fit, setFit] = useState<{ box: number; width: number; height: number } | null>(null)
  const thin = !!fit && !!focus && (fit.height / fit.width) * fit.box < MIN_HEIGHT
  if (thin) {
    const shown = fit.width * (MIN_HEIGHT / fit.height)
    return (
      <div className="relative mt-2 overflow-hidden rounded-md bg-muted" style={{ height: MIN_HEIGHT }}>
        <img
          src={src}
          alt={alt}
          className="absolute top-0 h-full w-auto max-w-none"
          // The number in the middle, unless that leaves the image's edge inside the card.
          style={{ left: `clamp(calc(100% - ${shown}px), calc(50% - ${focus!.x * shown}px), 0px)` }}
        />
      </div>
    )
  }
  return (
    <img
      src={src}
      alt={alt}
      onLoad={(event) => {
        const image = event.currentTarget
        setFit({ box: image.clientWidth, width: image.naturalWidth, height: image.naturalHeight })
      }}
      className="mt-2 max-h-44 w-full rounded-md bg-muted object-contain"
    />
  )
}
