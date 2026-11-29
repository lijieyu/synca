type MenuEntry = { id: string; enabled?: boolean } | null;

export function nextRecordMenuItem(items: readonly MenuEntry[], current: string | undefined, key: string) {
  const enabled = items.flatMap(item => item && item.enabled !== false ? [item.id] : []);
  if (key === 'Home') return enabled[0];
  if (key === 'End') return enabled.at(-1);
  const index = current === undefined ? -1 : enabled.indexOf(current);
  if (key === 'ArrowDown') return enabled[(index + 1) % enabled.length];
  if (key === 'ArrowUp') return enabled[index <= 0 ? enabled.length - 1 : index - 1];
}

/** Fit both columns without a pointer gap, including small viewports and bottom edges. */
export function recordSubmenuPosition(parent: { left: number; right: number; top: number },
  size: { width: number; height: number }, viewport: { width: number; height: number }) {
  const margin = 8;
  const right = parent.right - 1;
  const left = right + size.width <= viewport.width - margin ? right : parent.left - size.width + 1;
  return {
    left: Math.max(margin, Math.min(left, viewport.width - size.width - margin)),
    top: Math.max(margin, Math.min(parent.top, viewport.height - size.height - margin)),
  };
}
