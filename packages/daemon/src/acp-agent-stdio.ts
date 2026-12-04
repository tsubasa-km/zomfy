import { log } from './log.ts'

export function stdinWriter(sink: Bun.FileSink): WritableStream<Uint8Array> {
  return new WritableStream({
    async write(chunk) {
      sink.write(chunk)
      await sink.flush()
    },
    async close() {
      await sink.end()
    }
  })
}

export async function pipeStderr(stream: ReadableStream<Uint8Array>, agent: string): Promise<void> {
  const decoder = new TextDecoder()
  try {
    for await (const chunk of stream) {
      for (const line of decoder.decode(chunk, { stream: true }).split('\n')) {
        if (line.trim()) log(`[${agent}] ${line.slice(0, 500)}`)
      }
    }
  } catch {
    // The process went away.
  }
}
