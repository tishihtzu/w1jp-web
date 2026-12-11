import { acquire } from './cache.js';
import { DAY, LIMIT, wsprUrl, spots } from './data.js';

// Scan stable (time, UInt64 id) pages inside bounded partitions.
// Keep room for interactive reads within WSPR.live's request budget.
export async function allReports({ f, start, end }, signal, progress) {
  const rows = [];
  let previousRequest = 0;
  for (let lower = start; lower < end; lower += 7 * DAY) {
    const upper = Math.min(end, lower + 7 * DAY);
    let cursor = null;
    do {
      signal.throwIfAborted();
      progress(rows.length);
      const delay = 3500 - (Date.now() - previousRequest);
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      signal.throwIfAborted();
      previousRequest = Date.now();
      const result = await acquire(wsprUrl(f, lower, upper, false, cursor), signal, {
        ttl: upper < Date.now() - DAY ? 7 * DAY : 900000,
      });
      const page = spots(result.data, f, lower, upper);
      rows.push(...page.rows);
      if (rows.length > 100000)
        throw Error('Export exceeds 100,000 reports. Choose a shorter range.');
      if (!page.limited) break;
      const last = result.data.data[LIMIT - 1];
      const next = { seconds: last.seconds, id: last.spot_id };
      if (
        cursor &&
        (next.seconds < cursor.seconds ||
          (next.seconds === cursor.seconds && BigInt(next.id) <= BigInt(cursor.id)))
      )
        throw Error('WSPR page did not advance.');
      cursor = next;
    } while (cursor);
  }
  return rows;
}
