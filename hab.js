import 'bootstrap/dist/css/bootstrap.min.css';
import './hab.css';
import flights from './hab/flights.json';
import { DAY, LIMIT, validateRange, sondeUrl, wsprUrl, telemetry, spots } from './hab/data.js';
import { acquire } from './hab/cache.js';
import { trackStats, locator } from './hab/geodesy.js';
import { flightMap } from './hab/map.js';
import { chartPanel, metricNames } from './hab/charts.js';
import { allReports } from './hab/wspr-export.js';
import { serialize } from './hab/export.js';
import { receptionTable, rfStats } from './hab/receptions.js';

const el = (id) => document.getElementById(id);
const utc = (t) => new Date(t).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
const date = (t) => new Date(t).toISOString().slice(0, 10);
const fmt = (v, d = 0) =>
  v == null ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: d });
const unit = (v, u, d = 0) => (v == null ? '—' : fmt(v, d) + ' ' + u);
const map = flightMap(inspectFix),
  table = receptionTable(),
  telChart = chartPanel(el('telChart')),
  rfChart = chartPanel(el('rfChart'));
let focus, focusRequest;
let active,
  model,
  playTimer,
  autoTimer,
  pending = false;
flights.forEach((f, i) => el('flight').add(new Option(f.payload + ' · ' + f.name, i)));
for (const [i, [key, name]] of Object.entries(metricNames).entries())
  el(i < 6 ? 'metric' : 'rfMetric').add(new Option(name, key));
function stop() {
  clearInterval(playTimer);
  playTimer = null;
  el('play').textContent = 'Play';
}
function frame() {
  const p = model?.points[Number(el('slider').value)];
  map.at(p);
  el('frame').value = p ? utc(p.t) : 'No telemetry fixes';
}
function focusReports() {
  const rows = focus?.rows ?? model.rows;
  table.update(rows);
  el('rfStats').textContent =
    (focus?.limited || (!focus && model.limited)
      ? 'Report limit reached. Results may be partial. '
      : '') + rfStats(rows);
  charts();
}

async function inspectFix(point = model?.points[Number(el('slider').value)]) {
  if (!point) return;
  stop();
  focusRequest?.abort();
  const request = new AbortController();
  focusRequest = request;
  const window = 10 * 60000;
  const selected = {
    point,
    start: Math.max(model.start, point.t - window),
    end: Math.min(model.end, point.t + window + 1),
    rows: [],
    loading: false,
  };
  focus = selected;
  el('slider').value = model.points.indexOf(point);
  frame();
  el('clearFix').hidden = false;
  el('fixStatus').hidden = false;
  const context = 'Fix ' + utc(point.t) + ' · RF reports within ±10 minutes of the fix';
  el('fixStatus').textContent = context;
  if (!model.f.sources.includes('wspr')) {
    focusReports();
    return;
  }
  selected.loading = true;
  focusReports();
  try {
    const result = await acquire(wsprUrl(model.f, selected.start, selected.end), request.signal);
    if (request.signal.aborted) return;
    Object.assign(selected, spots(result.data, model.f, selected.start, selected.end));
    el('fixStatus').textContent = context + ' · ' + result.status;
  } catch (error) {
    if (request.signal.aborted) return;
    el('fixStatus').textContent = context + ' · WSPR.live failed · ' + error.message;
  }
  selected.loading = false;
  focusReports();
}

function clearFix() {
  focusRequest?.abort();
  focus = null;
  el('clearFix').hidden = true;
  el('fixStatus').hidden = true;
}

