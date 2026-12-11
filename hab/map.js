import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { terminator } from './solar.js';
import land from './land.json';
import { splitLine, gridCenter, locator } from './geodesy.js';

const node = (s) => Object.assign(document.createElement('span'), { textContent: s });
export function flightMap(onSelect) {
  const map = L.map('map', {
    preferCanvas: true,
    minZoom: 0,
    zoomSnap: 0.1,
    worldCopyJump: true,
  }).setView([20, 0], 2);
  // Keep stacking independent of the order in which layers are toggled.
  map.createPane('atlas').style.zIndex = '350';
  map.createPane('telemetryFixes').style.zIndex = '450';
  map.createPane('flightPins').style.zIndex = '600';
  const fixRenderer = L.svg({ pane: 'telemetryFixes' });
  const pinRenderer = L.svg({ pane: 'flightPins' });
  const atlas = L.layerGroup().addTo(map);
  L.geoJSON(land, {
    pane: 'atlas',
    interactive: false,
    style: { color: '#728f98', weight: 0.65, fillColor: '#cbd9d5', fillOpacity: 1 },
  }).addTo(atlas);
  for (let lat = -60; lat <= 60; lat += 30)
    L.polyline(
      [
        [lat, -180],
        [lat, 180],
      ],
      { pane: 'atlas', weight: 0.6, color: '#88a4ac', interactive: false },
    ).addTo(atlas);
  for (let lon = -180; lon <= 180; lon += 30)
    L.polyline(
      [
        [-80, lon],
        [80, lon],
      ],
      { pane: 'atlas', weight: 0.6, color: '#88a4ac', interactive: false },
    ).addTo(atlas);
  const streets = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  });
  atlas.getAttribution = () => 'Natural Earth';
  map.attributionControl.addAttribution('Natural Earth');
  const path = L.layerGroup().addTo(map),
    markers = L.layerGroup().addTo(map),
    receivers = L.layerGroup(),
    links = L.layerGroup(),
    pins = L.layerGroup().addTo(map);
  const sunlight = L.layerGroup();
  let frameTime;
  function solarLayer() {
    sunlight.clearLayers();
    if (frameTime && map.hasLayer(sunlight))
      L.polyline(terminator(frameTime), {
        color: '#6c5879',
        weight: 2,
        dashArray: '5 4',
        interactive: false,
      }).addTo(sunlight);
  }
  map.on('overlayadd', (e) => {
    if (e.layer === sunlight) solarLayer();
  });
  L.control
    .layers(
      { 'World atlas': atlas, OpenStreetMap: streets },
      {
        'Flight path': path,
        'Telemetry fixes': markers,
        'Receiver grid centers': receivers,
        'Reported paths': links,
        'Solar terminator at fix': sunlight,
      },
    )
    .addTo(map);
  L.control.scale({ imperial: false }).addTo(map);
  let cursor;
  function mark(layer, latlon, label, color, radius, onClick) {
    const marker = L.circleMarker(latlon, {
      renderer: layer === pins ? pinRenderer : layer === markers ? fixRenderer : undefined,
      className: onClick ? 'selectable-fix' : undefined,
      color: '#fff',
      weight: 1.5,
      fillColor: color,
      fillOpacity: 1,
      radius,
    })
      .bindPopup(node(label))
      .addTo(layer);
    if (onClick) marker.on('click', onClick);
    return marker;
  }
  function at(p) {
    frameTime = p?.t;
    solarLayer();
    if (cursor && p && cursor.getLatLng().equals([p.lat, p.lon])) return;
    if (cursor) cursor.remove();
    cursor = p
      ? mark(
          pins,
          [p.lat, p.lon],
          new Date(p.t).toISOString() + ' · ' + locator(p.lat, p.lon),
          '#d85225',
          7,
          () => onSelect(p),
        )
      : null;
  }
  map.on('mousemove', (e) => {
    const p = e.latlng.wrap();
    document.querySelector('#coordinates').textContent =
      p.lat.toFixed(2) + '°, ' + p.lng.toFixed(2) + '° · ' + locator(p.lat, p.lng);
  });
  const observer = new ResizeObserver(() => map.invalidateSize());
  observer.observe(map.getContainer());
  return {
    at,
    update(f, points, stats, rows) {
      for (const l of [path, markers, receivers, links, pins]) l.clearLayers();
      cursor = null;
      const bounds = [];
      if (f.launchCoordinates) {
        mark(
          pins,
          f.launchCoordinates,
          'Launch · ' + f.launchLocation + ' (' + f.launchPrecision + ')',
          '#0a6b68',
          6,
        );
        bounds.push(f.launchCoordinates);
      }
      for (const { a, b } of stats.legs) {
        const fraction = (b.t - points[0].t) / (points.at(-1).t - points[0].t);
        L.polyline(splitLine(a, b), {
          color: 'hsl(' + (198 - 174 * fraction) + ' 75% 36%)',
          weight: 2.5,
          dashArray: b.t - a.t > 3600000 ? '4 5' : undefined,
          interactive: false,
        }).addTo(path);
      }
      for (const p of points) {
        bounds.push([p.lat, p.lon]);
        mark(
          markers,
          [p.lat, p.lon],
          new Date(p.t).toISOString() + ' · ' + locator(p.lat, p.lon),
          '#226b87',
          5,
          () => onSelect(p),
        );
      }
      at(points.at(-1));
      const seen = new Set(),
        pairs = new Set();
      for (const r of rows) {
        const a = gridCenter(r.txGrid),
          b = gridCenter(r.rxGrid);
        if (!b) continue;
        const id = r.rx + ' ' + r.rxGrid,
          pair = r.txGrid + ' ' + r.rxGrid;
        if (!seen.has(id))
          mark(
            receivers,
            [b.lat, b.lon],
            id + ' · cell center (' + b.width.toFixed(3) + '° × ' + b.height.toFixed(3) + '°)',
            '#5b4889',
            4,
          );
        if (a && !pairs.has(pair))
          L.polyline(splitLine(a, b), {
            color: '#725ab1',
            weight: 1,
            opacity: 0.35,
            interactive: false,
          }).addTo(links);
        seen.add(id);
        pairs.add(pair);
      }
      if (bounds.length) map.fitBounds(bounds, { padding: [24, 24], maxZoom: 7 });
    },
  };
}
