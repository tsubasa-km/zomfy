/** Rows per block. A streamed chunk renders the last block's rows; the other blocks are skipped whole. */
export const BLOCK_ROWS = 25
/** Blocks a transcript shows as it mounts: its latest rows, where a chat opens. */
const FIRST_BLOCKS = 3

/** The first block a transcript of `count` rows renders as it mounts: its last FIRST_BLOCKS. */
export function firstShownBlock(count: number): number {
  const last = Math.max(0, Math.floor((count - 1) / BLOCK_ROWS) * BLOCK_ROWS)
  return Math.max(0, last - (FIRST_BLOCKS - 1) * BLOCK_ROWS)
}
