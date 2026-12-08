/**
 * Key helpers of the database popovers (NOTE-17). Menus and editors render in portals, but React still bubbles their
 * key events to the block, whose Mod+Z / Mod+Shift+Z / Mod+Y runs the database undo — a field there keeps its own
 * native undo instead.
 */

/** Keys typed in a field inside a menu must not reach the menu (typeahead); Esc stays for the menu. */
export function keepKeys(e: { key: string; stopPropagation: () => void }): void {
  if (e.key !== 'Escape') e.stopPropagation()
}

/** Stops Mod+Z / Mod+Y at the popover so the block's database undo never sees it. */
export function stopUndoKeys(e: { key: string; metaKey: boolean; ctrlKey: boolean; stopPropagation: () => void }): void {
  if ((e.metaKey || e.ctrlKey) && (e.key === 'z' || e.key === 'Z' || e.key === 'y' || e.key === 'Y')) e.stopPropagation()
}
