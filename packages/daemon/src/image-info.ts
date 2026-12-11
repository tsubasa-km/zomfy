// What an image's bytes say: its type, never taken from its name, and its size in pixels.

export function imageTypeOf(bytes: Uint8Array): string | null {
  const starts = (...head: number[]) => head.every((b, i) => bytes[i] === b);
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(0, 0, 1, 0)) return "image/x-icon";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x52, 0x49, 0x46, 0x46) && text(bytes, 8, 12) === "WEBP") return "image/webp";
  // Text that opens as XML, a comment or the element itself, with an svg element in it.
  const opening = new TextDecoder().decode(bytes.subarray(0, 4096)).replace(/^﻿/, "").trimStart();
  return /^<(\?xml|!--|!doctype svg|svg[\s>])/i.test(opening) && /<svg[\s>]/i.test(opening) ? "image/svg+xml" : null;
}

const text = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

/** The image's width and height (an ICO's largest image's, an SVG's proportions); null when it does not say. */
export function imageSize(bytes: Uint8Array, type: string): { width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const of = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null);
  try {
    if (type === "image/png") return of(view.getUint32(16), view.getUint32(20));
    if (type === "image/x-icon") {
      let best = { width: 0, height: 0 };
      for (let i = 0; i < view.getUint16(4, true); i++) {
        // 0 stands for 256.
        const width = view.getUint8(6 + i * 16) || 256;
        if (width > best.width) best = { width, height: view.getUint8(7 + i * 16) || 256 };
      }
      return of(best.width, best.height);
    }
    if (type === "image/jpeg") {
      for (let at = 2; at < bytes.length; ) {
        const marker = view.getUint8(at + 1);
        // A frame header: C0-CF but the tables among them.
        if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return of(view.getUint16(at + 7), view.getUint16(at + 5));
        at += 2 + view.getUint16(at + 2);
      }
      return null;
    }
    if (type === "image/webp") {
      const kind = text(bytes, 12, 16);
      if (kind === "VP8X") return of((view.getUint32(24, true) & 0xffffff) + 1, (view.getUint32(26, true) >>> 8) + 1);
      if (kind === "VP8 ") return of(view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff);
      const bits = view.getUint32(21, true);
      return of((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    }
    const svg = /<svg\b[^>]*>/i.exec(new TextDecoder().decode(bytes))?.[0] ?? "";
    const box = /\sviewBox\s*=\s*["']\s*[-\d.e]+[\s,]+[-\d.e]+[\s,]+([\d.e]+)[\s,]+([\d.e]+)/i.exec(svg);
    if (box) return of(Number(box[1]), Number(box[2]));
    const side = (name: string) => Number(new RegExp(`\\s${name}\\s*=\\s*["']\\s*([\\d.]+)(px)?\\s*["']`, "i").exec(svg)?.[1] ?? 0);
    return of(side("width"), side("height"));
  } catch {
    // Cut short: the file says no size.
    return null;
  }
}
