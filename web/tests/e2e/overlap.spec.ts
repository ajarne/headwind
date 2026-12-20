import { test, expect } from './practice';
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';

test('rehearse a worst miss and return to the reviewed card with its note, then print both routes once', async ({
  page,
  errors,
}) => {
  await page.goto('/');
  await page.getByText('Test the call', { exact: true }).click();
  const room = page.getByRole('dialog');
  await expect(room).toContainText('B saves 4.09 points');
  await room.getByText('Test 0%', { exact: true }).click();
  await expect(room).toContainText('Call B at 1:27');
  await room.getByText('Back to 58%').click();
  await room.getByText('Review a practice card in WebStorm').click();
  const original = JSON.parse(
    readFileSync(new URL('../../../examples/harbour.headwind.json', import.meta.url), 'utf8'),
  ) as Record<string, unknown>;
  const edited = { ...original, call: 'B', chancePct: 20, note: 'Leave room for the second clear.' };
  await room
    .locator('input[type=file]')
    .setInputFiles({ name: 'review.headwind.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(edited)) });
  await expect(room).toContainText('A saves 5.91 points');
  await room.getByText('Test 100%', { exact: true }).click();
  await expect(room).toContainText('Analyst note kept.');
  await room.getByText('Back to 20%').click();
  const event = page.waitForEvent('download');
  await room.getByText('Export for WebStorm').click();
  expect(JSON.parse(readFileSync(await (await event).path(), 'utf8'))).toEqual(edited);
  await room.getByText('41% · A').click();
  await expect(room).toContainText('Analyst note kept.');
  await room.getByRole('slider').fill('20');
  await room.getByText('Add both calls').click();
  await expect(room.getByText('All calls saved')).toBeDisabled();
  await room.getByText('Open briefing').click();
  await page.getByText('Jump to our calls').click();
  await expect(page.getByLabel('Our calls')).toBeFocused();
  const notes = await page.getByLabel('Our calls').inputValue();
  expect(notes).toContain('forecast 58% · call B at 20%');
  expect(notes).toMatch(/0–40% · B · .+1:27 On B/);
  expect(notes).toMatch(/41–100% · A · .+1:27 On A/);
  expect(notes.split(edited.note)).toHaveLength(2);
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.on-paper')).toHaveText(notes);
  expect(errors).toEqual([]);
});

test('an alternate time recovers a warning and carries the current rate', async ({ page, errors }) => {
  await page.goto('/#/forecast?map=harbour&vs=904&ahead=1');
  await page.getByText('Test the call', { exact: true }).click();
  const room = page.getByRole('dialog');
  await room.getByLabel('Setup to test').selectOption({ label: 'Sova · Recon Bolt from Mid Window' });
  await room.getByLabel('Reach any site by').selectOption({ label: '1:04' });
  await room.getByRole('slider').fill('37');
  await room.locator('.lab-delay summary').click();
  await expect(room).toContainText('Why skip A at 0:59?');
  await expect(room).toContainText('15.18 points');
  await room.getByText('See A at 1:00').click();
  await expect(room.getByRole('slider')).toHaveValue('37');
  expect(errors).toEqual([]);
});

test('warn about a costly combination and withhold a fallback', async ({ page, errors }) => {
  await page.goto('/#/forecast?map=harbour&vs=901');
  await page.getByText('Test the call', { exact: true }).click();
  const room = page.getByRole('dialog');
  await room.getByLabel('Reach any site by').selectOption({ label: '1:13' });
  await room.locator('.lab-delay summary').click();
  await expect(room.locator('.lab-overlap')).toContainText('4.98 more points');
  await expect(room.locator('.lab-overlap')).toContainText('Keep 1:13');
  await expect(room.locator('.lab-overlap')).toContainText('Turret');
  await expect(room.locator('.lab-overlap')).toContainText('Trapwire');
  expect(errors).toEqual([]);
});
test('find a fallback for overlapping setups at phone width', async ({ page, errors }) => {
  await page.setViewportSize({ width: 320, height: 710 });
  await page.goto('/#/forecast?map=harbour&vs=903&size=1');
  await page.getByText('Test the call', { exact: true }).click();
  const room = page.getByRole('dialog');
  await room.getByLabel('Reach any site by').selectOption({ label: '1:04' });
  await room.locator('.lab-delay summary').click();
  await expect(room.locator('.lab-overlap')).toContainText('6.02 points');
  expect(await room.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  const scan = await new AxeBuilder({ page }).include('dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(scan.violations.map((v) => v.id)).toEqual([]);
  await room.getByText('Try B at 1:01').click();
  await expect(room.getByLabel('Reach any site by')).toBeFocused();
  await expect(room).toContainText('Call B at 1:01');
  expect(errors).toEqual([]);
});

test('blocked storage keeps both calls through a screen change in this tab', async ({ page, errors }) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Denied', 'QuotaExceededError');
    };
  });
  await page.goto('/');
  await page.getByText('Test the call', { exact: true }).click();
  const room = page.getByRole('dialog');
  await room.getByText('Add both calls').click();
  await expect(room).toContainText('Storage is off');
  await room.getByText('Open briefing').click();
  await expect(page.getByLabel('Our calls')).toHaveValue(/0–40% · B[\s\S]+41–100% · A/);
  await expect(page.locator('.temporary-note')).toBeVisible();
  expect(errors).toEqual([]);
});
