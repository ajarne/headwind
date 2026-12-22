import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './practice';

const FOGHORNS = '#/forecast?map=harbour&vs=900';
/** They bring Killjoy in half of their matches and Cypher in the other half. */
const SANDBAR = '#/forecast?map=harbour&vs=905';

test('opens on a forecast about the opponent that can be read without touching anything', async ({ page, errors }) => {
  await page.goto('/');
  await expect(page.getByText('Practice league')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(
    /^Expect .* in (\d of 10|half of the|nearly every) rounds?/,
  );
  await expect(page.locator('.map canvas')).toBeVisible();
  await expect(page.getByRole('table').first()).toContainText('Round clock');
  expect(errors).toEqual([]);
});

test('finds the habit the Foghorns were given, and shows the rounds behind it', async ({ page, errors }) => {
  await page.goto(`/${FOGHORNS}`);
  const trap = page.getByRole('button', { name: /^Trapwire/ }).first();
  // their trap is up in nine rounds of ten
  await expect(trap).toContainText(/[89]\d%/);
  await trap.click();
  await expect(page.getByText(/On tape in \d+ of \d+ rounds/)).toBeVisible();
  await page
    .getByRole('button', { name: /Watch round \d+ .*Trapwire at/ })
    .first()
    .click();
  await expect(page.getByRole('status')).toContainText(/Round \d+ against/);
  // the replay says who is who
  await expect(page.locator('.who', { hasText: 'Cypher' })).toBeAttached();
  await page.getByRole('button', { name: 'Back to the forecast' }).click();
  await expect(page.getByRole('status')).toBeHidden();
  expect(errors).toEqual([]);
});

test('the rounds behind a habit are one stop for the keyboard, and Escape ends a replay', async ({ page }) => {
  await page.goto(`/${FOGHORNS}`);
  await page
    .getByRole('button', { name: /^Trapwire/ })
    .first()
    .click();
  const marks = page.locator('.evidence .tape button');
  await expect(page.locator('.evidence .tape button[tabindex="0"]')).toHaveCount(1);
  await marks.first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(marks.nth(1)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText(/Round \d+ against/);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('status')).toBeHidden();
});

test('what if they bring these? Agents that are in count in full, and those without a place go away', async ({
  page,
  errors,
}) => {
  await page.goto(`/${SANDBAR}`);
  const picks = page.getByRole('region', { name: 'Which agents they bring' });
  const setups = page.getByRole('region', { name: 'What they set up' });
  const turret = setups.getByRole('button', { name: /^Turret/ }).first();
  const before = Number((await turret.locator('.chance').innerText()).replace('%', ''));
  await picks.getByRole('button', { name: /^Killjoy/ }).click();
  await expect(page).toHaveURL(/picks=killjoy/);
  await expect(setups.getByText('if they bring it')).toBeVisible();
  expect(Number((await turret.locator('.chance').innerText()).replace('%', ''))).toBeGreaterThan(before);
  for (const agent of ['Jett', 'Sova', 'Omen', 'Sage']) await picks.getByRole('button', { name: agent }).click();
  await expect(setups.getByRole('heading', { name: /Cypher/ })).toBeHidden();
  await picks.getByRole('button', { name: 'Start over' }).click();
  await expect(page).not.toHaveURL(/picks=/);
  expect(errors).toEqual([]);
});

test('a pick that is not on their tape here brings up what other teams do with it', async ({ page }) => {
  await page.goto(`/${FOGHORNS}`);
  const setups = page.getByRole('region', { name: 'What they set up' });
  await page.getByRole('combobox', { name: 'Another agent' }).selectOption({ label: 'Killjoy' });
  await expect(page.getByText('Killjoy would be a surprise, so the rest of their tape counts less.')).toBeVisible();
  await expect(setups.getByText('Killjoy is not on their tape here.')).toBeVisible();
  await expect(setups.getByRole('button', { name: /^Turret/ }).first()).toBeVisible();
  // and the page opens with the answer to the question
  await expect(
    page.getByText(/^Killjoy is not on their tape here, so this is what other teams do with that agent: \d+% of rounds\./),
  ).toBeVisible();
});

test('the further ahead the match, the less is left of a habit', async ({ page }) => {
  await page.goto(`/${FOGHORNS}`);
  const plan = async () => Number(/plan on (\d+)%/.exec(await page.locator('.lede').innerText())![1]);
  const soon = await plan();
  await page.getByRole('combobox', { name: 'When you play them' }).selectOption({ label: 'three months' });
  await expect(page).toHaveURL(/ahead=2/);
  await expect.poll(plan).toBeLessThan(soon);
});

test('says where to go and what would change that, and draws whichever call is tapped', async ({ page, errors }) => {
  // five together against Lighthouse: one habit of theirs decides the call, so there is a second line about it
  await page.goto('/#/forecast?map=harbour&vs=901&size=5');
  const calls = page.locator('.advice .call');
  await expect(calls.first()).toContainText(/^[AB]Go [AB].*\.(Leave at|Right away).*site at \d:\d\d\. .* \d+% contact/);
  await expect(calls.first()).toHaveAttribute('aria-pressed', 'true');
  await expect(calls).toHaveCount(2);
  await expect(calls.last()).toContainText(/\? Go [AB]/);
  await calls.last().click();
  await expect(page).toHaveURL(/site=\d/);
  await expect(calls.last()).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('all rounds of the first habit are on the first screen, and one tap plays one', async ({ page, errors }) => {
  await page.goto(`/${FOGHORNS}`);
  const strip = page.locator('.story > .strip button');
  await expect(strip.first()).toBeVisible();
  const all = await strip.count();
  expect(all).toBeGreaterThan(50);
  await expect(page.getByText(new RegExp(`^${all} rounds in \\d+ matches, newest first, read from`))).toBeVisible();
  await strip.first().click();
  await expect(page.getByRole('status')).toContainText(/Round \d+ against/);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^See it in round \d+ against/ }).click();
  await expect(page.getByRole('status')).toContainText(/Round \d+ against/);
  expect(errors).toEqual([]);
});

test('the utility map counts what they placed, by place, match and moment, and plays any round of it', async ({
  page,
  errors,
}) => {
  await page.goto('/#/utility?map=harbour&vs=900&side=attack');
  const title = page.getByRole('heading', { level: 1 });
  await expect(title).toContainText(/^Cypher’s Trapwire at .* in \d+ of \d+ rounds\.$/);
  await expect(page.locator('.map canvas')).toBeVisible();
  const row = page.locator('.spots .warning').first();
  await expect(row).toContainText('Trapwire');
  await row.click();
  await expect(
    page.getByText(/^\d+% of rounds with Cypher, other teams \d+%\. By .+, usually before the barrier drops\./),
  ).toBeVisible();
  // one match: fewer rounds, the same sentence
  const rounds = async () => Number(/of (\d+) rounds\.$/.exec(await title.innerText())![1]);
  const all = await rounds();
  const matches = page.getByRole('combobox', { name: 'In which matches' });
  await matches.selectOption('match:0');
  await expect(page).toHaveURL(/among=match%3A0/);
  await expect.poll(rounds).toBeLessThan(all);
  await matches.selectOption('');
  await page
    .getByRole('button', { name: /Watch round \d+ .*Trapwire at/ })
    .first()
    .click();
  await expect(page.getByRole('status')).toContainText(/Round \d+ against/);
  await page.getByRole('button', { name: 'Back to all rounds' }).click();
  await expect(page.getByRole('status')).toBeHidden();
  await page.getByRole('combobox', { name: 'When', exact: true }).selectOption({ label: 'after the plant' });
  await expect(title).toHaveText(/^No things placed in \d+ rounds\.$|after|of/);
  expect(errors).toEqual([]);
});

test('the utility map says who has the Operator, how often, and how far forward', async ({ page, errors }) => {
  await page.goto('/#/utility?map=harbour&vs=900&side=attack');
  await page.getByRole('button', { name: 'Operator' }).click();
  await expect(page).toHaveURL(/show=operator/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^An Operator in \d+ of \d+ full buys\.$/);
  await expect(page.getByText(/The holder goes past their own barrier before 1:20 in \d+ of \d+: /)).toBeVisible();
  // how those rounds began, next to what holds for everybody, and the kills as arrows
  await expect(page.locator('.first-kills')).toContainText(
    /the first kill was theirs in \d+ of \d+ rounds, without it in \d+ of/,
  );
  await expect(page.locator('.first-kills')).toContainText(/Over all defenders it is \d+% with an Operator and \d+% without\./);
  await expect(page.locator('.first-kills')).toContainText(/Arrows on the map: (all \d+ kills|its only kill)/);
  await page.getByRole('checkbox', { name: 'Kills with it' }).uncheck();
  // and a link takes the whole question along
  await page.reload();
  await expect(page.getByRole('button', { name: 'Operator' })).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});

test('plans a way in, for any site, arrival and number of people', async ({ page, errors }) => {
  await page.goto(`/${FOGHORNS}`);
  const plan = page.getByRole('region', { name: 'The quiet way in' });
  await plan.getByRole('button', { name: /^B/ }).click();
  await expect(page).toHaveURL(/site=1/);
  await plan.getByRole('slider', { name: 'Arrival on the site' }).fill('30');
  await expect(page).toHaveURL(/arrive=30/);
  await expect(plan).toContainText('1:10');
  const risk = async () => Number((await plan.locator('.big').innerText()).replace('%', ''));
  const two = await risk();
  await page.getByRole('combobox', { name: 'How many go together' }).selectOption({ label: 'five' });
  await expect(plan).toContainText('for five together');
  await expect.poll(risk).toBeGreaterThan(two);
  expect(errors).toEqual([]);
});

test('tests a tripwire on their real attacks, and moves it with the keyboard', async ({ page, errors }) => {
  await page.goto(`/${FOGHORNS}&side=defend`);
  const lines = page.getByRole('region', { name: 'Where to listen for them' });
  await lines.getByRole('table').getByRole('button').first().click();
  await expect(lines).toContainText(/It would have noticed \d+ of the last \d+ attacks/);
  await expect(page.locator('.pin', { hasText: /notices \d+%/ })).toBeAttached();
  const before = await lines.locator('.evidence p').innerText();
  const end = page.getByRole('button', { name: /First end of your line/ });
  for (let i = 0; i < 30; i++) await end.press('ArrowRight');
  await expect(lines.locator('.evidence p')).not.toHaveText(before);
  expect(errors).toEqual([]);
});

test('reads the forecast out loud, or shows it where there is no voice', async ({ page, errors }) => {
  await page.goto(`/${FOGHORNS}`);
  await expect(page.getByRole('region', { name: 'The quiet way in' }).getByRole('slider')).toBeAttached();
  await page.getByRole('button', { name: 'Play the briefing' }).click();
  await expect(page.getByText('Attacking into Foghorns on Harbour.')).toBeVisible();
  await expect(page.getByText(/^Expect a Trapwire at .* rounds\. .*(plan on|as much next match)/)).toBeVisible({
    timeout: 10_000,
  });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Play the briefing' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the Back button undoes a change of opponent, not every nudge of a slider', async ({ page }) => {
  await page.goto(`/${FOGHORNS}`);
  const opponent = page.getByRole('combobox', { name: 'Opponent' });
  await opponent.selectOption({ label: 'Lighthouse' });
  await page.getByRole('slider', { name: 'Arrival on the site' }).fill('40');
  await page.goBack();
  await expect(opponent).toHaveValue('900');
});

test('the briefing fits on two sheets of paper, however much one writes', async ({ page }) => {
  await page.goto('/#/briefing?map=harbour&vs=900');
  await expect(page.getByRole('heading', { name: /The quiet way to [AB]/ })).toBeVisible();
  const notes = Array.from({ length: 9 }, (_, i) => `Call ${i + 1}: wait for the smoke.`).join('\n');
  await page.getByLabel('Our calls').fill(notes);
  await page.reload();
  await expect(page.getByLabel('Our calls')).toHaveValue(notes);
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(2);
});

test('the briefing says on paper what the forecast is for', async ({ page }) => {
  await page.goto('/#/briefing?map=harbour&vs=900&picks=killjoy&ahead=1');
  await expect(page.getByRole('heading', { name: /The quiet way to [AB]/ })).toBeVisible();
  // on both sheets, since they may be handed to different people
  await expect(page.getByText(/^For a match a month after their latest, .+, if they bring Killjoy\./)).toHaveCount(2);
});

test('a sheet that is too full gives up rows of its list, never its last lines', async ({ page }) => {
  // an A4 page on its side, inside the margins
  await page.setViewportSize({ width: 1039, height: 726 });
  await page.emulateMedia({ media: 'print' });
  await page.goto('/#/briefing?map=harbour&vs=900');
  const sheet = page.locator('.sheet').first();
  await expect(sheet.locator('.calls li').first()).toBeVisible();
  const state = () =>
    sheet.evaluate((paper) => {
      const list = paper.querySelector('.points .numbered')!;
      const edge = list.getBoundingClientRect().right - 1;
      const last = paper.querySelector('.points')!.lastElementChild!.getBoundingClientRect();
      return {
        hidden: [...list.children].filter((row) => row.getBoundingClientRect().left >= edge).length,
        cut: last.bottom > paper.getBoundingClientRect().bottom + 1,
      };
    });
  expect(await state()).toEqual({ hidden: 0, cut: false });
  // type half as large again, as a very long forecast would need: more than a page holds
  await page.addStyleTag({ content: '@media print { .sheet .points { font-size: 1.5rem !important } }' });
  const full = await state();
  expect(full.hidden).toBeGreaterThan(0);
  expect(full.cut).toBe(false);
});

test('says what is wrong when there is no data, and recovers', async ({ page }) => {
  await page.route('**/practice/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('no data to forecast from');
  await page.unroute('**/practice/**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/^Expect/);
});

test('the track record says so when it cannot be read', async ({ page }) => {
  await page.route('**/record.json', (route) => route.abort());
  await page.goto('/#/record');
  await expect(page.getByRole('alert')).toContainText('The track record did not load');
  await page.unroute('**/record.json');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Does it come true?');
});

test('forecasts, tables and plans work without a graphics card', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => null;
  });
  await page.goto(`/${FOGHORNS}`);
  await expect(page.locator('.map .chart')).toBeVisible();
  await expect(page.getByText(/risk that the first fight finds you on the way/)).toBeVisible();
});

test('a map that cannot be loaded does not take the forecast with it', async ({ page }) => {
  await page.route('**/MapView*.js', (route) => route.abort());
  await page.goto(`/${FOGHORNS}`);
  await expect(page.locator('.chart')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/^Expect/);
});

test('nonsense in the address is ignored', async ({ page, errors }) => {
  await page.goto('/#/forecast?map=harbour&vs=900&site=0.5&arrive=-3&size=12&ahead=x&picks=%3Cscript%3E,jett');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/^Expect/);
  await expect(page.getByRole('region', { name: 'The quiet way in' }).getByRole('slider')).toBeAttached();
  expect(errors).toEqual([]);
});

