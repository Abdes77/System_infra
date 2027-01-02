// The price a company keeps (TOF2S09, Q42.207), the whole way: a company signs up and pays, staff
// change the price, the company adds a user at its old price, a new customer signs up at the new
// one. Every amount is read on the page and at the Stripe stand-in. The company begins in a trial
// without a card, so that `/billing` also says what paying costs before it pays. Staff work through
// their API (their page has e2e/admin/plan-prices.spec.ts). The plan is the test's own: public only
// while it runs, sorted last, and retired at the end. The stand-in is all that is asked.
import { randomUUID } from 'node:crypto';
import { expect, type Locator, type Page, test } from '@playwright/test';
import { newId } from '../packages/db/src/id';
import { literal, psql } from '../tools/db/lib.mjs';
import { scan } from './a11y/scan';
import { ADMIN, signInStaff } from './admin/helpers';
import { subscriptionIdOf } from './db';
import { call, expectToday, tenantHost, unique } from './helpers';
import { part } from './plan-pages';
import { emailedCode, messagesTo } from './ui';

const APP = 'app.localhost:3000';
const MOCK = 'http://127.0.0.1:12111';
const db = { db: 'erp_e2e' };
/** The two prices per user and month, in cents: no other test of the run sells at these. */
const OLD = 1130;
const NEW = 2370;
const KEPT = 'You keep this price. New customers pay another one.';
const KEPT_ENDS = 'The price you have kept so far ends when you change to this plan.';
const TAX = 'Tax is added where it applies. The payment page shows the final amount.';

test.use({ viewport: { width: 1600, height: 1000 } });

