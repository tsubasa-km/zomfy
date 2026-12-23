import type { TerminalReplayPart } from '@zomfy/protocol'

interface Part {
  cols: number
  rows: number
  chunks: string[]
}

/**
 * A terminal's most recent output, up to `limit` characters, for a window that attaches later, with
 * the size each stretch of it was written at. Output is appended in pieces and joined only when read
 * or when twice the limit has piled up, so a busy terminal does not copy its whole scrollback on
 * every flush.
 */
export class ReplayBuffer {
  private sized: Part[]
  private length = 0

  constructor(private readonly limit: number, cols: number, rows: number) {
    this.sized = [{ cols, rows, chunks: [] }]
  }

  append(data: string): void {
    if (!data) return
    this.sized.at(-1)!.chunks.push(data)
    this.length += data.length
    if (this.length > this.limit * 2) this.compact()
  }

  /** What is appended from now on was written at this size. */
  resize(cols: number, rows: number): void {
    // A size nothing was printed at leaves nothing to draw.
    if (this.sized.at(-1)!.chunks.length === 0) this.sized.pop()
    this.sized.push({ cols, rows, chunks: [] })
  }

  /** The last `limit` characters. */
  text(): string {
    this.compact()
    return this.sized.map((part) => part.chunks[0] ?? '').join('')
  }

  /** The last `limit` characters by the size they were written at, the current size last. */
  parts(): TerminalReplayPart[] {
    this.compact()
    return this.sized.map(({ cols, rows, chunks }) => ({ cols, rows, data: chunks[0] ?? '' }))
  }

  private compact(): void {
    let room = this.limit
    const kept: Part[] = []
    for (const part of this.sized.toReversed()) {
      if (room === 0 && kept.length > 0) break
      const data = room === 0 ? '' : part.chunks.join('').slice(-room)
      room -= data.length
      kept.unshift({ ...part, chunks: data ? [data] : [] })
    }
    this.sized = kept
    this.length = this.limit - room
  }
}
