import { expect, test } from './practice';

test('fits a phone: map on top, nothing sticks out sideways', async ({ page }) => {
  for (const path of [
    '#/forecast?map=harbour&vs=900',
    '#/forecast?map=harbour&vs=900&side=defend',
    '#/utility?map=harbour&vs=900',
    '#/utility?map=harbour&vs=900&show=operator',
    '#/briefing',
    '#/record',
  ]) {
    await page.goto(`/${path}`);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    const [scroll, width] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    expect(scroll, path).toBeLessThanOrEqual(width);
  }
});

test('while a round plays, the row it is shown for comes out from under the pinned map', async ({ page }) => {
  await page.goto('/#/forecast?map=harbour&vs=900');
  await page.locator('.warning').first().click();
  const row = page.locator('li.open');
  // as a reader would have it: the marks in view, the name of the setup already scrolled under the map
  const hidden = () =>
    row.evaluate(
      (li) =>
        document.querySelector('.stage')!.getBoundingClientRect().bottom -
        li.querySelector('.warning')!.getBoundingClientRect().top,
    );
  await row.evaluate((li) => {
    const head = li.querySelector('.warning')!.getBoundingClientRect().top;
    scrollBy(0, head - document.querySelector('.stage')!.getBoundingClientRect().bottom + 60);
  });
  expect(await hidden()).toBeGreaterThan(30);
  await row.locator('.tape button').first().click();
  await expect(page.getByText('Back to the forecast')).toBeVisible();
  await expect.poll(hidden).toBeLessThan(0);
});

test('both clips fit the phone and return to the forecast', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Compare a round with and one without' }).click();
  const room = page.getByRole('dialog');
  await expect(room).toBeVisible();
  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 780 });
    expect(
      await room.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.getBoundingClientRect().right <= innerWidth + 1),
    ).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(room).toBeHidden();
});
