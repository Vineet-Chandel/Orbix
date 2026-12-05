/** Keeps a floating menu inside the visual viewport, even when an anchor scrolls out of view. */
export function profileMenuPosition(
    anchor: { top: number; bottom: number; right: number },
    viewport: { left: number; top: number; width: number; height: number },
    menu: { width: number; height: number },
    margin = 12,
) {
    const minLeft = viewport.left + margin;
    const minTop = viewport.top + margin;
    const maxLeft = Math.max(minLeft, viewport.left + viewport.width - menu.width - margin);
    const maxTop = Math.max(minTop, viewport.top + viewport.height - menu.height - margin);
    const below = anchor.bottom + 6;
    const above = anchor.top - menu.height - 6;
    return {
        left: Math.min(maxLeft, Math.max(minLeft, anchor.right - menu.width)),
        top: Math.min(maxTop, Math.max(minTop, below <= maxTop ? below : above)),
    };
}
