// A manager agent's tool calls, which hosts send this window (plan step L16c): the daemon layer keeps
// each call pending (daemon/window-requests) and publishes it on the typed bus; this receiver runs the
// tool and answers the call there, as an approval card answers through answerPermission.

import { MANAGER_METHODS } from '@zomfy/protocol'
import { on } from '@/daemon/events'
import { answerManagerCall } from '@/daemon/window-requests'
import { runManagerTool } from './manager-tool-runner'

/** Runs the manager calls hosts send this window; returns the function that stops it. */
export function startManagerCalls(): () => void {
  return on(MANAGER_METHODS.managerCall, ({ requestId, params }) => {
    runManagerTool(params).then(
      (result) => answerManagerCall(requestId, { result }),
      (error: unknown) => answerManagerCall(requestId, { error })
    )
  })
}

// Dev-only: scripts/cdp.ts runs a manager tool through window.__harness (daemon-connection).
if (import.meta.env.DEV) {
  const hook = (window as { __harness?: object }).__harness
  Object.assign(window, { __harness: { ...hook, runManagerTool } })
}
