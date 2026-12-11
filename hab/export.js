import { gridCenter } from './geodesy.js';
const xml = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c],
  );
const csv = (v) => {
  let s = String(v ?? '');
  if (typeof v === 'string' && /^[=+@\-\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
};
export function serialize(format, kind, records, flight, start, end, limited = false) {
  const rf = kind === 'receptions';
  const metadata = {
    flight: flight.payload,
    source: rf ? 'WSPR.live / WSPRnet' : 'SondeHub Amateur',
    dataset: kind,
    startUTC: new Date(start).toISOString(),
    endExclusiveUTC: new Date(end).toISOString(),
    rowLimitReached: limited,
    position: rf ? 'Grid cell centers; see association per report' : 'Decoded payload position',
    units: rf
      ? 'frequency Hz, drift source units, snr dB, power dBm, distance km, band MHz code'
      : 'lat/lon degrees, alt m, speed km/h, heading degrees, temperature and sensorTemp °C, voltage V',
  };
  const rows = records.map(({ t, ...r }) => ({ utc: new Date(t).toISOString(), ...r }));
  if (format === 'json') return JSON.stringify({ metadata, rows }, null, 2);
  if (format === 'csv') {
    const keys = rf
      ? [
          'utc',
          'id',
          'band',
          'tx',
          'txGrid',
          'rx',
          'rxGrid',
          'association',
          'frequency',
          'drift',
          'snr',
          'power',
          'distance',
        ]
      : [
          'utc',
          'lat',
          'lon',
          'alt',
          'speed',
          'heading',
          'temperature',
          'sensorTemp',
          'voltage',
          'grid',
        ];
    return [
      [...Object.keys(metadata), ...keys],
      ...rows.map((r) => [...Object.values(metadata), ...keys.map((k) => r[k])]),
    ]
      .map((line) => line.map(csv).join(','))
      .join('\r\n');
  }
  const features = rows.map((r) => {
    const p = rf ? gridCenter(r.rxGrid) : r;
    return {
      type: 'Feature',
      properties: r,
      geometry: p
        ? {
            type: 'Point',
            coordinates: !rf && r.alt != null ? [p.lon, p.lat, r.alt] : [p.lon, p.lat],
          }
        : null,
    };
  });
  if (format === 'geojson')
    return JSON.stringify({ type: 'FeatureCollection', metadata, features });
  if (format !== 'kml') throw Error('Unknown export format');
  const props = (r) =>
    '<ExtendedData>' +
    Object.entries(r)
      .map(([k, v]) => '<Data name="' + xml(k) + '"><value>' + xml(v ?? '') + '</value></Data>')
      .join('') +
    '</ExtendedData>';
  return (
    '<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>' +
    xml(flight.payload) +
    '</name>' +
    props(metadata) +
    features
      .map(
        ({ properties: r, geometry: g }) =>
          '<Placemark><TimeStamp><when>' +
          r.utc +
          '</when></TimeStamp>' +
          props(r) +
          (g
            ? '<Point>' +
              (g.coordinates.length === 3 ? '<altitudeMode>absolute</altitudeMode>' : '') +
              '<coordinates>' +
              g.coordinates.join(',') +
              '</coordinates></Point>'
            : '') +
          '</Placemark>',
      )
      .join('') +
    '</Document></kml>'
  );
}
