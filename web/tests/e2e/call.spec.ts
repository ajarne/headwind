import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './practice';
import type { Card } from '../../src/engine/call';
const example = readFileSync(new URL('../../../examples/harbour.headwind.json', import.meta.url), 'utf8');

test('inspect the simultaneous entry, look around the breakpoint and send the chosen path to print', async ({ page, errors }) => {
  await page.goto('/');
  await page.getByText('Test the call', { exact: true }).click();
  const room = page.getByRole('dialog');
  await expect(room.getByText('Call A at 1:27')).toBeVisible();
  await expect(room).toContainText('56 of 96');
  await room.getByText('40% · B').click();
  await expect(room).toContainText('Call B at 1:27');
  await room.getByText('41% · A').click();
  await expect(room).toContainText('Call A at 1:27');
  const scan = await new AxeBuilder({ page }).include('dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(scan.violations.map((v) => v.id)).toEqual([]);
  await room.getByText('Add to briefing').click();
  await room.getByText('Open briefing').click();
  await expect(page).toHaveURL(/site=0&arrive=13/);
  await expect(page.getByLabel('Our calls')).toHaveValue(/Attack · 1:27 on A.+41%.+forecast 58%/);
  await expect(page.getByText('Print or save as PDF')).toBeEnabled();
  expect(errors).toEqual([]);
});

test('WebStorm fixture matches the actual download, a stale call fails and a reviewed note reaches the team', async ({
  page,
  errors,
}) => {
  await page.goto('/');
  await page.getByText('Compare two rounds').click();
  await page.getByText('Test this setup').click();
  const room = page.getByRole('dialog');
  const event = page.waitForEvent('download');
  await room.getByText('Export for WebStorm').click();
  const download = await event;
  expect(download.suggestedFilename()).toMatch(/\.headwind\.json$/);
  expect(readFileSync(await download.path(), 'utf8')).toBe(example);
  const card = JSON.parse(example) as Card;
  await room.getByText('Review a practice card in WebStorm').click();
  const review = (delta: Partial<Card>) =>
    room.locator('input[type=file]').setInputFiles({
      name: 'review.headwind.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify({ ...card, ...delta })),
    });
  await review({ chancePct: 20 });
  await expect(room).toContainText('The call is stale');
  await expect(room.getByRole('slider')).toHaveValue('58');
  await review({ rounds: 80 });
  await expect(room).toContainText('doesn’t match');
  await review({ chancePct: 20, call: 'B', note: 'Keep the second clear.' });
  await expect(room).toContainText('Checked against these routes');
  await expect(room).toContainText('Call B at 1:27');
  await expect(room).toContainText('46.42');
  await room.getByText('Add to briefing').click();
  await room.getByRole('button', { name: 'Restore forecast · 58% A' }).click();
  await expect(room).toContainText('Forecast restored. Call A at 58%. Analyst note kept.');
  await expect(room.getByRole('slider')).toHaveValue('58');
  const again = page.waitForEvent('download');
  await room.getByText('Export for WebStorm').click();
  expect(JSON.parse(readFileSync(await (await again).path(), 'utf8'))).toEqual({ ...card, note: 'Keep the second clear.' });
  await room.getByText('Add to briefing').click();
  await room.getByText('Open briefing').click();
  await expect(page.getByLabel('Our calls')).toHaveValue(/1:27 on B.+Keep the second clear/);
  await expect(page.getByLabel('Our calls')).toHaveValue(/1:27 on A.+58%.+Keep the second clear/);
  expect(errors).toEqual([]);
});
test('narrow screens fit, keyboard changes the shared time and the forecast follows the chosen site', async ({
  page,
  errors,
}) => {
  await page.setViewportSize({ width: 320, height: 710 });
  await page.goto('/');
  await page.getByText('Test the call', { exact: true }).click();
  const room = page.getByRole('dialog');
  await expect(room.getByRole('slider')).toBeVisible();
  expect(await room.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await room.getByRole('combobox', { name: 'Reach any site by' }).selectOption({ index: 2 });
  await expect(room).toContainText('1:25');
  await room.getByRole('slider').press('Home');
  await room.getByText('Show route on map').click();
  await expect(page).toHaveURL(/site=1&arrive=15/);
  await expect(room).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'The quiet way in' })).toContainText('On B at 1:25');
  expect(errors).toEqual([]);
});

test('the recorded WebStorm example reuses the file check only for its own Harbour routes', async ({ page, errors }) => {
  await page.goto('/');
  await page.getByText('Test the call', { exact: true }).click();
  const room = page.getByRole('dialog');
  const stale = room.getByRole('button', { name: /Try stale card/ });
  await expect(stale).not.toBeVisible();
  await room.getByText('Review a practice card in WebStorm').click();
  await expect(room.getByText('Recorded WebStorm inspection · line 25')).toBeVisible();
  await stale.click();
  const receipt = room.locator('.lab-review [role=status]');
  await expect(receipt).toContainText('The call is stale');
  await expect(room.getByRole('slider')).toHaveValue('58');
  await room.getByRole('button', { name: /Try fixed card/ }).click();
  await expect(receipt).toHaveText('Checked against these routes. Call B at 20%.');
  await expect(room.getByRole('slider')).toHaveValue('20');
  await expect(room.getByText('Call B at 1:27')).toBeVisible();
  await expect(room.locator('tr[data-picked=true] td:last-child')).toHaveText('46.42');
  await room.getByRole('combobox', { name: 'Reach any site by' }).selectOption({ index: 2 });
  await room.getByText('Review a practice card in WebStorm').click();
  await expect(stale).toHaveCount(0);
  await expect(room.getByRole('button', { name: 'Load reviewed card' })).toBeVisible();
  expect(errors).toEqual([]);
});
