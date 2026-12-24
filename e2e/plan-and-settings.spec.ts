// The customer pages for signup by an offer, usage, module settings and billing, as a journey of a
// new customer in two parts of at most 30 s each (autobuild/specs/TUI08, section 8). First a visitor
// follows the link of an offer, reads its terms, confirms the address and looks at the usage. Then
// a customer whose workspace began the same way, by calls, changes a module setting, pays on the
// stand-in during the trial and adds one seat. One sign-in each and no reload; the pages of the
// workspace are opened by the clicks a customer has. Refusals, conflicts and the states without
// figures are proven in the component tests (apps/client/test). Each part prints its seconds,
// because the whole journey has a budget. The plan has every feature from the start, so nothing
// waits for the server's 30 s copy of a workspace's state.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { literal, psql } from '../tools/db/lib.mjs';
import { call, signIn, tenantHost, unique } from './helpers';
import { part, scanEverywhere, scanOpen, sizePhone } from './plan-pages';
import { emailedCode, messagesTo } from './ui';

const APP = 'app.localhost:3000';
const MOCK = 'http://127.0.0.1:12111';
const db = { db: 'erp_e2e' };

test.use({ viewport: { width: 1600, height: 1000 } });

/**
 * A public plan with the features of `standard` and the two of the customer pages, 1 to 10 seats,
 * and a campaign offer on it: 14 days without a card, for one use.
 */
function makePlan(plan: string, offer: string): void {
  psql(
    `insert into platform.features (key) values ('billing.self_service'), ('settings.module')
       on conflict do nothing;
     insert into platform.plans (key, name, limits, status, public, sort, seat_min, seat_max)
       select ${literal(plan)}, 'Journey', limits || '{"seats": 10}'::jsonb, 'active', true, 99, 1, 10
         from platform.plans where key = 'standard';
     insert into platform.plan_features (plan_key, feature_key)
       select ${literal(plan)}, feature_key from platform.plan_features where plan_key = 'standard'
       union select ${literal(plan)}, 'billing.self_service'
       union select ${literal(plan)}, 'settings.module';
     insert into platform.trial_offers
         (id, scope, code, plan_key, days, card_required, max_uses, created_by)
       values (${literal(randomUUID())}, 'campaign', ${literal(offer)}, ${literal(plan)}, 14, false, 1,
               ${literal(randomUUID())});`,
    db,
  );
}

/** Nobody can take the offer or choose the plan any more; the workspace of the journey keeps it. */
function endPlan(plan: string): void {
  psql(
    `update platform.trial_offers set status = 'ended' where plan_key = ${literal(plan)};
     update platform.plans set status = 'retired', public = false where key = ${literal(plan)};`,
    db,
  );
}

/** The price of the plan in the stand-in, found there by the plan's key: 10.00 EUR a month. */
async function makePrice(plan: string): Promise<void> {
  const res = await fetch(`${MOCK}/mock/prices`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ lookup_key: plan, unit_amount: 1000 }),
  });
  expect(res.status).toBe(200);
}

/** An amount of the billing API (minor units of a currency with two digits) as English writes it. */
const money = (value: { amount: number; currency: string }): string =>
  new Intl.NumberFormat('en', {
    style: 'currency',
    currency: value.currency.toUpperCase(),
  }).format(value.amount / 100);

/** A link of the row "Plan pages", which every plan page has. */
const planLink = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Plan pages' }).getByRole('link', { name, exact: true });

/**
 * A signed-in founder's workspace in the trial of the offer: the calls of `/signup` and
 * `/signup/done`, which the first test drives by hand. Ends on its usage page.
 */
async function openWorkspace(
  page: Page,
  {
    email,
    company,
    subdomain,
    plan,
    offer,
  }: Record<'email' | 'company' | 'subdomain' | 'plan' | 'offer', string>,
): Promise<void> {
  await signIn(page, email, APP);
  const before = messagesTo(email).length;
  const host = tenantHost(subdomain);
  const started = await call(page, APP, 'signup.start', {
    workspaceName: company,
    subdomain,
    seats: 1,
    planKey: plan,
    offer,
  });
  expect(started.data).toMatchObject({ verify: true, trial: { days: 14, cardRequired: false } });
  const { signupId } = started.data;
  const code = await emailedCode(email, before);
  const verified = await call(page, APP, 'signup.verify', { signupId, code });
  expect(verified.data).toEqual({ ok: true });
  let handoffUrl = '';
  await expect
    .poll(
      async () => {
        handoffUrl = (await call(page, APP, 'signup.status', { signupId })).data?.handoffUrl ?? '';
        return handoffUrl;
      },
      { timeout: 45_000 },
    )
    .not.toBe('');
  // Redeemed without the page it leads to: the journey begins at its own first page.
  const { pathname, search } = new URL(handoffUrl);
  await page.goto(`http://${host}/api/health`);
  await page.evaluate(async (path) => {
    await fetch(path, { redirect: 'manual' });
  }, pathname + search);
  await page.goto(`http://${host}/settings/usage`);
  await expect(page.getByRole('heading', { name: 'Usage', level: 1 })).toBeVisible();
}

