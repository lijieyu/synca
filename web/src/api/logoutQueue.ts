const pendingPrefix = 'synca.pendingLogout.v1.';
const expiryMs = 365 * 86400_000;

// A separate key per logout keeps two tabs from overwriting each other's pending proof.
// Never keep an old bearer token or run this through the current session's 401 handler.
export function logoutQueue(storage: Storage, send: typeof fetch = fetch) {
  const inFlight = new Set<string>();
  const pending = new Map<string, number>();

  async function deliver(proof: string) {
    if (inFlight.has(proof)) return;
    inFlight.add(proof);
    try {
      const res = await send('/me/logout', {
        method: 'POST', headers: { Authorization: 'Logout ' + proof },
        keepalive: true, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000),
      });
      if (res.status === 204) {
        pending.delete(proof);
        storage.removeItem(pendingPrefix + proof);
      }
    } catch { /* Offline or interrupted. Retry on reconnect, focus and relaunch. */ }
    finally { inFlight.delete(proof); }
  }

  async function revoke(token: string) {
    const input = new TextEncoder().encode('synca-logout-v1:' + token);
    try {
      const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
      const proof = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
      const expires = Date.now() + expiryMs;
      pending.set(proof, expires);
      try { storage.setItem(pendingPrefix + proof, String(expires)); } catch { /* keep in memory */ }
      await deliver(proof);
    } catch {
      // Older insecure preview origins may not implement SubtleCrypto.
      try { await send('/me/logout', {method:'POST',headers:{Authorization:'Bearer '+token},keepalive:true,redirect:'error'}); }
      catch { /* Always complete the local sign-out. */ }
    }
  }

  async function flush(discover = true) {
    try {
      for (let i = 0; discover && i < storage.length; i++) {
        const key = storage.key(i);
        if (!key?.startsWith(pendingPrefix)) continue;
        const proof = key.slice(pendingPrefix.length);
        if (/^[0-9a-f]{64}$/.test(proof)) pending.set(proof, Number(storage.getItem(key)));
      }
    } catch { /* storage may be disabled */ }
    for (const [proof, expires] of pending) {
      if (!(expires > Date.now())) {
        pending.delete(proof);
        try { storage.removeItem(pendingPrefix + proof); } catch { /* best effort */ }
      } else await deliver(proof);
    }
  }
  return { revoke, flush };
}
