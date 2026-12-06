import * as store from '@/session-store'
import * as layout from '@/features/layout'
import * as groups from '@/components/tab-layout/tab-group-commands'
import * as model from '@/components/tab-layout/workspace-tab-model'
import * as splits from '@/components/tab-layout/pane-split-commands'
import * as settings from '@/stores/settings-store'

// A profiling build's handle on the app (scripts/preview.ts --profile, scripts/perf-panes.ts): the
// stores and the commands the UI runs, so a measurement can set up a layout and repeat an
// operation. Built only with VITE_ZOMFY_PERF: main.tsx loads this module only then, so other builds
// drop it and what it imports here.
export async function installPerfHook(): Promise<void> {
  Object.assign(window, { __zomfyPerf: { store, layout, groups, model, splits, settings } })
}