test('changing sides and opponents in a hurry leaves no errors', async ({ page, errors }) => {
  await page.goto(`/${FOGHORNS}`);
  await expect(page.locator('.map canvas')).toBeVisible();
  for (const to of [
    SANDBAR,
    `${FOGHORNS}&side=defend`,
    '#/utility',
    '#/briefing',
    FOGHORNS,
    '#/record',
    '#/utility?show=operator',
    `${SANDBAR}&side=defend`,
    FOGHORNS,
  ]) {
    await page.evaluate((hash) => (location.hash = hash), to);
    await page.waitForTimeout(120);
  }
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/^Expect/);
  expect(errors).toEqual([]);
});

async function violations(page: Page) {
  const found = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  return found.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

for (const [name, path] of [
  ['forecast', FOGHORNS],
  ['their attack', `${FOGHORNS}&side=defend`],
  ['utility map', '#/utility?map=harbour&vs=900&side=attack'],
  ['Operator', '#/utility?map=harbour&vs=900&side=attack&show=operator'],
  ['briefing', '#/briefing?map=harbour&vs=900'],
  ['track record', '#/record'],
] as const) {
  test(`no accessibility violations on the ${name} page`, async ({ page }) => {
    await page.goto(`/${path}`);
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.waitForTimeout(1500);
    expect(await violations(page)).toEqual([]);
  });
}

test('no accessibility violations with the evidence open and agents ticked', async ({ page }) => {
  await page.goto(`/${FOGHORNS}&picks=cypher,jett`);
  await page
    .getByRole('button', { name: /^Trapwire/ })
    .first()
    .click();
  await expect(page.getByText(/On tape in \d+ of \d+ rounds/)).toBeVisible();
  await page.waitForTimeout(1000);
  expect(await violations(page)).toEqual([]);
});
