// A profiling build's handle on the app (scripts/preview.ts --profile, scripts/perf-panes.ts): the
// stores and the commands the UI runs, so a measurement can set up a layout and repeat an
// operation. Built only with VITE_ZOMFY_PERF; other builds drop the import.
export async function installPerfHook(): Promise<void> {
  const [store, layout, groups, model, splits, daemon, settings] = await Promise.all([
    import('@/session-store'),
    import('@/stores/tab-layout-store'),
    import('@/components/tab-layout/tab-group-commands'),
    import('@/components/tab-layout/workspace-tab-model'),
    import('@/components/tab-layout/pane-split-commands'),
    import('@/daemon-connection'),
    import('@/stores/settings-store')
  ])
  Object.assign(window, { __zomfyPerf: { store, layout, groups, model, splits, daemon, settings } })
}
