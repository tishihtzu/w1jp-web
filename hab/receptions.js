import { isDay } from './solar.js';
import { gridCenter } from './geodesy.js';
const columns = {
  t: 'Time (UTC)',
  tx: 'TX',
  association: 'Association',
  txGrid: 'TX grid',
  rx: 'RX',
  rxGrid: 'RX grid',
  band: 'Band code',
  frequency: 'Hz',
  drift: 'Drift (raw)',
  snr: 'dB SNR',
  power: 'dBm',
  distance: 'km',
};
const el = (id) => document.getElementById(id);
export function receptionTable() {
  let rows = [],
    filtered = [],
    key = 't',
    direction = 1,
    page = 0;
  function draw() {
    const query = el('search').value.trim().toUpperCase();
    filtered = rows
      .filter((r) => [r.tx, r.rx, r.txGrid, r.rxGrid].some((v) => v?.includes(query)))
      .sort((a, b) => {
        const x = a[key],
          y = b[key];
        return direction * (x < y ? -1 : x > y ? 1 : 0);
      });
    const pages = Math.max(1, Math.ceil(filtered.length / 30));
    page = Math.min(page, pages - 1);
    el('prev').disabled = page === 0;
    el('next').disabled = page + 1 >= pages;
    el('count').textContent = filtered.length.toLocaleString() + ' matching reports';
    el('page').textContent = page + 1 + ' / ' + pages;
    el('records').replaceChildren(
      ...filtered.slice(page * 30, page * 30 + 30).map((r) => {
        const tr = document.createElement('tr');
        for (const k of Object.keys(columns))
          tr.insertCell().textContent =
            k === 't' ? new Date(r.t).toISOString().slice(0, 19).replace('T', ' ') : (r[k] ?? '—');
        return tr;
      }),
    );
    for (const th of el('columns').children)
      th.setAttribute(
        'aria-sort',
        th.dataset.key === key ? (direction === 1 ? 'ascending' : 'descending') : 'none',
      );
  }
  for (const [k, label] of Object.entries(columns)) {
    const th = document.createElement('th'),
      button = document.createElement('button');
    th.dataset.key = k;
    button.textContent = label;
    button.onclick = () => {
      direction = k === key ? -direction : 1;
      key = k;
      page = 0;
      draw();
    };
    th.append(button);
    el('columns').append(th);
  }
  el('search').oninput = () => {
    page = 0;
    draw();
  };
  el('prev').onclick = () => {
    page--;
    draw();
  };
  el('next').onclick = () => {
    page++;
    draw();
  };
  return {
    update(data) {
      rows = data;
      page = 0;
      draw();
    },
    filtered: () => filtered,
  };
}

export function rfStats(rows) {
  if (!rows.length) return '';
  let day = 0,
    night = 0;
  const counts = new Map();
  for (const r of rows) {
    counts.set(r.rx, (counts.get(r.rx) ?? 0) + 1);
    const p = gridCenter(r.rxGrid);
    if (p) {
      if (isDay(r.t, p)) day++;
      else night++;
    }
  }
  const top = [...counts]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([rx, n]) => rx + ' (' + n + ')');
  const paths = rows
    .filter((r) => r.distance != null)
    .sort((a, b) => b.distance - a.distance)
    .slice(0, 3)
    .map((r) => r.rx + ' ' + r.distance + ' km');
  return (
    'Top receivers · ' +
    top.join(', ') +
    '   |   Longest reports · ' +
    paths.join(', ') +
    '   |   Estimated receiver daylight / night · ' +
    day +
    ' / ' +
    night
  );
}
