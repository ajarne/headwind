import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import console from 'node:console';

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ offline: true, reducedMotion: 'reduce', viewport: { width: 1366, height: 768 } });
  page.setDefaultTimeout(15000);
  const external = [],
    errors = [];
  page.context().on('request', (r) => {
    if (/^https?:/.test(r.url())) external.push(r.url().slice(0, 100));
  });
  page.on('pageerror', (err) => {
    errors.push(err.message.slice(0, 200));
    console.error(errors.at(-1));
  });
  const button = (name) => page.getByRole('button', { name, exact: true });
  await page.goto(pathToFileURL(resolve('portable/Headwind.html')).href);
  await button('Test the call').click();
  const dialog = page.getByRole('dialog');
  assert.match(await dialog.innerText(), /Call A at 1:27/);
  const [download] = await Promise.all([page.waitForEvent('download'), button('Export for WebStorm').click()]);
  assert.equal(readFileSync(await download.path(), 'utf8'), readFileSync('../examples/harbour.headwind.json', 'utf8'));
  await button('40% · B').click();
  assert.match(await dialog.innerText(), /Call B at 1:27/);
  await button('41% · A').click();
  assert.match(await dialog.innerText(), /Call A at 1:27/);
  await page.getByText('Review a practice card in WebStorm').click();
  const [replay] = await Promise.all([
    page.context().waitForEvent('page'),
    page.getByRole('link', { name: /Replay the WebStorm edits/ }).click(),
  ]);
  assert.ok(replay.url().startsWith('blob:'));
  assert.ok(await replay.locator('#open').isHidden());
  await replay.getByRole('button', { name: /Stress-test A/ }).click();
  const [stress] = await Promise.all([replay.waitForEvent('download'), replay.locator('#card').click()]);
  const raw = readFileSync(await stress.path());
  assert.deepEqual(raw, readFileSync('../jetbrains/evidence/stress.headwind.json'));
  await replay.locator('summary').click();
  for (const name of ['HeadwindCall.xml', 'HeadwindPreviewTest.xml']) {
    const [report] = await Promise.all([replay.waitForEvent('download'), replay.locator('a[download="' + name + '"]').click()]);
    assert.deepEqual(readFileSync(await report.path()), readFileSync('../jetbrains/evidence/' + name));
  }
  await replay.close();
  await dialog
    .locator('input[type=file]')
    .setInputFiles({ name: 'stress.headwind.json', mimeType: 'application/json', buffer: raw });
  await page.getByText('Checked against these routes. Call B at 0%.').waitFor();
  await button('Restore forecast · 58% A').click();
  await button('Try stale card · 20% A').click();
  await page.getByText(/The call is stale/).waitFor();
  await button('Try fixed card · 20% B').click();
  await page.getByText('Call B at 1:27').waitFor();
  await button('Add to briefing').click();
  await button('Open briefing').click();
  assert.match(await page.getByLabel('Our calls').inputValue(), /1:27 on B.+20%.+forecast 58%/);
  await page.getByText('Track record', { exact: true }).first().click();
  await page.waitForURL(/record/);
  await page
    .getByText(/16,476/)
    .first()
    .waitFor();
  await page.getByText('Forecast', { exact: true }).first().click();
  await button('Compare two rounds').click();
  await button('Play both').click();
  await dialog.getByRole('slider').fill('19');
  assert.match(await dialog.innerText(), /56 of 96/);
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log(
    'Offline HTML passed. Embedded WebStorm replay, stress import and both XML downloads. Both plans, download, stale and fixed WebStorm cards, briefing, track record and clips. Zero HTTP requests.',
  );
} finally {
  await browser.close();
}
