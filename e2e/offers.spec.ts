// Two offers side by side (docs/design/part-42.md 8, Q42.104 and Q42.113), as staff and their visitors
// meet them: staff publish an offer of a campaign with a title; a visitor of each link reads what that
// offer gives; one walks into the workspace, the other to the payment page; and when staff change the
// first offer, who has begun finishes on what they were shown, and a new visitor reads the new version.
// The offers are the test's own, on a plan of its own that is never public: a code opens it. What the
// staff page does one by one is in `admin/plans-offers.spec.ts`, the walk of a trial with every step in
// `signup-trial.spec.ts`; so the second offer and the change go through the staff API here. Each part
// prints its seconds, because the file has a budget of 25. The visitor's page shows the title from
// TOF1S09a on; the step that joins both reads it here too.
import { type Browser, expect, type Page, test } from '@playwright/test';
import { literal, psql } from '../tools/db/lib.mjs';
import { ADMIN, signInStaff } from './admin/helpers';
import { call, expectToday, signIn, tenantHost, unique } from './helpers';
import { expectGone, expectSeen, part } from './plan-pages';
import { emailedCode } from './ui';

const APP = 'app.localhost:3000';
const MOCK = 'http://127.0.0.1:12111';
const db = { db: 'erp_e2e' };

/** A plan with the features of `standard` that no visitor is shown, and its price: 10.00 EUR a month. */
async function makePlan(plan: string): Promise<void> {
  psql(
    `insert into platform.plans (key, name, limits, status, public, sort, seat_min, seat_max)
       select ${literal(plan)}, ${literal(plan)}, limits, 'active', false, 99, seat_min, seat_max
         from platform.plans where key = 'standard';
     insert into platform.plan_features (plan_key, feature_key)
       select ${literal(plan)}, feature_key from platform.plan_features where plan_key = 'standard';`,
    db,
  );
  const price = await fetch(`${MOCK}/mock/prices`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ lookup_key: plan, unit_amount: 1000 }),
  });
  expect(price.status).toBe(200);
}

/** Nobody can take the offers any more, and the plan is retired. */
function endPlan(plan: string): void {
  psql(
    `update platform.trial_offers set status = 'ended' where plan_key = ${literal(plan)};
     update platform.plans set status = 'retired' where key = ${literal(plan)};`,
    db,
  );
}

/** The offered version of the offer with this code, as staff read it. */
async function offerOf(staff: Page, planKey: string, code: string) {
  const { data } = await call(staff, ADMIN, 'trials.offers.list', { planKey });
  const found = (data.offers as { code: string; offered?: boolean }[]).filter(
    (o) => o.code === code && o.offered !== false,
  );
  expect(found).toHaveLength(1);
  return found[0] as Record<string, unknown>;
}

/** A visitor of their own, signed in, on the page that the link of the offer opens. */
async function visit(browser: Browser, email: string, link: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  await signIn(page, email, APP);
  await page.goto(`http://${APP}/signup${link}`);
  return page;
}

const termsOn = (page: Page) => page.locator('[data-slot="signup-terms"]');

/** Names the workspace and presses the button under the terms. */
async function goOn(page: Page, company: string, subdomain: string): Promise<void> {
  await page.getByLabel('Workspace name').fill(company);
  await page.getByLabel('Subdomain').fill(subdomain);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
}

