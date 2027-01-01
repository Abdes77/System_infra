// The section "Prices" of a plan's page (TOF2S05, Q42.212), against the Stripe stand-in, in two cases.
// The first is the owner's journey by keyboard alone: take over the price the plan is sold at by its
// lookup key, make another one, put it in use and stop it, with the form and the question read at
// 360 px. The second reads the page itself with a price in use: at 360 px and by the accessibility
// rules, both directions, light and dark. States, refusals and what is sent are proven in
// apps/admin/test/plan-prices.test.tsx; here are the server, the sizes, the scans and the keys. Each
// case has a plan of its own: not public, sorted last by order and key, and retired at the end, so
// that no other test is offered it. The stand-in is all that is asked: nothing is bought.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { newId } from '../../packages/db/src/id';
import { call, unique } from '../helpers';
import { expectGone, expectSeen, scanTwice } from '../plan-pages';
import { ADMIN, signInStaff } from './helpers';

test.use({ viewport: { width: 1600, height: 1000 } });

const MOCK = 'http://127.0.0.1:12111';

/** Presses Tab until the element has the focus: what Tab does not reach fails here. */
async function tabTo(page: Page, to: Locator): Promise<void> {
  await expect(to).toBeVisible();
  for (let i = 0; i < 120; i++) {
    if (await to.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('Tab does not reach the element');
}
const enterAt = async (page: Page, to: Locator): Promise<void> => {
  await tabTo(page, to);
  await page.keyboard.press('Enter');
};

/** Nothing scrolls sideways at 360 px, and an open window stands inside it. */
async function fits360(page: Page, label: string): Promise<void> {
  await page.setViewportSize({ width: 360, height: 800 });
  // A window slides or fades in; it is measured where it comes to stand.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const wide = [...document.querySelectorAll('[role="dialog"]')].filter((el) => {
            const { left, right } = el.getBoundingClientRect();
            return left < -1 || right > window.innerWidth + 1;
          });
          return Math.max(document.documentElement.scrollWidth - window.innerWidth, wide.length);
        }),
      { message: `${label} at 360 px` },
    )
    .toBe(0);
  await page.setViewportSize({ width: 1600, height: 1000 });
}

/**
 * Signs the owner in, runs the case on a plan of its own, sold by its lookup key at 10.00 EUR a month,
 * and retires the plan after it.
 */
async function withPlan(page: Page, run: (key: string) => Promise<void>): Promise<void> {
  // No window slides or fades: what is pressed and measured stands still.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signInStaff(page, 'owner');
  const key = unique('zz-prices');
  const plan = {
    key,
    name: `Prices ${key}`,
    description: {},
    public: false,
    sort: 100_000,
    seatMin: 1,
    seatMax: null,
    billingPolicy: null,
    status: 'active',
  };
  try {
    expect((await call(page, ADMIN, 'plans.save', plan)).status).toBe(200);
    // The price the plan is sold at today, found at Stripe by the plan's key.
    const made = await fetch(`${MOCK}/mock/prices`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ lookup_key: key, unit_amount: 1000, tax_behavior: 'exclusive' }),
    });
    expect(made.status).toBe(200);
    await run(key);
  } finally {
    await call(page, ADMIN, 'plans.save', { ...plan, status: 'retired' });
  }
}

/** Opens the plan's page; `prices` is its section. */
async function openPlan(page: Page, key: string) {
  await page.goto(`http://${ADMIN}/plans/${key}`);
  const prices = page.locator('[data-slot="plan-prices"]');
  return { prices, inUse: prices.locator('tr[data-state="in_use"]') };
}

test('the owner takes over, makes, uses and stops a price, by keyboard', async ({ page }) => {
  await withPlan(page, async (key) => {
    const { prices, inUse } = await openPlan(page, key);
    const said = page.locator('[data-slot="page-said"]');
    await expectSeen(prices.locator('[data-slot="price-today"]'));
    // The keys begin at the section's title, not at the top of the menu: some forty presses less.
    await prices.getByRole('heading', { name: 'Prices', level: 2 }).focus();
    await enterAt(page, prices.getByRole('button', { name: 'Take over this price' }));
    await expectSeen(inUse);
    await expect(inUse).toContainText('€10.00');

    await enterAt(page, prices.getByRole('button', { name: 'Make a price' }));
    const drawer = page.getByRole('dialog', { name: 'Make a price (Test mode)' });
    await expect(drawer.getByLabel('Currency')).toHaveValue('EUR');
    await tabTo(page, drawer.getByLabel('Amount per user'));
    await page.keyboard.type('12.50');
    // The two about tax are one stop of Tab; Space chooses the one that has the focus.
    await tabTo(page, drawer.getByRole('radio', { name: 'tax is added' }));
    await page.keyboard.press('Space');
    await fits360(page, 'the form of a price');
    await enterAt(page, drawer.getByRole('button', { name: 'Save' }));
    await expectGone(drawer);
    await expect(said).toHaveText('Made. Nobody sees it until it is put in use.');

    await enterAt(page, prices.getByRole('button', { name: /^Put in use: €12\.50/ }));
    const question = page.getByRole('dialog', { name: 'Put this price in use?' });
    await expect(question.locator('[data-slot="ask-old"]')).toContainText('€10.00');
    await expect(question.locator('[data-slot="ask-new"]')).toContainText('€12.50');
    await fits360(page, 'the question before use');
    await enterAt(page, question.getByRole('button', { name: 'Put in use' }));
    await expectGone(question);
    await expect(inUse).toContainText('€12.50');

    await enterAt(page, prices.getByRole('button', { name: /^Stop: €12\.50/ }));
    const stop = page.getByRole('dialog', { name: 'Stop this price?' });
    await expect(stop).toContainText('This plan can then not be bought.');
    await enterAt(page, stop.getByRole('button', { name: 'Stop' }));
    await expectGone(stop);
    await expect(prices.locator('[data-slot="price-none-in-use"]')).toBeVisible();
    await expect(inUse).toHaveCount(0);
  });
});

test('the prices of a plan read at 360 px and by the rules, light and dark', async ({ page }) => {
  await withPlan(page, async (key) => {
    // The state the journey above reaches, by the same procedures: one price stopped, one in use.
    const write = async (procedure: string, input: Record<string, unknown>) => {
      const { version } = (await call(page, ADMIN, 'plans.prices', { key })).data;
      const body = { key, ...input, expectedVersion: version };
      expect((await call(page, ADMIN, procedure, body)).status, procedure).toBe(200);
    };
    const id = newId();
    const seen = { amountMinor: 1000, currency: 'EUR', interval: 'month' };
    await write('plans.priceAdopt', { seen });
    const next = { id, currency: 'EUR', amountMinor: 1250, interval: 'month', tax: 'exclusive' };
    await write('plans.priceMake', next);
    await write('plans.priceUse', { id });

    const { prices, inUse } = await openPlan(page, key);
    await expectSeen(inUse);
    await expect(inUse).toContainText('€12.50');
    await fits360(page, 'the prices');
    // Each reading of both directions and widths, light and then dark. The theme is a class of the
    // root element: no setting of the platform is touched.
    await scanTwice(page, 'the prices of a plan');
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    await scanTwice(page, 'the prices of a plan, dark');
    await page.evaluate(() => document.documentElement.classList.remove('dark'));
    await expect(prices).toBeVisible();
  });
});