function makePlan(plan: string, offer: string): void {
  psql(
    `insert into platform.features (key) values ('billing.self_service') on conflict do nothing;
     insert into platform.plans (key, name, limits, status, public, sort, seat_min, seat_max)
       select ${literal(plan)}, 'Kept price', limits || '{"seats": 10}'::jsonb, 'active', true,
              100000, 1, 10
         from platform.plans where key = 'standard';
     insert into platform.plan_features (plan_key, feature_key)
       select ${literal(plan)}, feature_key from platform.plan_features where plan_key = 'standard'
       union select ${literal(plan)}, 'billing.self_service';
     insert into platform.trial_offers
         (id, scope, code, plan_key, days, card_required, max_uses, created_by)
       values (${literal(randomUUID())}, 'campaign', ${literal(offer)}, ${literal(plan)}, 14, false, 1,
               ${literal(randomUUID())});`,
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

/** The price per user and the number of users of the workspace's subscription at the stand-in. */
async function sold(subdomain: string) {
  const id = await subscriptionIdOf(subdomain);
  const { items } = await stripe<{
    items: { data: { quantity: number; price: { unit_amount: number } }[] };
  }>(`/v1/subscriptions/${id}`);
  return items.data.map((item) => [item.price.unit_amount, item.quantity]);
}

/** Every invoice of the subscription at the stand-in, as what it charges; the smallest first. */
async function charges(subdomain: string): Promise<number[]> {
  const id = await subscriptionIdOf(subdomain);
  const { data } = await stripe<{ data: { amount_due: number }[] }>(
    `/v1/invoices?subscription=${id}&limit=10`,
  );
  return data.map((invoice) => invoice.amount_due).sort((a, b) => a - b);
}

/** Staff make a price of the plan and put it in use. */
async function usePrice(staff: Page, key: string, amountMinor: number): Promise<void> {
  const prices = await call(staff, ADMIN, 'plans.prices', { key });
  expect(prices.status).toBe(200);
  const id = newId();
  const made = await call(staff, ADMIN, 'plans.priceMake', {
    key,
    id,
    currency: 'EUR',
    amountMinor,
    interval: 'month',
    tax: 'exclusive',
    expectedVersion: prices.data.version,
  });
  expect(made.status).toBe(200);
  const used = await call(staff, ADMIN, 'plans.priceUse', {
    key,
    id,
    expectedVersion: made.data.version,
  });
  expect(used.status).toBe(200);
}

/** From the signup link to the form that names the workspace, with the address confirmed. */
async function beginSignup(page: Page, query: string, email: string): Promise<void> {
  await page.goto(`http://${APP}/signup?${query}`);
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Send code', exact: true }).click();
  await page.getByLabel('Code').fill(await emailedCode(email, 0));
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}

async function nameWorkspace(page: Page, company: string, subdomain: string): Promise<void> {
  await page.getByLabel('Workspace name').fill(company);
  await page.getByLabel('Subdomain').fill(subdomain);
}

/** Tab, from where the focus is, reaches the element. */
async function tabTo(page: Page, to: Locator): Promise<void> {
  await expect(to).toBeVisible();
  for (let i = 0; i < 60; i++) {
    if (await to.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error('Tab does not reach the element');
}

/** Nothing scrolls sideways, and the changed part stands inside the window. */
async function fits(page: Page, changed: Locator, label: string): Promise<void> {
  await expect(changed).toBeVisible();
  const over = await changed.evaluate((el) => {
    const { left, right } = el.getBoundingClientRect();
    const out = left < -1 || right > window.innerWidth + 1 ? 1 : 0;
    return Math.max(document.documentElement.scrollWidth - window.innerWidth, out);
  });
  expect(over, `${label}: sideways at ${page.viewportSize()?.width} px`).toBe(0);
}

/** One changed part at 360 px, left to right and right to left, there with a scan. */
async function atPhone(page: Page, changed: Locator, label: string): Promise<void> {
  const language = page.locator('select[aria-label]').filter({ hasText: 'ar-XB' });
  await page.setViewportSize({ width: 360, height: 800 });
  await fits(page, changed, `${label}, en`);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await language.selectOption('ar-XB');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.setViewportSize({ width: 360, height: 800 });
  await scan(page, `${label} (360 px, ar-XB)`);
  await fits(page, changed, `${label}, ar-XB`);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await language.selectOption('en');
  await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');
}

test('a company keeps its price, a new customer pays the new one', async ({ page, browser }) => {
  test.setTimeout(90_000);
  const plan = unique('zz-keep');
  const offer = unique('zz-keep-offer');
  const subdomain = unique('zz');
  const host = tenantHost(subdomain);
  const company = unique('Kept');
  const staffContext = await browser.newContext();
  const visitorContext = await browser.newContext({ viewport: { width: 1600, height: 1000 } });

  try {
    const staff = await staffContext.newPage();
    await part(page, 'staff make the first price', async () => {
      makePlan(plan, offer);
      await signInStaff(staff, 'owner');
      await usePrice(staff, plan, OLD);
    });

    await part(page, 'a company signs up', async () => {
      const email = `${unique('kept')}@signup.test`;
      await beginSignup(page, `offer=${offer}&plan=${plan}`, email);
      await nameWorkspace(page, company, subdomain);
      const before = messagesTo(email).length;
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByLabel('Code').fill(await emailedCode(email, before));
      await page.getByRole('button', { name: 'Start the trial' }).click();
      await expectToday(page, host, company, 45_000);
    });

    await part(page, 'it reads what paying costs, and pays', async () => {
      await page.goto(`http://${host}/billing`);
      const beside = page.locator('[data-slot="billing-to-pay"]');
      await expect(beside).toContainText('€11.30 per seat and month');
      await expect(beside).toContainText('Total for 1 seat: €11.30 per month');
      await expect(beside).toContainText(TAX);
      const pay = page.getByRole('button', { name: 'Continue to payment' });
      await expect(pay).toHaveAccessibleDescription(/Total for 1 seat: €11\.30 per month/);
      await atPhone(page, beside, 'what paying costs');
      await page.getByRole('spinbutton', { name: 'Seats', exact: true }).focus();
      await tabTo(page, pay);
      await page.keyboard.press('Enter');
      await expect(page.getByText(`1 × 11.30 EUR per month`)).toBeVisible();
      await page.getByRole('button', { name: 'Pay', exact: true }).click();
      await expect(page).toHaveURL(`http://${host}/billing?checkout=done`);
      await expect(page.getByRole('button', { name: 'See what changes' })).toBeVisible({
        timeout: 40_000,
      });
      expect(await sold(subdomain)).toEqual([[OLD, 1]]);
      expect(await charges(subdomain)).toEqual([OLD]);
    });

    await part(page, 'staff change the price', async () => {
      await usePrice(staff, plan, NEW);
      // The number the question before "Put in use" gives: the companies that keep the old price.
      const { data } = await call(staff, ADMIN, 'plans.prices', { key: plan });
      const old = data.lines.find((line: { amountMinor: number }) => line.amountMinor === OLD);
      expect(old.tenantCount + data.unnoted).toBe(1);
    });

    await part(page, 'the company keeps its price and adds a user', async () => {
      await page.goto(`http://${host}/billing`);
      const own = page.locator(`[data-plan="${plan}"]`);
      await expect(own.locator('[data-slot="plan-price"]')).toContainText('€11.30');
      await expect(own.locator('[data-slot="plan-held"]')).toHaveText(KEPT);
      await expect(page.getByText('€23.70')).toHaveCount(0);
      await atPhone(page, own, 'the price that is kept');

      // Another plan, by keyboard: what it means for the kept price is said before any step.
      await own.getByRole('radio').focus();
      await page.keyboard.press('ArrowUp');
      // By its place, not its words: it is read in the other language too.
      const ends = page.locator('#billing-kept-ends');
      await expect(ends).toHaveText(KEPT_ENDS);
      const see = page.getByRole('button', { name: 'See what changes' });
      await expect(see).toHaveAccessibleDescription(KEPT_ENDS);
      await atPhone(page, ends, 'another plan from a kept price');
      await own.getByRole('radio').check();
      await expect(ends).toHaveCount(0);

      await page.getByRole('spinbutton', { name: 'Seats', exact: true }).fill('2');
      await see.click();
      const dialog = page.getByRole('dialog', { name: 'Confirm the change' });
      // A whole new period for two users at the old price; for the rest of this one at most one more.
      await expect(dialog.locator('[data-row="next"] dd')).toHaveText('€22.60');
      const due = await dialog.locator('[data-row="dueNow"] dd').innerText();
      const dueCents = Math.round(Number(due.replace('€', '')) * 100);
      expect(dueCents).toBeGreaterThan(OLD - 50);
      expect(dueCents).toBeLessThanOrEqual(OLD);
      await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
      await expect(page.getByText('Changed. The change reaches your workspace')).toBeVisible();
      expect(await sold(subdomain)).toEqual([[OLD, 2]]);
      // The first payment and this change: what is due now can be as much as the first payment was.
      expect(await charges(subdomain)).toEqual([dueCents, OLD]);
    });

    await part(page, 'a new customer pays the new price', async () => {
      const visitor = await visitorContext.newPage();
      const subdomainNew = unique('zz');
      const companyNew = unique('Newer');
      await beginSignup(visitor, `plan=${plan}`, `${unique('newer')}@signup.test`);
      await nameWorkspace(visitor, companyNew, subdomainNew);
      const shown = visitor.locator('[data-slot="signup-terms-price"]');
      await expect(shown).toContainText('€23.70 per seat and month');
      await expect(shown).toContainText('Total for 1 seat: €23.70 per month');
      await visitor.getByRole('button', { name: 'Continue to payment' }).click();
      await expect(visitor.getByText('1 × 23.70 EUR per month')).toBeVisible();
      await visitor.getByRole('button', { name: 'Pay', exact: true }).click();
      await expectToday(visitor, tenantHost(subdomainNew), companyNew, 45_000);
      expect(await sold(subdomainNew)).toEqual([[NEW, 1]]);
      expect(await charges(subdomainNew)).toEqual([NEW]);
    });
  } finally {
    endPlan(plan);
    await staffContext.close();
    await visitorContext.close();
  }
});
