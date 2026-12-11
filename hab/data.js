import { gridCenter } from './geodesy.js';
export const DAY = 86400000,
  LIMIT = 5000;
const bands = [-1, 0, 1, 3, 5, 7, 10, 14, 18, 21, 24, 28, 50, 70, 144, 432, 1296];
function identifier(value) {
  if (typeof value !== 'string' || !/^[A-Z0-9][A-Z0-9/-]{0,15}$/.test(value))
    throw Error('Invalid radio identifier');
  return value;
}
export function validateRange(start, end, maxDays = 120) {
  if (
    ![start, end].every(Number.isSafeInteger) ||
    start < 0 ||
    end <= start ||
    end - start > maxDays * DAY ||
    end > Date.now() + DAY
  )
    throw Error('Choose a valid UTC range of up to ' + maxDays + ' days.');
}
export function sondeUrl(f, start, end) {
  validateRange(start, end);
  const url = new URL(
    'https://api.v2.sondehub.org/amateur/telemetry/' + encodeURIComponent(identifier(f.payload)),
  );
  url.search = new URLSearchParams({
    last: Math.ceil((end - start) / 1000),
    datetime: new Date(end).toISOString(),
    format: 'json',
  });
  return url;
}
function sequenceInRange(f, start, end) {
  return (f.verifiedSequence ?? []).filter((slot) => {
    const time = Date.parse(slot.utc);
    if (!Number.isFinite(time) || !gridCenter(slot.grid))
      throw Error('Invalid configured telemetry slot');
    identifier(slot.call);
    return time >= start && time < end;
  });
}
export function wsprUrl(f, start, end, summary = false, cursor = null) {
  validateRange(start, end, summary ? 120 : 7);
  if (!bands.includes(f.band)) throw Error('Invalid WSPR band');
  const fields = summary
    ? 'count() AS spots, uniqExact(rx_sign) AS stations'
    : 'toString(id) AS spot_id,toUnixTimestamp(time) AS seconds,band,tx_sign,tx_loc,rx_sign,rx_loc,frequency,drift,snr,power,distance';
  const order = summary ? '' : ' ORDER BY time,id LIMIT ' + (LIMIT + 1);
  const call = identifier(f.callsign);
  const lower = Math.floor(start / 1000);
  const upper = Math.ceil(end / 1000);
  const matches = [`tx_sign='${call}'`];
  for (const slot of sequenceInRange(f, start, end)) {
    if (slot.call !== call)
      matches.push(
        `(tx_sign='${slot.call}' AND tx_loc='${slot.grid}' AND time=toDateTime(${Date.parse(slot.utc) / 1000},'UTC'))`,
      );
  }
  let after = '';
  if (cursor) {
    if (
      !Number.isSafeInteger(cursor.seconds) ||
      cursor.seconds < lower ||
      cursor.seconds >= upper ||
      typeof cursor.id !== 'string' ||
      !/^\d{1,20}$/.test(cursor.id) ||
      BigInt(cursor.id) > 18446744073709551615n
    )
      throw Error('Invalid reception page cursor');
    after = ` AND (time,id)>(toDateTime(${cursor.seconds},'UTC'),toUInt64('${cursor.id}'))`;
  }
  const sql = `SELECT ${fields} FROM wspr.rx WHERE band=${f.band} AND (${matches.join(' OR ')})
    AND time>=toDateTime(${lower},'UTC') AND time<toDateTime(${upper},'UTC')${after}${order} FORMAT JSON`;
  const url = new URL('https://db1.wspr.live/');
  url.search = new URLSearchParams({ query: sql });
  return url;
}
function number(v, min = -Infinity, max = Infinity) {
  if (typeof v !== 'number' && !(typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v))) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}
export function telemetry(rows, flight, start, end) {
  if (!Array.isArray(rows)) throw Error('Unexpected SondeHub response');
  const points = new Map();
  for (const r of rows) {
    if (
      !r ||
      r.payload_callsign !== flight.payload ||
      typeof r.datetime !== 'string' ||
      !/(Z|[+-]\d\d:\d\d)$/i.test(r.datetime)
    )
      continue;
    const t = Date.parse(r.datetime),
      lat = number(r.lat, -90, 90),
      lon = number(r.lon, -180, 180);
    if (
      !Number.isFinite(t) ||
      t < start ||
      t >= end ||
      lat === null ||
      lon === null ||
      points.has(t)
    )
      continue;
    const c = String(r.comment ?? '').slice(0, 512);
    const speedKt = number(c.match(/(?:^| )(\d+)kt\b/)?.[1], 0, 250);
    const vel = number(r.vel_h, 0, 150);
    points.set(t, {
      t,
      lat,
      lon,
      alt: number(r.alt, -500, 60000),
      speed:
        number(r.speed, 0, 540) ??
        (vel !== null ? vel * 3.6 : speedKt === null ? null : speedKt * 1.852),
      heading: number(r.heading, 0, 360),
      temperature: number(r.ext_temperature, -120, 100),
      sensorTemp: number(r.temp ?? c.match(/(?:^| )(-?\d+)hC\b/)?.[1], -120, 100),
      voltage: number(r.batt ?? c.match(/(?:^| )(\d+(?:\.\d+)?)V\b/)?.[1], 0, 50),
      grid: c.match(/\b([A-R]{2}\d{2}[A-X]{2})\b/i)?.[1] ?? null,
    });
  }
  return [...points.values()].sort((a, b) => a.t - b.t);
}
export function spots(json, f, start, end) {
  if (!Array.isArray(json?.data)) throw Error('Unexpected WSPR response');
  const rows = new Map();
  const slots = sequenceInRange(f, start, end);
  for (const r of json.data.slice(0, LIMIT)) {
    if (
      !r ||
      r.band !== f.band ||
      !/^\d{1,20}$/.test(r.spot_id) ||
      typeof r.rx_sign !== 'string' ||
      !/^[A-Z0-9/-]{1,24}$/i.test(r.rx_sign)
    )
      continue;
    const seconds = number(r.seconds, 0);
    if (seconds === null) continue;
    const t = seconds * 1000;
    if (t < start || t >= end) continue;
    const verified = slots.some(
      (slot) => slot.call === r.tx_sign && slot.grid === r.tx_loc && Date.parse(slot.utc) === t,
    );
    if (!verified && r.tx_sign !== f.callsign) continue;
    const row = {
      association: verified ? 'Verified slot/grid' : 'Callsign match',
      id: String(r.spot_id),
      t,
      band: r.band,
      tx: r.tx_sign,
      rx: r.rx_sign,
    };
    for (const key of ['frequency', 'drift', 'snr', 'power', 'distance']) row[key] = number(r[key]);
    for (const k of ['tx', 'rx'])
      row[k + 'Grid'] = gridCenter(r[k + '_loc']) ? r[k + '_loc'].toUpperCase() : null;
    rows.set(row.id, row);
  }
  return { rows: [...rows.values()], limited: json.data.length > LIMIT };
}
