import Chart from 'chart.js/auto';
const metricNames = {
  alt: 'Altitude (m)',
  speed: 'Ground speed (km/h)',
  heading: 'Heading (°)',
  temperature: 'Outside temperature (°C)',
  voltage: 'Battery (V)',
  sensorTemp: 'Sensor temperature (°C)',
  frequency: 'Frequency (Hz)',
  drift: 'Drift (source units)',
  snr: 'SNR (dB)',
  distance: 'SNR by distance (km)',
  signal: 'SNR distribution (dB)',
  drifts: 'Drift distribution (source units)',
  count: 'Hourly reception count',
};
export { metricNames };
const utc = (t) => new Date(t).toISOString().slice(5, 16).replace('T', ' ');
export function chartPanel(canvas) {
  let chart;
  return function draw(key, rows, start, end, legs = []) {
    chart?.destroy();
    const histogram = ['signal', 'drifts', 'count'].includes(key),
      scatter = key === 'distance';
    const time = (!histogram && !scatter) || key === 'count';
    const valid = new Set(legs.filter((l) => l.b.t - l.a.t <= 3600000).map((l) => l.b.t));
    const positions = ['alt', 'speed', 'heading', 'temperature', 'voltage', 'sensorTemp'].includes(
      key,
    );
    let data = [];
    if (histogram) {
      const bins = new Map();
      for (const r of rows) {
        const x =
          key === 'count'
            ? Math.floor(r.t / 3600000) * 3600000
            : r[key === 'signal' ? 'snr' : 'drift'];
        if (x !== null) bins.set(x, (bins.get(x) ?? 0) + 1);
      }
      data = [...bins].sort((a, b) => a[0] - b[0]).map(([x, y]) => ({ x, y }));
    } else {
      for (const r of rows) {
        if (positions && data.length && !valid.has(r.t)) data.push({ x: r.t - 1, y: null });
        if (!scatter || r.distance !== null)
          data.push({ x: scatter ? r.distance : r.t, y: r[scatter ? 'snr' : key] });
      }
    }
    const color = getComputedStyle(canvas).color;
    chart = new Chart(canvas, {
      type: histogram ? 'bar' : positions ? 'line' : 'scatter',
      data: {
        datasets: [
          {
            label: metricNames[key],
            data,
            parsing: false,
            borderColor: '#b84b00',
            backgroundColor: '#d65a00',
            pointRadius: positions ? (data.length === 1 ? 4 : 1) : 2,
            borderWidth: 1.5,
            spanGaps: false,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        parsing: false,
        color,
        plugins: {
          legend: { display: false },
          decimation: {
            enabled: positions && data.every((p) => p.y !== null),
            algorithm: 'min-max',
          },
          tooltip: {
            callbacks: {
              title: (items) =>
                time && items.length ? utc(items[0].parsed.x) + ' UTC' : metricNames[key],
            },
          },
        },
        scales: {
          x: {
            type: 'linear',
            ...(time ? { min: start, max: end } : {}),
            ticks: { color, maxTicksLimit: 5, ...(time ? { callback: utc } : {}) },
            title: {
              display: true,
              color,
              text: time ? 'Time (UTC)' : scatter ? 'Propagation distance (km)' : metricNames[key],
            },
          },
          y: {
            ticks: { color },
            title: {
              display: true,
              color,
              text: histogram ? 'Reports' : scatter ? 'SNR (dB)' : metricNames[key],
            },
          },
        },
      },
    });
    return data.some((p) => p.y != null);
  };
}