test('a visitor goes from an offer to a workspace and sees its usage', async ({ page }) => {
  test.setTimeout(120_000);
  const plan = unique('zz');
  const offer = unique('zz-offer');
  const email = `${unique('journey')}@signup.test`;
  const company = unique('Journey');
  const subdomain = unique('zz');
  const host = tenantHost(subdomain);

  try {
    await part(page, 'set-up, sign-in and workspace form', async () => {
      makePlan(plan, offer);
      await makePrice(plan);
      await page.goto(`http://${APP}/signup?offer=${offer}&plan=${plan}`);
      await page.getByLabel('Email').fill(email);
      await page.getByRole('button', { name: 'Send code' }).click();
      await page.getByLabel('Code').fill(await emailedCode(email, 0));
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByLabel('Workspace name').fill(company);
      await page.getByLabel('Subdomain').fill(subdomain);
      await expect(page.getByLabel('Offer code')).toHaveValue(offer);
    });

    await part(page, 'signup, terms and code', async () => {
      const before = messagesTo(email).length;
      await page.getByRole('button', { name: 'Continue to payment' }).click();
      await expect(page.getByText('14 days free.')).toBeVisible();
      await expect(page.getByText('your workspace becomes read-only')).toBeVisible();
      await scanEverywhere(page, 'signup, terms and code');
      await page.getByLabel('Code').fill(await emailedCode(email, before));
    });

    await part(page, 'the workspace opens', async () => {
      await page.getByRole('button', { name: 'Start the trial' }).click();
      await expect(page.getByRole('heading', { name: `Welcome to ${company}` })).toBeVisible({
        timeout: 45_000,
      });
      expect(new URL(page.url()).host).toBe(host);
    });

    await part(page, 'usage', async () => {
      await page.locator('[data-slot="user-menu"]').click();
      await page.getByRole('menuitem', { name: 'Members', exact: true }).click();
      await page.getByRole('link', { name: 'Usage', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Usage', level: 1 })).toBeVisible();
      // The founder is the one member; the plan has ten seats, the trial's offer 1 GiB of files.
      await expect(page.locator('[data-limit="seats"]')).toContainText('1 of 10');
      await expect(page.locator('[data-limit="storage.bytes"]')).toContainText('1.1 GB');
      await expect(page.getByText('Other limit')).toHaveCount(0);
      await scanEverywhere(page, 'usage');
    });
  } finally {
    endPlan(plan);
  }
});

test('a new customer changes a setting, pays in the trial and adds a seat', async ({ page }) => {
  test.setTimeout(120_000);
  const plan = unique('zz');
  const offer = unique('zz-offer');
  const email = `${unique('journey')}@signup.test`;
  const company = unique('Journey');
  const subdomain = unique('zz');
  const host = tenantHost(subdomain);

  try {
    await part(page, 'set-up and the workspace', async () => {
      makePlan(plan, offer);
      await makePrice(plan);
      await openWorkspace(page, { email, company, subdomain, plan, offer });
    });

    await part(page, 'module settings', async () => {
      await planLink(page, 'Module settings').click();
      const shell = page.locator('[data-module="shell"]');
      await expect(shell).toBeVisible();
      await sizePhone(page, 'module settings, the list');
      await shell.getByRole('link', { name: 'Navigation' }).click();
      const phone = page.locator('[data-setting="navigation.mobile"]');
      await expect(phone.locator('[data-source]')).toHaveText('Built in');
      await phone.getByRole('combobox').click();
      await page.getByRole('option', { name: 'Side menu and bottom bar', exact: true }).click();
      await phone.getByRole('button', { name: 'Save: Phone' }).click();
      await expect(phone.locator('[data-source]')).toHaveText('Your own');
      await expect(phone.locator('[data-slot="setting-inherited"]')).toContainText('(Built in)');
      await expect(phone.locator('[data-slot="setting-note"]')).toHaveText('Saved.');
      await scanEverywhere(page, 'module settings, with an own value');
    });

    await part(page, 'billing in the trial', async () => {
      await planLink(page, 'Billing').click();
      await expect(page.locator('[data-slot="billing-state"]')).toContainText('free trial');
      await expect(page.locator('[data-slot="trial"]')).toContainText('14 days left');
      const card = page.locator(`[data-plan="${plan}"]`);
      await expect(card.getByRole('radio')).toBeChecked();
      await expect(card.locator('[data-slot="plan-price"]')).toContainText('€10.00');
      await scanEverywhere(page, 'billing in the trial');
    });

    await part(page, 'payment', async () => {
      await page.getByRole('button', { name: 'Continue to payment' }).click();
      await page.getByRole('button', { name: 'Pay', exact: true }).click();
      await expect(page).toHaveURL(`http://${host}/billing?checkout=done`);
      // The page offers a change once it knows of the subscription. Until then it may say that the
      // payment is being processed; it asks again by itself.
      await expect(page.getByRole('button', { name: 'See what changes' })).toBeVisible({
        timeout: 40_000,
      });
    });

    await part(page, 'one seat more', async () => {
      const seats = page.getByRole('spinbutton', { name: 'Seats', exact: true });
      await expect(seats).toHaveValue('1');
      await seats.fill('2');
      const [answer] = await Promise.all([
        page.waitForResponse((r) => r.url().endsWith('/api/rpc/billing/preview')),
        page.getByRole('button', { name: 'See what changes' }).click(),
      ]);
      const preview = (await answer.json()).json;
      const dialog = page.getByRole('dialog', { name: 'Confirm the change' });
      const row = (key: string) => dialog.locator(`[data-row="${key}"] dd`);
      await expect(row('seatsBefore')).toHaveText('1');
      await expect(row('seatsAfter')).toHaveText('2');
      // The figures of the server, as they are; a seat more in a running month is due now.
      expect(preview.dueNow.amount).toBeGreaterThan(0);
      await expect(row('dueNow')).toHaveText(money(preview.dueNow));
      await expect(row('next')).toHaveText(money(preview.next));
      await scanOpen(page, 'the confirm step');
      await dialog.getByRole('button', { name: 'Confirm', exact: true }).click();
      await expect(page.getByText('Changed. The change reaches your workspace')).toBeVisible();
      const now = await call(page, host, 'billing.plans');
      expect(now.data.current).toMatchObject({ planKey: plan, seats: 2 });
    });
  } finally {
    endPlan(plan);
  }
});
