const rad = Math.PI / 180;
export const deltaLon = (a, b) => ((b - a + 540) % 360) - 180;
export function inverse(a, b) {
  const d = deltaLon(a.lon, b.lon) * rad;
  const lat = a.lat * rad,
    end = b.lat * rad;
  const h = Math.sin((end - lat) / 2) ** 2 + Math.cos(lat) * Math.cos(end) * Math.sin(d / 2) ** 2;
  const km = 12742.0176 * Math.asin(Math.sqrt(Math.min(1, h)));
  const heading =
    (Math.atan2(
      Math.sin(d) * Math.cos(end),
      Math.cos(lat) * Math.sin(end) - Math.sin(lat) * Math.cos(end) * Math.cos(d),
    ) /
      rad +
      360) %
    360;
  return { km, heading };
}

// Split a short display segment at the map seam, keeping both ends visible.
export function splitLine(a, b) {
  if (Math.abs(a.lon - b.lon) <= 180)
    return [
      [
        [a.lat, a.lon],
        [b.lat, b.lon],
      ],
    ];
  const edge = a.lon >= 0 ? 180 : -180;
  const d = deltaLon(a.lon, b.lon);
  if (!d)
    return [
      [
        [a.lat, edge],
        [b.lat, edge],
      ],
    ];
  const lat = a.lat + ((b.lat - a.lat) * (edge - a.lon)) / d;
  return [
    [
      [a.lat, a.lon],
      [lat, edge],
    ],
    [
      [lat, -edge],
      [b.lat, b.lon],
    ],
  ];
}

export function gridCenter(value) {
  if (typeof value !== 'string' || !/^[A-R]{2}(?:\d{2}(?:[A-X]{2}(?:\d{2})?)?)?$/i.test(value))
    return null;
  const grid = value.toUpperCase();
  let lon = -180,
    lat = -90,
    width = 360,
    height = 180;
  for (let i = 0; i < grid.length; i += 2) {
    const [size, base] = [
      [18, 65],
      [10, 48],
      [24, 65],
      [10, 48],
    ][i / 2];
    width /= size;
    height /= size;
    lon += width * (grid.charCodeAt(i) - base);
    lat += height * (grid.charCodeAt(i + 1) - base);
  }
  return { lat: lat + height / 2, lon: lon + width / 2, width, height };
}

export function locator(lat, lon) {
  let x = Math.min(359.999999, lon + 180),
    y = Math.min(179.999999, lat + 90),
    result = '';
  for (const [width, height, base] of [
    [20, 10, 65],
    [2, 1, 48],
    [2 / 24, 1 / 24, 65],
  ]) {
    const col = Math.floor(x / width),
      row = Math.floor(y / height);
    result += String.fromCharCode(base + col, base + row);
    x -= col * width;
    y -= row * height;
  }
  return result;
}

export function trackStats(points) {
  let km = 0,
    degrees = 0,
    gaps = 0;
  const legs = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1],
      b = points[i];
    const hours = (b.t - a.t) / 3600000;
    const leg = inverse(a, b);
    const speed = leg.km / hours;
    if (hours <= 0 || hours > 24 || speed > 350) {
      gaps++;
      continue;
    }
    legs.push({ a, b, speed, heading: leg.km ? leg.heading : null });
    km += leg.km;
    degrees += deltaLon(a.lon, b.lon);
  }
  return { km, degrees, circuits: Math.abs(degrees) / 360, gaps, legs };
}
