/** Limit cold thumbnail reads (including the desktop bridge). Shared and warm reads never queue. */
export function imageDownloadPool(limit = 4) {
  let active = 0;
  const queue = new Set<() => void>();
  function claim() {
    active++;
    return () => {
      active--;
      queue.values().next().value?.();
    };
  }

  return (signal: AbortSignal) => {
    if (!signal.aborted && active < limit) return claim();
    return new Promise<() => void>((resolve, reject) => {
      const cancel = () => {
        queue.delete(start);
        reject(new DOMException('Download cancelled', 'AbortError'));
      };
      const start = () => {
        queue.delete(start);
        signal.removeEventListener('abort', cancel);
        if (signal.aborted) return cancel();
        resolve(claim());
      };
      if (signal.aborted) return cancel();
      queue.add(start);
      signal.addEventListener('abort', cancel, { once: true });
    });
  };
}
