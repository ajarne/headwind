import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './practice';

test('compare one habit both ways, save the call and take it to the printed meeting', async ({ page, errors }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Compare a round with and one without' }).click();
  const room = page.getByRole('dialog');
  await expect(room).toContainText('56 of 96 rounds');
  await expect(room.getByRole('img')).toHaveCount(2);
  await expect(room).toContainText('same match');
  await room.getByRole('button', { name: 'Play both' }).click();
  await expect(room.getByRole('button', { name: 'Pause' })).toBeVisible();
  await room.getByRole('slider').fill('19');
  await expect(room.locator('time')).toHaveText('1:21');
  await expect(room.locator('svg[aria-label*="1:21"]')).toHaveCount(2);
  const a11y = await new AxeBuilder({ page }).include('dialog').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(a11y.violations.map((v) => v.id)).toEqual([]);
  await room.getByText('Add to briefing').click();
  await expect(room.getByText('In briefing')).toBeDisabled();
  await room.getByText('Open briefing').click();
  await expect(page.getByLabel('Our calls')).toHaveValue(/Attack · Trapwire at B Lobby/);
  await expect(page.getByText('Print or save as PDF')).toBeEnabled();
  await page.getByLabel('Opponent').selectOption({ label: 'Lighthouse' });
  await expect(page.getByLabel('Our calls')).toHaveValue('');
  expect(errors).toEqual([]);
});
test('open the exception and clear its replay when a pick changes', async ({ page, errors }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Compare a round with and one without' }).click();
  await page.locator('dialog figure').last().getByRole('button').click();
  await expect(page.getByRole('status')).toContainText('Round 24 against');
  await page
    .getByRole('region', { name: 'Which agents they bring' })
    .getByRole('button', { name: /^Cypher/ })
    .click();
  await expect(page.locator('.now-playing')).toHaveCount(0);
  expect(errors).toEqual([]);
});
for (const path of ['forecast', 'briefing'])
  test('no stale tape on a slow switch in ' + path, async ({ page }) => {
    let finish!: () => void;
    const hold = new Promise<void>((r) => {
      finish = r;
    });
    await page.route('**/practice/teams/901/**', async (route) => {
      await hold;
      await route.continue();
    });
    await page.goto('/#/' + path + '?map=harbour&vs=904');
    await expect(page.locator('h1').first()).toBeVisible();
    await page.getByLabel('Opponent').selectOption({ label: 'Lighthouse' });
    try {
      await expect(page.locator('main[aria-busy="true"]')).toBeVisible();
      await expect(page.locator('h1')).toHaveCount(0);
      await expect(page.locator('.sheet,.story')).toHaveCount(0);
    } finally {
      finish();
    }
    await expect(page.getByLabel('Opponent')).toHaveValue('901');
    await expect(page.locator('h1').first()).toBeVisible();
  });
test('a remote speech voice is never given scouting copy', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        getVoices: () => [{ lang: 'en-GB', localService: false }],
        speak: () => {
          document.title = 'Sent';
        },
        cancel: () => {},
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play the briefing' }).click();
  await expect(page.locator('.caption-bar')).toBeVisible();
  await expect(page).not.toHaveTitle('Sent');
});
