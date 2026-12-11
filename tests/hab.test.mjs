import test from 'node:test';
import assert from 'node:assert/strict';
import { gridCenter, locator, deltaLon, inverse, trackStats, splitLine } from '../hab/geodesy.js';
import { DAY, telemetry, spots, sondeUrl, wsprUrl, validateRange } from '../hab/data.js';
import { fresh, acquire } from '../hab/cache.js';
import { serialize } from '../hab/export.js';
import { isDay } from '../hab/solar.js';

// Synthetic frames and reception reports, solely for regression testing.
const f = { payload: 'TEST-1', callsign: 'TEST', band: 21 };
const start = Date.parse('2026-02-18T00:00Z'),
  end = start + DAY;
const frame = (offset, extra = {}) => ({
  payload_callsign: f.payload,
  datetime: new Date(start + offset).toISOString(),
  lat: 1,
  lon: 2,
  alt: 0,
  ...extra,
});
const spot = {
  spot_id: '18446744073709551610',
  seconds: start / 1000,
  tx_sign: 'TEST',
  rx_sign: 'RX-1',
  band: 21,
  frequency: '21096100',
  tx_loc: 'FN20',
  rx_loc: 'FN31aa',
  snr: -15,
  drift: -1,
  power: 10,
  distance: 130,
};
test('normalizes chronological UTC positions and preserves valid zeros', () => {
  const rows = [
    frame(60000, { vel_h: 10 }),
    frame(0, { comment: '3.95V 25kt -13hC' }),
    frame(0),
    frame(20, { lat: null }),
    frame(2, { datetime: 'bad' }),
    frame(2, { lon: 181 }),
    frame(2, { payload_callsign: 'OTHER' }),
    frame(DAY),
  ];
  const p = telemetry(rows, f, start, end);
  assert.deepEqual(
    p.map((r) => r.t),
    [start, start + 60000],
  );
  assert.equal(p[0].alt, 0);
  assert.ok(Math.abs(p[0].speed - 46.3) < 1e-10);
  assert.equal(p[1].speed, 36);
  assert.equal(p[0].voltage, 3.95);
  assert.equal(p[0].sensorTemp, -13);
  assert.equal(p[0].temperature, null);
  assert.throws(() => telemetry({}, f, start, end));
});
test('parses reports by unique UInt64 identifier with bounded fields', () => {
  const { rows } = spots(
    { data: [spot, spot, { ...spot, rx_sign: '<img>' }, { ...spot, tx_sign: 'OTHER' }] },
    f,
    start,
    end,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, spot.spot_id);
  assert.equal(rows[0].frequency, 21096100);
  assert.equal(rows[0].rxGrid, 'FN31AA');
  assert.throws(() => spots({}, f, start, end));
});
test('grid center and precision round-trip at field, square and subsquare resolution', () => {
  assert.deepEqual(gridCenter('AA00'), { lat: -89.5, lon: -179, width: 2, height: 1 });
  for (const code of ['FN', 'FN20', 'FN20ab', 'RR99xx', 'AA00aa', 'FN20ab34']) {
    const p = gridCenter(code);
    assert.equal(locator(p.lat, p.lon).slice(0, code.length), code.slice(0, 6).toUpperCase());
  }
  assert.equal(gridCenter('FN20AA').width, 2 / 24);
  assert.equal(gridCenter('XX99'), null);
});
test('great-circle distance, bearing and short dateline splits in both directions', () => {
  const a = { lat: 0, lon: 179 },
    b = { lat: 0, lon: -179 };
  assert.ok(Math.abs(inverse(a, b).km - 222.39) < 0.1);
  assert.equal(inverse(a, b).heading, 90);
  assert.equal(deltaLon(a.lon, b.lon), 2);
  assert.equal(deltaLon(b.lon, a.lon), -2);
  for (const [p, q] of [
    [a, b],
    [b, a],
  ])
    for (const [l, r] of splitLine(p, q)) assert.ok(Math.abs(l[1] - r[1]) <= 180);
  assert.ok(splitLine({ lat: 1, lon: 180 }, { lat: 2, lon: -180 }).flat(2).every(Number.isFinite));
});
test('unwrapped signed progress counts circuits including reverse travel', () => {
  const pts = Array.from({ length: 37 }, (_, i) => ({
    lat: 0,
    lon: ((i * 10 + 180) % 360) - 180,
    t: start + i * 8 * 3600000,
  }));
  const s = trackStats(pts);
  assert.equal(s.circuits, 1);
  assert.equal(s.degrees, 360);
  const reverse = [
    ...pts,
    ...pts
      .slice(0, -1)
      .reverse()
      .map((p, i) => ({ ...p, t: pts.at(-1).t + (i + 1) * 8 * 3600000 })),
  ];
  assert.equal(trackStats(reverse).circuits, 0);
});
test('excludes implausible jumps and long gaps', () => {
  const a = { lat: 0, lon: 0, t: start };
  assert.deepEqual(trackStats([a, { ...a, lon: 100, t: start + 1000 }, { ...a, t: end + 2000 }]), {
    km: 0,
    degrees: 0,
    circuits: 0,
    gaps: 2,
    legs: [],
  });
});
test('bounds UTC queries and rejects injected identifiers, dates and bands', () => {
  assert.equal(sondeUrl(f, start, end).searchParams.get('last'), '86400');
  assert.match(wsprUrl(f, start, end).searchParams.get('query'), /LIMIT 5001/);
  assert.match(wsprUrl(f, start, start + 10 * DAY, true).searchParams.get('query'), /uniqExact/);
  for (const v of [{ callsign: "A' OR 1=1" }, { band: '21 OR 1=1' }])
    assert.throws(() => wsprUrl({ ...f, ...v }, start, end));
  assert.throws(() => wsprUrl(f, start, start + 8 * DAY));
  assert.throws(() => sondeUrl({ ...f, payload: '../x' }, start, end));
  assert.throws(() => validateRange(NaN, end));
  assert.throws(() => validateRange(end, start));
});
test('separate attributed exports with UTC, correct axis order, quoting and missing altitude', () => {
  const rows = telemetry([frame(0, { alt: null })], f, start, end);
  const exp = (fmt, kind = 'telemetry', r = rows) => serialize(fmt, kind, r, f, start, end);
  assert.equal(JSON.parse(exp('json')).rows[0].utc, new Date(start).toISOString());
  assert.deepEqual(JSON.parse(exp('geojson')).features[0].geometry.coordinates, [2, 1]);
  assert.match(exp('kml'), /<coordinates>2,1<\/coordinates>/);
  assert.match(exp('csv'), /"source"/);
  const reports = spots({ data: [spot] }, f, start, end).rows;
  assert.match(exp('csv', 'receptions', reports), /WSPR.live/);
  assert.match(exp('kml', 'receptions', [{ ...reports[0], rx: '<&' }]), /&lt;&amp;/);
  assert.match(exp('csv', 'receptions', [{ ...reports[0], rx: '=danger' }]), /"'=danger"/);
});
test('cache TTL excludes expired and future entries; cancellation wins', async () => {
  assert.ok(fresh(1000, 100, 1099));
  assert.equal(fresh(1000, 100, 1100), false);
  assert.equal(fresh(1000, 100, 999), false);
  await assert.rejects(acquire('https://example.invalid', AbortSignal.abort()), {
    name: 'AbortError',
  });
});
test('receiver day and night vary with longitude at the same UTC', () => {
  const noon = Date.parse('2026-03-20T12:00Z');
  assert.ok(isDay(noon, { lat: 0, lon: 0 }));
  assert.equal(isDay(noon, { lat: 0, lon: 180 }), false);
});

