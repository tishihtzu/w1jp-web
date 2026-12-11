// Approximate solar elevation at the receiver grid center (geometric horizon).
function solar(t) {
  const d = (t - Date.UTC(2000, 0, 1, 12)) / 86400000,
    rad = Math.PI / 180;
  const g = (357.528 + 0.9856003 * d) * rad;
  const lambda = (280.46 + 0.9856474 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * rad;
  const tilt = (23.439 - 0.0000004 * d) * rad;
  const ra = Math.atan2(Math.cos(tilt) * Math.sin(lambda), Math.cos(lambda));
  const dec = Math.asin(Math.sin(tilt) * Math.sin(lambda));
  return { dec, greenwich: (280.46061837 + 360.98564736629 * d) * rad - ra };
}
const rad = Math.PI / 180;
export function terminator(t) {
  const { dec, greenwich } = solar(t);
  return Array.from({ length: 361 }, (_, i) => {
    const lon = i - 180;
    return [Math.atan(-Math.cos(greenwich + lon * rad) / Math.tan(dec)) / rad, lon];
  });
}
export function isDay(t, p) {
  const { dec, greenwich } = solar(t);
  const hour = greenwich + p.lon * rad;
  return (
    Math.sin(p.lat * rad) * Math.sin(dec) + Math.cos(p.lat * rad) * Math.cos(dec) * Math.cos(hour) >
    0
  );
}
