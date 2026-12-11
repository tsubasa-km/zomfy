// The closed drawer's handle over the open drawer (docs/specs/drawer-edge-docking.md). In hover mode the drawer
// opens a moment after the pointer reaches the handle, so a click aimed at the handle often lands after it opened:
// with the handle gone, the press reached whatever drawer control now sat under it (`Open as tab` closed the
// drawer, a tab's close button closed the tab). So the handle's spot keeps the pointer, invisibly, from the moment
// the handle opens the drawer until the pointer leaves it.

/** How the drawer was opened, as far as the handle's spot is concerned. */
export type DrawerOpening = 'handle-hover' | 'handle-click' | 'keyboard' | 'elsewhere'

/** Whether the handle's spot keeps the pointer once the drawer is open: only when the pointer opened it there. */
export const handleKeepsPointer = (opening: DrawerOpening): boolean => opening === 'handle-hover' || opening === 'handle-click'

/**
 * The pointer left the handle's spot while it kept the pointer over the open drawer. It no longer keeps it; and
 * when the pointer did not go into the drawer, a drawer shown by hovering closes as on leaving the drawer (going
 * into the drawer cancels that close).
 */
export function leftHandleSpot(drawer: { openOnClick: boolean; pinned: boolean }): { keepsPointer: false; closeLater: boolean } {
  return { keepsPointer: false, closeLater: !drawer.openOnClick && !drawer.pinned }
}
