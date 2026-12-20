import { expect, test } from './practice';

test('a coach can check the site comparison on a narrow phone and change the arrival', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/#/forecast?map=harbour&vs=900&site=0&arrive=30');
  const plan = page.getByRole('region', { name: 'The quiet way in' });
  const disclosure = plan.getByText('How we compare sites', { exact: true });
  await disclosure.focus();
  await page.keyboard.press('Enter');
  const table = plan.getByRole('table', { name: 'Site comparison in points' });
  await expect(table).toBeVisible();
  await expect(table.locator('tbody tr')).toHaveCount(2);
  await expect(table.locator('tbody tr[data-best]')).toHaveCount(1);
  expect(await table.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(320);
  await expect(table.locator('time').first()).toHaveText('1:10');
  await plan.getByRole('slider', { name: 'Arrival on the site' }).fill('40');
  await expect(table.locator('time').first()).toHaveText('1:00');
  const totals = await table
    .locator('tbody tr')
    .evaluateAll((rows) => rows.map((row) => [...row.querySelectorAll('td')].map((cell) => Number(cell.textContent))));
  for (const [contact, way, nearby, total] of totals) {
    // Components and totals are rounded independently to a tenth.
    expect(Math.abs(contact! + way! + nearby! - total!)).toBeLessThanOrEqual(0.201);
  }
  const best = Number(await table.locator('[data-best] td:last-child').textContent());
  expect(best).toBe(Math.min(...totals.map((row) => row[3]!)));
});

test('early Operator posts and target sites show the observed rounds next to both rates', async ({ page }) => {
  await page.goto('/#/forecast?map=harbour&vs=900');
  await page.getByText('Compare early Operator positions').click();
  const posts = page.getByRole('table', { name: 'Early Operator positions' });
  await expect(posts.getByRole('columnheader')).toHaveText(['Place', 'Tape', 'Others', 'Expect']);
  await expect(posts.locator('tbody tr').first()).toContainText('A Site');
  await expect(posts.locator('tbody tr').first().getByRole('cell')).toHaveText([/\d+% \(\d+\/\d+\)/, /\d+%/, /\d+%/]);
  await page.getByRole('combobox', { name: 'Side' }).selectOption('defend');
  const sites = page.getByRole('table', { name: 'Site choices' });
  await expect(sites.locator('tbody tr')).toHaveCount(2);
  await expect(sites.locator('tbody tr').first().getByRole('cell')).toHaveText([/\d+% \(\d+\/\d+\)/, /\d+%/, /\d+%/]);
});
