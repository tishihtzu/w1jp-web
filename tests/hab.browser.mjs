// Run against the production build with local Chrome. All API responses here are synthetic.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

test('dashboard navigation, maps, charts, exports, range and source states', async (ctx) => {
  const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } });
  ctx.after(() => server.close());
  const browser = await chromium.launch({ channel: 'chrome' });
  ctx.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const root = server.resolvedUrls.local[0];
  const stamp = '2026-02-18T15:00:00Z';
  let mode = 'normal';
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin === new URL(root).origin) return route.continue();
    if (url.hostname === 'api.v2.sondehub.org') {
      if (mode === 'failed') return route.fulfill({ status: 400, body: '' });
      const point = {
        payload_callsign: 'N4EAR-1',
        datetime: stamp,
        lat: 26,
        lon: 179.99,
        alt: 12000,
      };
      return route.fulfill({
        json:
          mode === 'empty'
            ? []
            : [point, { ...point, lon: -179.99, datetime: '2026-02-18T15:10:00Z', alt: 12345 }],
      });
    }
    if (url.hostname === 'db1.wspr.live') {
      const report = {
        spot_id: '100',
        seconds: Date.parse(stamp) / 1000,
        band: 21,
        tx_sign: 'N4EAR',
        tx_loc: 'QL63',
        rx_sign: 'SYNTH',
        rx_loc: 'FN20',
        frequency: 21096111,
        power: 13,
        snr: -16,
        drift: 0,
        distance: 10000,
      };
      return route.fulfill({
        json: {
          data: url.searchParams.get('query').includes('uniqExact')
            ? [{ spots: '1', stations: '1' }]
            : [report],
        },
      });
    }
    return route.abort();
  });
  const ready = () =>
    page.waitForFunction(
      () =>
        document.getElementById('wsprStatus')?.textContent.includes('reports') &&
        /fixes|Failed/.test(document.getElementById('sondeStatus')?.textContent),
    );
  await page.goto(root);
  const homeLink = page.getByRole('link', { name: 'High Altitude Balloon (HAB) Tracker' });
  assert.equal(
    await homeLink.evaluate(
      (n) => n.closest('h3').previousElementSibling.previousElementSibling.textContent,
    ),
    'Bioluminescence Simulator',
  );
  await homeLink.click();
  await ready();
  assert.match(await page.locator('#summary').innerText(), /12,345 m/);
  assert.equal(await page.locator('#records tr').count(), 1);
  assert.ok(await page.locator('#map canvas').count());
  await page.locator('#rfMetric').selectOption('distance');
  await page.locator('#zoom').selectOption('6');
  await page.locator('#slider').fill('0');
  assert.match(await page.locator('#frame').innerText(), /15:00/);
  await page.locator('.leaflet-flightPins-pane .selectable-fix').first().click();
  await page.waitForFunction(() =>
    document.querySelector('#fixStatus').textContent.includes('Retrieved'),
  );
  assert.match(await page.locator('#telNote').innerText(), /12,000/);
  assert.equal(await page.locator('#records tr').count(), 1);
  await page.locator('#clearFix').click();
  assert.ok(await page.locator('#fixStatus').isHidden());
  await page.locator('#summaryToggle').click();
  assert.ok(await page.locator('#summaryBody').isHidden());
  await page.locator('#summaryToggle').click();
  assert.ok(await page.locator('#summaryBody').isVisible());
  await page.locator('#search').fill('nomatch');
  assert.equal(await page.locator('#records tr').count(), 0);
  await page.locator('#format').selectOption('GeoJSON');
  const download = page.waitForEvent('download');
  await page.locator('#download').click();
  assert.match((await download).suggestedFilename(), /telemetry.geojson$/);
  await page.locator('#whole').click();
  await ready();
  assert.match(await page.locator('#rfNote').innerText(), /seven days/);
  await page.locator('#fullscreen').click();
  assert.ok(await page.evaluate(() => !!document.fullscreenElement));
  await page.locator('#fullscreen').click();
  await page.emulateMedia({ colorScheme: 'dark' });
  assert.equal(
    await page.locator('body').evaluate((body) => getComputedStyle(body).backgroundColor),
    'rgb(255, 255, 255)',
  );
  await page.setViewportSize({ width: 375, height: 812 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  mode = 'failed';
  await page.locator('#end').fill('2026-02-19');
  await page.waitForFunction(() =>
    document.querySelector('#sondeStatus').textContent.includes('Failed'),
  );
  mode = 'empty';
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await page.waitForFunction(() =>
    document.querySelector('#sondeStatus').textContent.includes('0 fixes'),
  );
  assert.ok(await page.locator('#play').isDisabled());
  await page.getByRole('navigation').getByRole('link', { name: 'W1JP' }).click();
  assert.equal(page.url(), new URL('index.html', root).href);
  assert.deepEqual(errors, []);
});
