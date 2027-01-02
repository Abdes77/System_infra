// An offer with a price of its own (TOF3S05, Q42.303), the whole way: staff make two prices and use the
// first, make an offer with the second as a draft and publish it on `/trials`; a visitor by its link is
// shown and pays the second, a visitor without it the first. Every amount is read on the page and at the
// Stripe stand-in. The offer is a trial with a card, so its price is charged when the trial ends, which
// the stand-in does at once. The plan is the test's own: public only while it runs, sorted last, and
// retired at the end. The stand-in is all that is asked. Prices are made through the staff API (their page
// has e2e/admin/plan-prices.spec.ts); states and refusals are in apps/admin/test/offer-price.test.tsx, the
// way on after a refused trial in apps/client/test/signup-without-offer.test.tsx.
import { expect, type Locator, type Page, test } from '@playwright/test';
import { newId } from '../packages/db/src/id';
import { literal, psql } from '../tools/db/lib.mjs';
import { scan } from './a11y/scan';
import { ADMIN, signInStaff } from './admin/helpers';
import { subscriptionIdOf } from './db';
import { call, unique } from './helpers';
import { expectGone, expectSeen, openByMenu, part } from './plan-pages';
import { emailedCode } from './ui';

const APP = 'app.localhost:3000';
const MOCK = 'http://127.0.0.1:12111';
const db = { db: 'erp_e2e' };
/** The two prices per user and month, in cents: no other test of the run sells at these. */
const PLANS = 1310;
const OFFERS = 470;
const [PLANS_SAID, OFFERS_SAID] = ['€13.10', '€4.70'];

test.use({ viewport: { width: 1600, height: 1000 } });

function makePlan(plan: string): void {
  psql(
    `insert into platform.plans (key, name, limits, status, public, sort, seat_min, seat_max)
       select ${literal(plan)}, ${literal(`Plan ${plan}`)}, limits || '{"seats": 10}'::jsonb, 'active',
              true, 100000, 1, 10
         from platform.plans where key = 'standard';
     insert into platform.plan_features (plan_key, feature_key)
       select ${literal(plan)}, feature_key from platform.plan_features where plan_key = 'standard';`,
    db,
  );
}

function endPlan(plan: string): void {
  psql(
    `update platform.trial_offers set status = 'ended' where plan_key = ${literal(plan)};
     update platform.plans set status = 'retired', public = false where key = ${literal(plan)};`,
    db,
  );
}

/** Reads the stand-in as the server does, with a test key of no account. */
async function stripe<T>(path: string): Promise<T> {
  const res = await fetch(`${MOCK}${path}`, {
    headers: { authorization: 'Bearer sk_test_browser' },
  });
  expect(res.status, path).toBe(200);
  return (await res.json()) as T;
}

/**
 * The workspace is made and has its subscription. That it opens is what e2e/signup.spec.ts shows; drawing
 * it twice here would take half of the time of this file.
 */
async function bought(subdomain: string): Promise<void> {
  await expect
    .poll(() => subscriptionIdOf(subdomain).catch(() => null), {
      timeout: 45_000,
      intervals: [100],
    })
    .not.toBeNull();
}

/** What the workspace's subscription is sold at, and every invoice of it, at the stand-in. */
async function atStripe(subdomain: string) {
  const id = await subscriptionIdOf(subdomain);
  const [{ items }, { data }] = await Promise.all([
    stripe<{ items: { data: { quantity: number; price: { unit_amount: number } }[] } }>(
      `/v1/subscriptions/${id}`,
    ),
    stripe<{ data: { amount_due: number }[] }>(`/v1/invoices?subscription=${id}&limit=10`),
  ]);
  return {
    sold: items.data.map((item) => [item.price.unit_amount, item.quantity]),
    charged: data.map((invoice) => invoice.amount_due),
  };
}

/** The trial of the workspace's subscription ends at the stand-in, and the first payment succeeds. */
async function endTrial(subdomain: string): Promise<void> {
  const id = await subscriptionIdOf(subdomain);
  const res = await fetch(`${MOCK}/mock/subscriptions/${id}/invoice`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ outcome: 'paid' }),
  });
  expect(res.status).toBe(200);
}

