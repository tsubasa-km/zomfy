// The order of a tool drawer's tabs (docs/specs/drawer-tabs.md), apart from the stores so it can be tested.

/** The drawer's ids once `tabId` is dropped at `index` of `order` (the ids as shown), from within or from outside. */
export function drawerOrderAfterDrop(order: string[], tabId: string, index: number): string[] {
  const from = order.indexOf(tabId)
  const rest = order.filter((id) => id !== tabId)
  rest.splice(Math.max(0, Math.min(from !== -1 && from < index ? index - 1 : index, rest.length)), 0, tabId)
  return rest
}

/** Drawer tabs by their place; those without one, new ones, follow in the order they were made. */
export function compareDrawerTabs(a: { rank?: number; createdAt: number }, b: { rank?: number; createdAt: number }): number {
  return (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER) || a.createdAt - b.createdAt
}
