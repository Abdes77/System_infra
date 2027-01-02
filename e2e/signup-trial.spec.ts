// A trial without a card, as a first customer goes through it: the terms before the button, the
// mailed code, the workspace, the days left on `/billing`, and nothing at the payment service. The
// offer is the seed's start offer (tools/seed/start-values.mjs), on a public plan of the test's own:
// an offer on `standard` would change what other files meet, which sign up there and pay.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { literal, psql } from '../tools/db/lib.mjs';
import { START_OFFERS } from '../tools/seed/start-values.mjs';
import { call, expectToday, tenantHost, unique } from './helpers';
import { expectSeen, part } from './plan-pages';
import { emailedCode, messagesTo } from './ui';

const APP = 'app.localhost:3000';
const MOCK = 'http://127.0.0.1:12111';
const db = { db: 'erp_e2e' };
const offer = START_OFFERS[0] as (typeof START_OFFERS)[number];

/** A public plan as `standard` is, with its features, and on it the start offer field by field. */
function makePlan(plan: string): void {
  const { scope, code, days, cardRequired, featuresOff, limits } = offer;
  psql(
    `insert into platform.plans (key, name, limits, status, public, sort, seat_min, seat_max)
       select ${literal(plan)}, ${literal(plan)}, limits, 'active', true, 99, seat_min, seat_max
         from platform.plans where key = 'standard';
     insert into platform.plan_features (plan_key, feature_key)
       select ${literal(plan)}, feature_key from platform.plan_features where plan_key = 'standard';
     insert into platform.trial_offers
         (id, scope, code, plan_key, days, card_required, features_off, limits, created_by)
       values (${literal(randomUUID())}, ${literal(scope)},
               ${code === null ? 'null' : literal(code)}, ${literal(plan)}, ${Number(days)},
               ${cardRequired ? 'true' : 'false'},
               string_to_array(${literal(featuresOff.join(','))}, ','),
               ${literal(JSON.stringify(limits))}::jsonb, ${literal(randomUUID())});`,
    db,
  );
}

/** Nobody can take the offer or choose the plan any more. */
function endPlan(plan: string): void {
  psql(
    `update platform.trial_offers set status = 'ended' where plan_key = ${literal(plan)};
     update platform.plans set status = 'retired', public = false where key = ${literal(plan)};`,
    db,
  );
}

/** What the stand-in holds of customers, Checkout sessions, subscriptions and invoices. */
async function paymentCounts(): Promise<Record<string, number>> {
  const res = await fetch(`${MOCK}/mock/counts`);
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, number>;
}

test('a trial without a card starts with its terms and nothing at the payment service', async ({
  page,
}) => {
  test.setTimeout(60_000);
  // The walk is the one of a card-less trial: the seed's offer has to be one.
  expect(offer.cardRequired).toBe(false);
  const plan = unique('zz');
  const email = `${unique('trial')}@signup.test`;
  const company = unique('Trial');
  const subdomain = unique('zz');
  const host = tenantHost(subdomain);
  const paymentPages: string[] = [];
  page.context().on('request', (request) => {
    if (new URL(request.url()).port === new URL(MOCK).port) paymentPages.push(request.url());
  });
  let counts: Record<string, number> = {};

  try {
    await part(page, 'set-up, sign-in and workspace form', async () => {
      makePlan(plan);
      const price = await fetch(`${MOCK}/mock/prices`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ lookup_key: plan, unit_amount: 1000 }),
      });
      expect(price.status).toBe(200);
      // Before the first page: a customer made by the sign-in or by reading the terms counts too.
      counts = await paymentCounts();
      await page.goto(`http://${APP}/signup?plan=${plan}`);
      await page.getByLabel('Email').fill(email);
      await page.getByRole('button', { name: 'Send code', exact: true }).click();
      await page.getByLabel('Code').fill(await emailedCode(email, 0));
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await page.getByLabel('Workspace name').fill(company);
      await page.getByLabel('Subdomain').fill(subdomain);
      await page.getByLabel('Seats').fill('2');
    });

    await part(page, 'the terms, then the button', async () => {
      const terms = page.locator('[data-slot="signup-terms"]');
      await expectSeen(terms.getByRole('heading', { name: 'What you get and what it costs' }));
      await expect(terms).toContainText('Total for 2 seats: €20.00 per month');
      await expect(terms).toContainText(`Plan: ${plan}`);
      await expect(terms).toContainText(new RegExp(`Free for ${offer.days} days?\\.`));
      await expect(terms).toContainText('No card is needed.');
      await expect(terms).toContainText('Not included:');
      await expect(terms.getByRole('listitem')).toHaveCount(offer.featuresOff.length);
      await expect(terms.getByRole('listitem').filter({ hasText: 'Your own domain' })).toHaveCount(
        1,
      );
      await expect(terms).toContainText(new RegExp(`At most ${offer.limits.seats} users?\\.`));
      await expect(terms).toContainText(
        new RegExp(`At most ${offer.limits['records.count']} records?\\.`),
      );
      await expect(terms).toContainText('€10.00 per seat and month');
      await expect(terms).toContainText('Tax is added where it applies.');
      await expect(terms).toContainText('the workspace turns read-only');
    });

    await part(page, 'the code and the workspace', async () => {
      const before = messagesTo(email).length;
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await expectSeen(page.getByRole('button', { name: 'Start the trial' }));
      await page.getByLabel('Code').fill(await emailedCode(email, before));
      await page.getByRole('button', { name: 'Start the trial' }).click();
      await expectToday(page, host, company, 30_000);
    });

    await part(page, 'billing in the trial', async () => {
      await page.goto(`http://${host}/billing`);
      await expect(page.locator('[data-slot="billing-state"]')).toContainText('free trial');
      await expect(page.locator('[data-slot="trial"]')).toContainText(
        new RegExp(`\\b${offer.days} days? left`),
      );
    });

    await part(page, 'nothing at the payment service', async () => {
      expect(await paymentCounts()).toEqual(counts);
      expect(paymentPages).toEqual([]);
      const me = await call(page, host, 'me.get');
      const workspace = literal(me.data.tenant.id);
      // One row of the workspace, and it names no customer.
      expect(
        psql(
          `select count(*), count(stripe_customer_id) from auth.organization where id = ${workspace}`,
          db,
        ),
      ).toBe('1|0');
      expect(
        psql(`select count(*) from auth.subscription where reference_id = ${workspace}`, db),
      ).toBe('0');
    });
  } finally {
    endPlan(plan);
  }
});