test('encoded calls match only the independently documented time and grid', () => {
  const flight = {
    ...f,
    verifiedSequence: [{ utc: new Date(start).toISOString(), call: '1A2ABC', grid: 'FN20' }],
  };
  const encoded = { ...spot, tx_sign: '1A2ABC' };
  const result = spots(
    {
      data: [
        encoded,
        { ...encoded, seconds: encoded.seconds + 120 },
        { ...encoded, tx_loc: 'FN21' },
      ],
    },
    flight,
    start,
    end,
  );
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].association, 'Verified slot/grid');
  assert.match(wsprUrl(flight, start, end).searchParams.get('query'), /1A2ABC/);
  assert.doesNotMatch(wsprUrl(flight, end, end + DAY).searchParams.get('query'), /1A2ABC/);
  assert.throws(() =>
    wsprUrl(
      {
        ...f,
        verifiedSequence: [{ utc: new Date(start).toISOString(), call: "' OR 1", grid: 'FN20' }],
      },
      start,
      end,
    ),
  );
});

test('reception export cursor keeps full 64-bit precision and rejects invalid bounds', () => {
  const cursor = { seconds: start / 1000, id: '18446744073709551610' };
  const url = wsprUrl(f, start, end, false, cursor);
  assert.match(url.searchParams.get('query'), /toUInt64\('18446744073709551610'\)/);
  for (const bad of [
    { ...cursor, id: "1' OR 2" },
    { ...cursor, id: '99999999999999999999' },
    { ...cursor, seconds: 0 },
  ])
    assert.throws(() => wsprUrl(f, start, end, false, bad));
});

test('an expired response survives rate limiting with its original retrieval time', async (ctx) => {
  const stamp = Date.now() - 10000;
  const cached = new Response('[1]', { headers: { 'x-retrieved': String(stamp) } });
  ctx.mock.method(globalThis, 'fetch', async () => new Response('', { status: 429 }));
  const prior = globalThis.caches;
  globalThis.caches = { open: async () => ({ match: async () => cached.clone() }) };
  try {
    const result = await acquire(
      new URL('https://example.invalid/'),
      new AbortController().signal,
      { ttl: 100 },
    );
    assert.deepEqual(result.data, [1]);
    assert.equal(result.stamp, stamp);
    assert.match(result.status, /Offline cache.*429/);
    assert.equal(globalThis.fetch.mock.callCount(), 1);
  } finally {
    if (prior) globalThis.caches = prior;
    else delete globalThis.caches;
  }
});
