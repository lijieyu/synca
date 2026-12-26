// Serialize writes per login. Only confirmed data reaches the durable cache;
// the UI overlays unsaved choices so the user can immediately change them again.
export function scheduleWrites<T extends object, R>(
  save: (patch: Partial<T>) => Promise<R>,
  confirm: (value: R) => void,
  display: (patch: Partial<T>, error: boolean) => void,
) {
  let cancelled = false;
  let next: Partial<T> | undefined;
  let sending: Partial<T> | undefined;
  let failed = new Set<string>();

  async function change(patch: Partial<T>) {
    if (cancelled) return;
    next = { ...next, ...patch };
    if (sending) {
      display({ ...sending, ...next }, failed.size > 0);
      return;
    }
    failed = new Set();
    while (next && !cancelled) {
      sending = next;
      next = undefined;
      display(sending, failed.size > 0);
      try {
        const data = await save(sending);
        if (cancelled) return;
        confirm(data);
        for (const field of Object.keys(sending)) failed.delete(field);
      } catch {
        if (cancelled) return;
        for (const field of Object.keys(sending)) failed.add(field);
      }
      sending = undefined;
    }
    if (!cancelled) display({}, failed.size > 0);
  }

  return { change, get busy() { return !!sending; }, cancel() { cancelled = true; next = undefined; } };
}
