type MenuEntry = { id: string; enabled?: boolean } | null;

export function nextRecordMenuItem(items: readonly MenuEntry[], current: string | undefined, key: string) {
  const enabled = items.flatMap(item => item && item.enabled !== false ? [item.id] : []);
  if (key === 'Home') return enabled[0];
  if (key === 'End') return enabled.at(-1);
  const index = current === undefined ? -1 : enabled.indexOf(current);
  if (key === 'ArrowDown') return enabled[(index + 1) % enabled.length];
  if (key === 'ArrowUp') return enabled[index <= 0 ? enabled.length - 1 : index - 1];
}
