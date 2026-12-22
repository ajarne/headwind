import { test as base, type Page } from '@playwright/test';

/** Pretend that the site came with the practice league only (see scripts/forecasts.ts). */
const practiceOnly = (page: Page) =>
  page.route(
    (url) => url.pathname === '/',
    async (route) => {
      const response = await route.fetch();
      const body = (await response.text()).replace(/(name="forecasts" content=)"\w+"/, '$1"practice"');
      await route.fulfill({ response, body });
    },
  );

/** Every test plays in the practice league, whether or not real forecasts have been built on this machine. */
export const test = base.extend<{ errors: string[] }>({
  errors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await use(errors);
  },
  page: async ({ page }, use) => {
    await practiceOnly(page);
    await use(page);
  },
});

export { expect } from '@playwright/test';