/** Staff make a price of the plan, and put it in use where that is asked. */
async function makePrice(staff: Page, key: string, amountMinor: number, use: boolean) {
  const prices = await call(staff, ADMIN, 'plans.prices', { key });
  expect(prices.status).toBe(200);
  const id = newId();
  const terms = { currency: 'EUR', amountMinor, interval: 'month', tax: 'exclusive' };
  const { version } = prices.data;
  const made = await call(staff, ADMIN, 'plans.priceMake', {
    key,
    id,
    ...terms,
    expectedVersion: version,
  });
  expect(made.status).toBe(200);
  if (use) {
    const input = { key, id, expectedVersion: made.data.version };
    expect((await call(staff, ADMIN, 'plans.priceUse', input)).status).toBe(200);
  }
  return id;
}

/** From a signup link to the form with the workspace named and its terms read. */
async function beginSignup(page: Page, query: string, email: string, name: string, sub: string) {
  await page.goto(`http://${APP}/signup?${query}`);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await page.getByLabel('Code').fill(await emailedCode(email, 0));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Workspace name').fill(name);
  await page.getByLabel('Subdomain').fill(sub);
}

/**
 * The field at 360 px, right to left in the longer texts of the test language, with a scan: nothing leaves
 * the window. (The whole drawer at phone width, left to right: e2e/admin/plans-offers.spec.ts.)
 */
async function fitsPhone(page: Page, field: Locator): Promise<void> {
  // The language is chosen at desktop width, where the header always shows the switch.
  const language = page.locator('select[aria-label]').filter({ hasText: 'ar-XB' });
  await language.selectOption('ar-XB');
  await page.waitForFunction(() => document.documentElement.dir === 'rtl');
  await page.setViewportSize({ width: 360, height: 800 });
  await field.scrollIntoViewIfNeeded();
  const out = await field.evaluate((el) => {
    const boxes = [el, ...el.querySelectorAll('*')].map((one) => one.getBoundingClientRect());
    return boxes.filter((box) => box.left < -1 || box.right > window.innerWidth + 1).length;
  });
  expect(out, 'parts of the field outside the window').toBe(0);
  const sideways = () => document.documentElement.scrollWidth - window.innerWidth;
  expect(await page.evaluate(sideways), 'sideways at 360 px').toBe(0);
  await scan(page, 'the price of an offer (360 px, ar-XB)');
  await page.setViewportSize({ width: 1600, height: 1000 });
  await language.selectOption('en');
  await page.waitForFunction(() => document.documentElement.dir === 'ltr');
}

