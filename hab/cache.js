// Cache Storage handles larger historical responses without blocking the UI.
const bucket = 'w1jp-hab-v1';
export const fresh = (stamp, ttl, now = Date.now()) =>
  Number.isFinite(stamp) && stamp > 0 && now >= stamp && now - stamp < ttl;
export async function acquire(url, signal, { force = false, ttl = 900000 } = {}) {
  let cache, saved, stamp;
  try {
    cache = await caches.open(bucket);
    saved = await cache.match(url);
    stamp = Number(saved?.headers.get('x-retrieved'));
  } catch {
    /* Storage may be disabled. */
  }
  if (!force && saved && fresh(stamp, ttl))
    return { data: await saved.json(), stamp, status: 'Cached' };
  let error;
  for (let i = 0; i < 3; i++) {
    signal.throwIfAborted();
    try {
      const res = await fetch(url, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(25000)]),
        credentials: 'omit',
      });
      if (!res.ok) throw Object.assign(Error('HTTP ' + res.status), { status: res.status });
      const data = await res.json();
      stamp = Date.now();
      try {
        if (cache) {
          const keys = await cache.keys();
          if (keys.length >= 16) await cache.delete(keys[0]);
          await cache.put(
            url,
            new Response(JSON.stringify(data), { headers: { 'x-retrieved': String(stamp) } }),
          );
        }
      } catch {
        /* Quota errors do not invalidate a successful response. */
      }
      return { data, stamp, status: 'Retrieved' };
    } catch (e) {
      signal.throwIfAborted();
      error = e;
      if (e.status === 429 || (e.status && e.status < 500) || i === 2) break;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** i));
    }
  }
  if (saved)
    return {
      data: await saved.json(),
      stamp: Number(saved.headers.get('x-retrieved')),
      status: 'Offline cache · ' + error.message,
    };
  throw error;
}
