import { test, expect } from './practice';
test('allow extra time only for a stronger call across every setup rate', async ({ page, errors }) => {
  await page.goto('/');
  await page.getByText('Test the call', { exact: true }).click();
  const room = page.getByRole('dialog'),
    check = room.locator('.lab-delay summary');
  await check.click();
  await expect(room).toContainText('Keep 1:27');
  const clock = room.getByRole('combobox', { name: 'Reach any site by' });
  await clock.selectOption({ label: '1:09' });
  await room.getByRole('slider').fill('32');
  await check.click();
  await expect(room).toContainText('6.79 points less');
  await page.setViewportSize({ width: 360, height: 720 });
  await expect(room.getByRole('table', { name: /Best route cost/ })).toBeVisible();
  expect(await room.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await room.getByText('See A at 1:04').click();
  await expect(clock).toBeFocused();
  await expect(room).toContainText('Call A at 1:04');
  await expect(room.getByRole('slider')).toHaveValue('32');
  await room.getByText('Add to briefing').click();
  await room.getByText('Open briefing').click();
  await expect(page.getByLabel('Our calls')).toHaveValue(/1:04 on A.+32%/);
  expect(errors).toEqual([]);
});
test('a missing route hides the plan and a retry recovers', async ({ page, errors }) => {
  await page.addInitScript(() => {
    let once = true;
    window.Worker = class extends Worker {
      override postMessage(message: unknown, options?: StructuredSerializeOptions | Transferable[]) {
        if (once && message && typeof message === 'object' && 'job' in message && 'id' in message) {
          once = false;
          queueMicrotask(() => this.dispatchEvent(new MessageEvent('message', { data: { id: message.id, value: [[], []] } })));
        } else if (Array.isArray(options)) super.postMessage(message, options);
        else super.postMessage(message, options);
      }
    };
  });
  await page.goto('/');
  await expect(page.getByText('No route could be found to every site in time.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.getByText('Test the call', { exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('Call A at 1:27');
  expect(errors).toEqual([]);
});