test('who comes by an offer pays its price, and everybody else the price of the plan', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const plan = unique('zz-own');
  const code = unique('zz-own-offer');
  const staffContext = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const otherContext = await browser.newContext({ viewport: { width: 1600, height: 1000 } });

  try {
    const staff = await staffContext.newPage();
    await staff.emulateMedia({ reducedMotion: 'reduce' });
    let own = '';
    await part(page, 'staff make two prices and use the first', async () => {
      makePlan(plan);
      await signInStaff(staff, 'owner');
      await makePrice(staff, plan, PLANS, true);
      own = await makePrice(staff, plan, OFFERS, false);
    });

    const makeDraft = async () => {
      await staff.goto(`http://${ADMIN}/trials`);
      await staff.getByRole('button', { name: 'New offer' }).click();
      const drawer = staff.getByRole('dialog', { name: 'New offer' });
      await drawer.getByRole('textbox', { name: 'Code', exact: true }).fill(code);
      await drawer.getByRole('combobox', { name: 'Plan', exact: true }).selectOption(plan);
      await drawer.getByRole('textbox', { name: 'Number of days', exact: true }).fill('14');
      await drawer.getByRole('checkbox', { name: 'A card is needed to start' }).check();
      await expectSeen(drawer.getByRole('group', { name: 'Price', exact: true }));
      // By its place, not its name: it is looked at in the other language too.
      const field = staff.locator('[data-field="offer-priceId"]');
      const pays = field.locator('[data-slot="price-pays"]');
      await expect(pays).toContainText(PLANS_SAID);
      // By the keyboard: from the first choice down to the price that is in use nowhere.
      const choice = field.getByRole('radio', { name: new RegExp(`${OFFERS_SAID}.*per month`) });
      await expectSeen(choice);
      await field.getByRole('radio').first().focus();
      for (let i = 0; i < 2 && !(await choice.isChecked()); i++) {
        await staff.keyboard.press('ArrowDown');
      }
      await expect(choice).toBeChecked();
      await expect(pays).toContainText(OFFERS_SAID);
      await expect(pays).not.toContainText(PLANS_SAID);
      await fitsPhone(staff, field);
      await drawer.getByRole('button', { name: 'Save as draft' }).click();
      await expectSeen(staff.getByText(`The offer ${code} is saved as a draft.`));
      await expectGone(drawer);
    };
    const publish = async () => {
      const row = staff.locator('[data-offer]').filter({ hasText: code });
      await expect(row.locator('[data-slot="offer-price"]')).toContainText(OFFERS_SAID);
      await row.getByRole('button', { name: `Change the offer ${code}` }).click();
      const drawer = staff.getByRole('dialog', { name: 'Change the offer' });
      await expect(
        drawer.getByRole('radio', { name: new RegExp(`${OFFERS_SAID}.*per month`) }),
      ).toBeChecked();
      await drawer.getByRole('button', { name: 'Publish', exact: true }).click();
      const question = staff.getByRole('dialog', { name: 'Publish this offer?' });
      await question.getByRole('button', { name: 'Publish', exact: true }).click();
      await expectSeen(staff.getByText(`The offer ${code} is published.`));
    };
    const planSaysSo = async () => {
      await openByMenu(staff, 'Plans');
      await staff.getByRole('link', { name: `Plan ${plan}` }).click();
      const offers = staff.locator(`tr[data-price="${own}"] [data-label="Offers"]`);
      await expectSeen(offers);
      await expect(offers).toHaveText('1');
    };
    const byTheLink = async () => {
      const email = `${unique('own')}@signup.test`;
      const subdomain = unique('zz');
      await beginSignup(page, `offer=${code}&plan=${plan}`, email, unique('Own'), subdomain);
      const shown = page.locator('[data-slot="signup-terms-price"]');
      await expect(shown).toContainText(`${OFFERS_SAID} per seat and month`);
      await expect(shown).toContainText(`Total for 1 seat: ${OFFERS_SAID} per month`);
      await expect(page.getByText(PLANS_SAID)).toHaveCount(0);
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByRole('button', { name: 'Continue to payment' }).click();
      await expect(page.getByText('1 × 4.70 EUR per month')).toBeVisible();
      await page.getByRole('button', { name: 'Pay', exact: true }).click();
      await bought(subdomain);
      // Free so far; then the trial ends, and the first payment is the offer's price.
      const free = await atStripe(subdomain);
      expect(free).toEqual({ sold: [[OFFERS, 1]], charged: [0] });
      await endTrial(subdomain);
      expect((await atStripe(subdomain)).charged.sort()).toEqual([0, OFFERS]);
    };
    const withoutIt = async () => {
      const visitor = await otherContext.newPage();
      const subdomain = unique('zz');
      const email = `${unique('plain')}@signup.test`;
      await beginSignup(visitor, `plan=${plan}`, email, unique('Plain'), subdomain);
      const shown = visitor.locator('[data-slot="signup-terms-price"]');
      await expect(shown).toContainText(`Total for 1 seat: ${PLANS_SAID} per month`);
      await expect(visitor.getByText(OFFERS_SAID)).toHaveCount(0);
      await visitor.getByRole('button', { name: 'Continue to payment' }).click();
      await expect(visitor.getByText('1 × 13.10 EUR per month')).toBeVisible();
      await visitor.getByRole('button', { name: 'Pay', exact: true }).click();
      await bought(subdomain);
      // Else the workspace is drawn beside what staff do.
      await visitor.close();
      expect(await atStripe(subdomain)).toEqual({ sold: [[PLANS, 1]], charged: [PLANS] });
    };
    // Side by side where nothing of one is needed by the other: the file has a budget of seconds.
    await part(page, 'staff make and publish the offer; a visitor without it buys', async () => {
      await Promise.all([makeDraft().then(publish), withoutIt()]);
    });
    await part(page, 'a visitor by the link buys; the plan names the offer', async () => {
      await Promise.all([byTheLink(), planSaysSo()]);
    });
  } finally {
    endPlan(plan);
    await staffContext.close();
    await otherContext.close();
  }
});
