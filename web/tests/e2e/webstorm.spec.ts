import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './practice';

test('export each WebStorm replay step, verify the native reports and bring all six files into the app', async ({
  page,
  errors,
}) => {
  await page.goto('/webstorm.html');
  await expect(page.getByRole('heading', { name: /file says A/ })).toBeVisible();
  const steps = page.getByRole('navigation').getByRole('button');
  await expect(steps).toHaveCount(6);
  const downloads: string[] = [];
  for (let i = 0; i < 6; i++) {
    await steps.nth(i).click();
    const event = page.waitForEvent('download');
    await page.getByText('Download this card').click();
    const item = await event;
    downloads.push(await item.path());
    expect(readFileSync(downloads[i]!, 'utf8')).toBe(
      readFileSync(new URL('../../../jetbrains/evidence/' + item.suggestedFilename(), import.meta.url), 'utf8'),
    );
  }
  await expect(page.getByRole('heading', { name: /4.09 extra points/ })).toBeVisible();
  await expect(page.locator('#record')).toHaveText(
    'PASS — Stress-test A at 0% — B saves 4.09 points. Forecast and note unchanged.',
  );
  await expect(page.locator('#costs')).toContainText('B 44.42 pts');
  const restored = readFileSync(downloads[3]!, 'utf8');
  expect(readFileSync(downloads[5]!, 'utf8')).toBe(
    restored.replace('"chancePct": 58', '"chancePct": 0').replace('"call": "A"', '"call": "B"'),
  );
  await page.locator('summary').click();
  for (const link of ['Inspection XML', 'Editor test XML']) {
    const event = page.waitForEvent('download');
    await page.getByText(link).click();
    const item = await event;
    expect(readFileSync(await item.path(), 'utf8')).toBe(
      readFileSync(new URL('../../../jetbrains/evidence/' + item.suggestedFilename(), import.meta.url), 'utf8'),
    );
  }
  await page.setViewportSize({ width: 320, height: 710 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const report = await new AxeBuilder({ page }).analyze();
  expect(report.violations.map((v) => v.id)).toEqual([]);
  await page.setViewportSize({ width: 1280, height: 840 });
  await page.getByText('Open Headwind').click();
  await page.getByText('Test the call', { exact: true }).click();
  const room = page.getByRole('dialog');
  await room.getByText('Review a practice card in WebStorm').click();
  await expect(room.getByRole('link', { name: /Replay the WebStorm edits/ })).toHaveAttribute('href', './webstorm.html');
  for (const [i, path] of downloads.entries()) {
    await room.locator('input[type=file]').setInputFiles(path);
    const review = room.locator('.lab-review');
    await expect(review).toContainText(
      ['The call is stale', 'Call B at 20%', 'Keep this note', 'Call A at 58%', 'Call B at 40%', 'Call B at 0%'][i]!,
    );
    if (i === 3 || i === 5) await expect(review).toContainText('Keep this note');
  }
  await expect(room.getByRole('slider')).toHaveValue('0');
  await expect(room.getByRole('heading', { name: 'Call B at 1:27' })).toBeVisible();
  expect(errors).toEqual([]);
});