function charts() {
  if (!model) return;
  const { start, end, points, stats } = model;
  const rows = focus?.rows ?? model.rows;
  el('zoom').disabled = Boolean(focus);
  const width = Math.min(end - start, Number(el('zoom').value) * 3600000 || end - start);
  el('pan').disabled = Boolean(focus) || width >= end - start;
  const from = focus?.start ?? start + ((end - start - width) * Number(el('pan').value)) / 100,
    through = focus?.end ?? from + width;
  const within = (r) => r.t >= from && r.t < through;
  const key = el('metric').value;
  const fallback = new Map(stats.legs.map((l) => [l.b.t, l[key]]));
  const kinematic = key === 'speed' || key === 'heading';
  const samples = (focus ? [focus.point] : points)
    .filter(within)
    .map((p) => (kinematic && p[key] == null ? { ...p, [key]: fallback.get(p.t) ?? null } : p));
  const ok = telChart(key, samples, from, through, stats.legs);
  el('telNote').textContent = ok
    ? kinematic
      ? focus
        ? fmt(samples[0][key], 1) + ' · Recorded or track-derived'
        : 'Reported where available, otherwise derived from track legs'
      : focus
        ? metricNames[key] + ' · ' + fmt(samples[0][key], 2)
        : 'Decoded observations · UTC'
    : 'No measurements in this window';
  const rf = rfChart(el('rfMetric').value, rows.filter(within), from, through);
  el('rfNote').textContent = focus?.loading
    ? 'Loading reports near selected fix'
    : !focus && model.aggregate
      ? 'Choose up to seven days for individual reports'
      : rf
        ? 'Individual reception reports · UTC'
        : 'No measurements in this window';
}
function render() {
  const { f, points, rows, stats, limited, counts } = model,
    p = points.at(-1);
  const historical = Boolean(f.endDate && Date.parse(f.endDate) + DAY < Date.now());
  const hours = p ? (Date.now() - p.t) / 3600000 : null;
  el('state').textContent = historical
    ? 'Historical flight'
    : !p
      ? 'Unknown'
      : hours > 2
        ? 'Stale telemetry'
        : 'Recent telemetry';
  const leg = stats.legs.at(-1),
    last = leg?.b === p ? leg : null;
  const speed = p?.speed ?? last?.speed,
    heading = p?.heading ?? last?.heading;
  const alt = points.map((p) => p.alt).filter((v) => v !== null);
  const span = points.length > 1 ? p.t - points[0].t : null;
  const data = {
    'Latest fix (UTC)': p ? utc(p.t).slice(0, 16) : '—',
    Position: p ? p.lat.toFixed(3) + '°, ' + p.lon.toFixed(3) + '°' : '—',
    Maidenhead: p ? (p.grid ?? locator(p.lat, p.lon)) : '—',
    Altitude: p?.alt != null ? fmt(p.alt * 3.28084) + ' ft / ' + fmt(p.alt) + ' m' : '—',
    ['Ground speed' + (p?.speed == null && speed != null ? ' (derived)' : '')]:
      speed != null ? fmt(speed / 1.852) + ' kt / ' + fmt(speed) + ' km/h' : '—',
    ['Heading' + (p?.heading == null && heading != null ? ' (derived)' : '')]: unit(heading, '°'),
    'Outside temperature': unit(p?.temperature, '°C', 1),
    'Sensor temperature': unit(p?.sensorTemp, '°C', 1),
    'Battery voltage': unit(p?.voltage, 'V', 2),
    'Observed duration': span == null ? '—' : unit(span / 3600000, 'h', 1),
    'Observed track': stats.legs.length ? unit(stats.km, 'km') : '—',
    'Excluded track legs': points.length ? String(stats.gaps) : '—',
    'Net longitude / circuits': stats.legs.length
      ? fmt(stats.degrees, 1) + '° / ' + fmt(stats.circuits, 2)
      : '—',
    'Altitude min / avg / max': alt.length
      ? [
          alt.reduce((a, b) => Math.min(a, b)),
          alt.reduce((a, b) => a + b, 0) / alt.length,
          alt.reduce((a, b) => Math.max(a, b)),
        ]
          .map((n) => fmt(n))
          .join(' / ') + ' m'
      : '—',
    'Candidate spots / stations': counts
      ? fmt(counts.spots) + ' / ' + fmt(counts.stations) + (limited ? '*' : '')
      : '—',
    'Latest telemetry age':
      hours === null ? '—' : hours > 48 ? unit(hours / 24, 'days') : unit(hours, 'h', 1),
  };
  el('summary').replaceChildren(
    ...Object.entries(data).flatMap(([k, v]) =>
      ['dt', 'dd'].map((tag, i) =>
        Object.assign(document.createElement(tag), { textContent: i ? v : k }),
      ),
    ),
  );
  map.update(f, points, stats, rows);
  el('slider').max = Math.max(0, points.length - 1);
  el('slider').value = focus ? points.indexOf(focus.point) : el('slider').max;
  el('focusFix').disabled = !points.length;
  el('play').disabled = el('slider').disabled = points.length < 2;
  frame();
  focusReports();
}
async function refresh(force = false, automatic = false) {
  const f = flights[el('flight').value];
  const start = Math.max(
    Date.parse(el('start').value),
    f.launchTime ? Date.parse(f.launchTime) : 0,
  );
  const end = Math.min(Date.parse(el('end').value) + DAY, Date.now());
  try {
    validateRange(start, end);
    if (el('start').value < f.launchDate || (f.endDate && el('end').value > f.endDate))
      throw Error('Choose dates inside the configured flight.');
  } catch (e) {
    el('error').textContent = e.message;
    return;
  }
  clearFix();
  active?.abort();
  active = new AbortController();
  const signal = active.signal;
  pending = true;
  stop();
  const previous = model;
  const keepTelemetry =
    automatic &&
    previous?.f === f &&
    previous.start === start &&
    date(previous.end - 1) === date(end - 1);
  el('error').textContent = '';
  model = {
    f,
    start,
    end,
    points: [],
    stats: trackStats([]),
    rows: [],
    counts: null,
    limited: false,
    aggregate: end - start > 7 * DAY,
  };
  const m = model,
    stamps = [];
  if (keepTelemetry) {
    m.points = previous.points;
    m.stats = previous.stats;
    m.telemetryStamp = previous.telemetryStamp;
    if (m.telemetryStamp) stamps.push(m.telemetryStamp);
  }
  el('retrieved').textContent = stamps.length ? 'Last retrieval · ' + utc(stamps[0]) : '';
  if (!keepTelemetry) el('sondeStatus').textContent = 'SondeHub · loading';
  el('wsprStatus').textContent = 'WSPR.live · loading';
  render();
  async function load(source, status, name, getUrl, apply) {
    if (!f.sources.includes(source)) {
      el(status).textContent = name + ' · disabled';
      return;
    }
    try {
      const result = await acquire(getUrl(), signal, {
        force,
        ttl: end < Date.now() - DAY ? 7 * DAY : 900000,
      });
      if (signal.aborted) return;
      const n = apply(result.data);
      if (source === 'sondehub') m.telemetryStamp = result.stamp;
      stamps.push(result.stamp);
      el('retrieved').textContent = 'Last retrieval · ' + utc(Math.max(...stamps));
      el(status).textContent = name + ' · ' + result.status + ' · ' + n;
      render();
    } catch (e) {
      if (!signal.aborted) el(status).textContent = name + ' · Failed · ' + e.message;
    }
  }
  await Promise.all([
    keepTelemetry
      ? Promise.resolve()
      : load(
          'sondehub',
          'sondeStatus',
          'SondeHub',
          () => sondeUrl(f, start, end),
          (data) => {
            m.points = telemetry(data, f, start, end);
            m.stats = trackStats(m.points);
            return m.points.length + ' fixes';
          },
        ),
    load(
      'wspr',
      'wsprStatus',
      'WSPR.live',
      () => wsprUrl(f, start, end, m.aggregate),
      (data) => {
        if (m.aggregate) {
          const r = data?.data?.[0];
          if (
            !r ||
            ![r.spots, r.stations].every((n) => /^\d+$/.test(n) && Number.isSafeInteger(Number(n)))
          )
            throw Error('Invalid WSPR totals');
          m.counts = { spots: Number(r.spots), stations: Number(r.stations) };
        } else {
          Object.assign(m, spots(data, f, start, end));
          m.counts = { spots: m.rows.length, stations: new Set(m.rows.map((r) => r.rx)).size };
        }
        return m.counts.spots + (m.limited ? '+' : '') + ' reports';
      },
    ),
  ]);
  if (!signal.aborted) pending = false;
}
function selectFlight(full = false) {
  const f = flights[el('flight').value],
    latest = f.endDate ?? date(Date.now());
  for (const id of ['start', 'end']) {
    el(id).min = f.launchDate;
    el(id).max = latest;
  }
  el('end').value = full ? latest : f.endDate ? f.launchDate : latest;
  el('start').value = full
    ? date(Math.max(Date.parse(f.launchDate), Date.parse(latest) - 119 * DAY))
    : el('end').value;
  el('flightReport').replaceChildren();
  if (f.flightReport) {
    const link = document.createElement('a');
    link.href = f.flightReport.source;
    link.textContent = 'Operator flight report';
    el('flightReport').append(
      link,
      ' · ' + f.flightReport.durationDays + ' days · ' + f.flightReport.circuits + ' circuits',
    );
  }
  el('subtitle').textContent =
    f.organization + '  ·  ' + f.payload + '  ·  ' + f.bandLabel + ' WSPR';
  refresh();
}
el('controls').onsubmit = (e) => {
  e.preventDefault();
  refresh(true);
};
el('whole').onclick = () => selectFlight(true);
el('flight').onchange = () => selectFlight();
for (const id of ['start', 'end']) el(id).onchange = () => refresh();
for (const id of ['metric', 'rfMetric', 'zoom', 'pan']) el(id).oninput = charts;
el('summaryToggle').onclick = () => {
  const body = el('summaryBody');
  body.hidden = !body.hidden;
  el('summaryToggle').setAttribute('aria-expanded', String(!body.hidden));
  el('summaryToggle').textContent = body.hidden ? 'Flight summary ▸' : 'Flight summary ▾';
};
el('focusFix').onclick = () => inspectFix();
el('clearFix').onclick = () => {
  clearFix();
  focusReports();
};
el('slider').oninput = () => {
  if (focus) {
    clearFix();
    focusReports();
  }
  stop();
  frame();
};
el('play').onclick = () => {
  if (playTimer) {
    stop();
    return;
  }
  if (focus) {
    clearFix();
    focusReports();
  }
  if (el('slider').value === el('slider').max) el('slider').value = 0;
  frame();
  el('play').textContent = 'Pause';
  playTimer = setInterval(() => {
    el('slider').stepUp();
    frame();
    if (focus) {
      clearFix();
      focusReports();
    }
    if (el('slider').value === el('slider').max) stop();
  }, 250);
};
el('auto').onchange = () => {
  clearInterval(autoTimer);
  const minutes = Number(el('auto').value);
  if (minutes)
    autoTimer = setInterval(() => {
      if (!pending && !focus && !exportRequest && !document.hidden) refresh(false, true);
    }, minutes * 60000);
};
el('fullscreen').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await el('mapPanel').requestFullscreen();
  } catch {
    el('error').textContent = 'Full screen is unavailable in this browser.';
  }
};
document.onfullscreenchange = () => {
  el('fullscreen').textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen';
};
let exportRequest;
el('cancelExport').onclick = () => exportRequest?.abort();
el('download').onclick = async () => {
  exportRequest = new AbortController();
  const signal = AbortSignal.any([active.signal, exportRequest.signal]);
  el('download').disabled = true;
  const status = el('exportStatus');
  status.textContent = '';
  try {
    const all = el('dataset').value === 'all';
    const kind = all ? 'receptions' : el('dataset').value,
      format = el('format').value.toLowerCase();
    let rows = kind === 'telemetry' ? model.points : table.filtered();
    if (all) {
      if (!model.f.sources.includes('wspr')) throw Error('WSPR.live is disabled for this flight.');
      if (!model.aggregate && !model.limited && model.counts) rows = model.rows;
      else {
        el('cancelExport').hidden = false;
        rows = await allReports(
          model,
          signal,
          (n) => (status.textContent = 'Reading reports · ' + fmt(n)),
        );
      }
    }
    signal.throwIfAborted();
    if (!rows.length) {
      status.textContent = 'No matching rows to export.';
      return;
    }
    const contents = serialize(
      format,
      kind,
      rows,
      model.f,
      kind === 'receptions' && !all && focus ? focus.start : model.start,
      kind === 'receptions' && !all && focus ? focus.end : model.end,
      kind === 'receptions' && !all && (focus?.limited ?? model.limited),
    );
    const url = URL.createObjectURL(
      new Blob([contents], {
        type: {
          json: 'application/json',
          geojson: 'application/geo+json',
          csv: 'text/csv',
          kml: 'application/vnd.google-earth.kml+xml',
        }[format],
      }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = [model.f.payload, date(model.start), kind].join('-') + '.' + format;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status.textContent = fmt(rows.length) + ' rows exported';
  } catch (e) {
    status.textContent = signal.aborted ? 'Export cancelled' : e.message;
  } finally {
    el('download').disabled = false;
    el('cancelExport').hidden = true;
    exportRequest = null;
  }
};
selectFlight();
