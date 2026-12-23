import { HARNESS_METHODS, type TerminalReplay } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'

/** What a terminal printed lately, with the sizes it was printed at. */
export function requestTerminalReplay(terminalId: string): Promise<TerminalReplay> {
  return harnessRequest(HARNESS_METHODS.terminalAttach, { terminalId })
}

export async function resizeTerminal(terminalId: string, cols: number, rows: number): Promise<void> {
  await harnessRequest(HARNESS_METHODS.terminalResize, { terminalId, cols, rows })
}