test('two offers stand side by side, and a changed one keeps its word', async ({ browser }) => {
  test.setTimeout(60_000);
  const plan = unique('zz');
  const [campaign, withCard] = [unique('zz-week'), unique('zz-month')];
  const title = `A week to try ${campaign}`;
  const company = unique('Offers');
  const subdomain = unique('zz');
  const host = tenantHost(subdomain);
  const staff = await (await browser.newContext()).newPage();
  const contexts = [staff];
  const founder = `${unique('offers')}@signup.test`;
  const visitor = async (code: string, email = `${unique('offers')}@signup.test`) => {
    const page = await visit(browser, email, `?plan=${plan}&offer=${code}`);
    contexts.push(page);
    return page;
  };

  try {
    await part(staff, 'staff publish the two offers', async () => {
      await makePlan(plan);
      await signInStaff(staff, 'owner');
      await staff.goto(`http://${ADMIN}/trials`);
      await staff.getByRole('button', { name: 'New offer' }).click();
      const drawer = staff.getByRole('dialog', { name: 'New offer' });
      await drawer.getByRole('textbox', { name: 'Code', exact: true }).fill(campaign);
      await drawer.getByRole('combobox', { name: 'Plan', exact: true }).selectOption(plan);
      await drawer.getByRole('textbox', { name: 'Number of days', exact: true }).fill('7');
      await drawer.getByRole('checkbox', { name: 'A card is needed to start' }).uncheck();
      await drawer.getByRole('textbox', { name: 'Title (English)' }).fill(title);
      await drawer.getByRole('button', { name: 'Publish', exact: true }).click();
      await staff
        .getByRole('dialog', { name: 'Publish this offer?' })
        .getByRole('button', { name: 'Publish', exact: true })
        .click();
      await expectSeen(staff.getByText(`The offer ${campaign} is published.`));
      await expectGone(drawer);
      const made = await call(staff, ADMIN, 'trials.offers.save', {
        scope: 'campaign',
        code: withCard,
        planKey: plan,
        days: 30,
        cardRequired: true,
        status: 'active',
      });
      expect(made.status, JSON.stringify(made.data)).toBe(200);
    });

    const first = await visitor(campaign, founder);
    await part(first, 'the first link: 7 days, no card; the mailed code is asked for', async () => {
      const terms = termsOn(first);
      await expect(terms).toContainText('Free for 7 days.');
      await expect(terms).toContainText('No card is needed.');
      await goOn(first, company, subdomain);
      await expectSeen(first.getByRole('button', { name: 'Start the trial' }));
    });

    const second = await visitor(withCard);
    await part(second, 'the second link: 30 days with a card, and the payment page', async () => {
      const terms = termsOn(second);
      await expect(terms).toContainText('Free for 30 days.');
      await expect(terms).not.toContainText('No card is needed.');
      await goOn(second, unique('Offers'), unique('zz'));
      await second.getByRole('button', { name: 'Continue to payment' }).click();
      // The stand-in's page, with the trial of this offer.
      await expectSeen(second.getByRole('button', { name: 'Pay', exact: true }));
      expect(new URL(second.url()).port).toBe(new URL(MOCK).port);
    });

    await part(
      staff,
      'staff change the first offer; a new visitor reads the new version',
      async () => {
        const { id, version } = await offerOf(staff, plan, campaign);
        // What is left out of the save stays as it is: the title, the limits and what is switched off.
        const changed = await call(staff, ADMIN, 'trials.offers.save', {
          ...{ id, scope: 'campaign', code: campaign, planKey: plan, cardRequired: false },
          ...{ days: 10, expectedVersion: version },
        });
        expect(changed.status, JSON.stringify(changed.data)).toBe(200);
        expect(changed.data.title).toEqual({ en: title });
        const next = await visitor(campaign);
        await expect(termsOn(next)).toContainText('Free for 10 days.');
      },
    );

    await part(first, 'who had begun finishes on the 7 days they were shown', async () => {
      // The first message was the code of the sign-in.
      await first.getByLabel('Code').fill(await emailedCode(founder, 1));
      await first.getByRole('button', { name: 'Start the trial' }).click();
      await expectToday(first, host, company, 30_000);
      await first.goto(`http://${host}/billing`);
      await expect(first.locator('[data-slot="trial"]')).toContainText(/\b7 days left/);
    });
  } finally {
    await Promise.all(contexts.map((page) => page.context().close()));
    endPlan(plan);
  }
});
