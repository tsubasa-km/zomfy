import { HARNESS_METHODS, type ChatComputerUse, type ComputerUseHostStatus, type ComputerUseWindow } from '@zomfy/protocol'
import { harnessRequest } from '@/daemon-connection'
import type { HostAddress } from '@/daemon/hosts'

// The daemon's computer-use methods (docs/specs/computer-use.md).

export function requestStatus(hostId: HostAddress): Promise<ComputerUseHostStatus> {
  return harnessRequest(HARNESS_METHODS.computerUseStatus, {}, hostId)
}

export function requestInstall(hostId: HostAddress): Promise<ComputerUseHostStatus> {
  return harnessRequest(HARNESS_METHODS.computerUseInstall, {}, hostId)
}

export function requestAllowed(hostId: HostAddress, allowed: boolean): Promise<ComputerUseHostStatus> {
  return harnessRequest(HARNESS_METHODS.computerUseSetAllowed, { allowed }, hostId)
}

export function requestWindows(hostId: HostAddress): Promise<ComputerUseWindow[]> {
  return harnessRequest(HARNESS_METHODS.computerUseWindows, {}, hostId)
}

export async function requestThumbnail(hostId: HostAddress, window: Pick<ComputerUseWindow, 'pid' | 'windowId'>): Promise<string | null> {
  return (await harnessRequest(HARNESS_METHODS.computerUseThumbnail, { pid: window.pid, windowId: window.windowId }, hostId)).png
}

export function requestChatOn(hostId: HostAddress, sessionId: string, on: boolean): Promise<ChatComputerUse> {
  return harnessRequest(HARNESS_METHODS.computerUseSetChat, { sessionId, on }, hostId)
}

export function requestPick(hostId: HostAddress, sessionId: string, window: Pick<ComputerUseWindow, 'pid' | 'windowId'> | null): Promise<ChatComputerUse> {
  return harnessRequest(HARNESS_METHODS.computerUsePick, { sessionId, window: window ? { pid: window.pid, windowId: window.windowId } : null }, hostId)
}

export async function requestStop(hostId: HostAddress, sessionId?: string): Promise<string[]> {
  return (await harnessRequest(HARNESS_METHODS.computerUseStop, sessionId ? { sessionId } : {}, hostId)).stopped
}
