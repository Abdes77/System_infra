// Going on with the next offer, as the person who pays meets it (docs/design/part-42.md, Q42.109): the
// offer a workspace was on is over and it is read-only; `/billing` names a paid plan and the next offer;
// one invitation is too many, is revoked there, and one press and one question later the workspace
// works again, without a reload. All of it on a page 360 px wide, by the keyboard from the button on,
// and read in both directions. The offers and the plan are the test's own; no name in the code under
// test comes from them. What the numbers and the refusals do is held by the tests of the page and of
// the server.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { literal, psql } from '../tools/db/lib.mjs';
import { expectNoSidewaysScroll, scanNow, useLanguage } from './a11y/walk';
import { call, expectToday, signIn, tenantHost, unique } from './helpers';
import { expectSeen, part } from './plan-pages';
import { emailedCode, messagesTo } from './ui';

const APP = 'app.localhost:3000';
const MOCK = 'http://127.0.0.1:12111';
const db = { db: 'erp_e2e' };
const WIDE = { width: 1280, height: 800 };
const NARROW = { width: 360, height: 800 };

/** A plan of the test's own with two offers: 14 days for three users, then one without an end for one. */
function makeOffers(plan: string, code: string, title: string): void {
  const [first, next] = [randomUUID(), randomUUID()];
  const offer = (values: string) =>
    `insert into platform.trial_offers
         (id, family, next_family, scope, code, plan_key, days, card_required, limits, record_types,
          title, created_by)
       values (${values}, ${literal(randomUUID())});`;
  psql(
    `insert into platform.plans (key, name, limits, status, public, sort, seat_min, seat_max)
       select ${literal(plan)}, ${literal(plan)}, limits, 'active', false, 99, seat_min, seat_max
         from platform.plans where key = 'standard';
     insert into platform.features (key) values ('billing.offers') on conflict do nothing;
     insert into platform.plan_features (plan_key, feature_key)
       select ${literal(plan)}, feature_key from platform.plan_features where plan_key = 'standard'
       union select ${literal(plan)}, 'billing.offers';
     ${offer(`${literal(next)}, ${literal(next)}, null, 'campaign', ${literal(`${code}-next`)},
              ${literal(plan)}, null, false, '{"seats": 1, "records.count": 500}'::jsonb,
              array['company', 'contact'], jsonb_build_object('en', ${literal(title)}::text)`)}
     ${offer(`${literal(first)}, ${literal(first)}, ${literal(next)}, 'campaign', ${literal(code)},
              ${literal(plan)}, 14, false, '{"seats": 3}'::jsonb, null, null`)}`,
    db,
  );
}

/** Nobody can take the offers any more, and the plan is retired. */
function endPlan(plan: string): void {
  psql(
    `update platform.trial_offers set status = 'ended' where plan_key = ${literal(plan)};
     update platform.plans set status = 'retired' where key = ${literal(plan)};`,
    db,
  );
}

test('an ended offer, and on with the next one', async ({ page }) => {
  test.setTimeout(90_000);
  const plan = unique('zz');
  const code = unique('zz-first');
  const title = `Small ${unique('zz')}`;
  const email = `${unique('next')}@signup.test`;
  const invited = `${unique('invited')}@signup.test`;
  const company = unique('Next');
  const subdomain = unique('zz');
  const host = tenantHost(subdomain);
  await page.setViewportSize(WIDE);

  try {
    await part(page, 'a workspace on the first offer, with an open invitation', async () => {
      makeOffers(plan, code, title);
      const price = await fetch(`${MOCK}/mock/prices`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ lookup_key: plan, unit_amount: 1000 }),
      });
      expect(price.status).toBe(200);
      await signIn(page, email, APP);
      await page.goto(`http://${APP}/signup?plan=${plan}&offer=${code}`);
      await page.getByLabel('Workspace name').fill(company);
      await page.getByLabel('Subdomain').fill(subdomain);
      const before = messagesTo(email).length;
      await page.getByRole('button', { name: 'Continue', exact: true }).click();
      await expectSeen(page.getByRole('button', { name: 'Start the trial' }));
      await page.getByLabel('Code').fill(await emailedCode(email, before));
      await page.getByRole('button', { name: 'Start the trial' }).click();
      await expectToday(page, host, company, 30_000);
      const { members } = (await call(page, host, 'members.list')).data;
      const invitation = { email: invited, roleIds: members[0].roleIds };
      expect((await call(page, host, 'members.invite', invitation)).status).toBe(200);
    });

    await part(page, 'the offer is over', async () => {
      const id = (await call(page, host, 'me.get')).data.tenant.id;
      psql(
        `update platform.tenant_billing set trial_ends_at = now() - interval '1 day'
          where tenant_id = ${literal(id)}`,
        db,
      );
      // The server keeps the state of a workspace for at most 30 seconds.
      await expect
        .poll(async () => (await call(page, host, 'me.get')).data.stage, { timeout: 40_000 })
        .toBe('restricted');
    });

    const next = page.locator('[data-slot="next-offer"]');
    const goOn = next.getByRole('button', { name: `Go on with ${title}` });
    await part(page, 'both ways on, and who is too many', async () => {
      await page.goto(`http://${host}/billing`);
      await expectSeen(page.getByRole('button', { name: 'Add payment' }));
      await expectSeen(next.getByRole('heading', { name: `Go on with ${title}` }));
      await expect(next).toContainText('It has no end.');
      await expect(next).toContainText(
        'People here, open invitations included: 2. This offer allows 1.',
      );
      await expect(goOn).toHaveCount(0);
      await useLanguage(page, 'ar-XB');
      await page.setViewportSize(NARROW);
      await expectNoSidewaysScroll(page);
      await scanNow(page, 'billing, next offer, too many people, right to left');
      await page.setViewportSize(WIDE);
      await useLanguage(page, 'en');
      await page.setViewportSize(NARROW);
      await expectNoSidewaysScroll(page);
      await scanNow(page, 'billing, next offer, too many people');
    });

    await part(page, 'room is made, and one question', async () => {
      await next.getByRole('button', { name: `Revoke the invitation of ${invited}` }).focus();
      await page.keyboard.press('Enter');
      await expect(goOn).toBeFocused();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: `Go on with ${title}?` });
      await expectSeen(dialog);
      await expect(dialog).toContainText('Everything in the workspace stays.');
      await expectNoSidewaysScroll(page);
      await scanNow(page, 'the question before the next offer', true);
      await dialog.getByRole('button', { name: `Go on with ${title}` }).focus();
      await page.keyboard.press('Enter');
    });

    await part(page, 'the workspace is open again', async () => {
      await expectSeen(page.getByText(`You are now on ${title}.`));
      await expect(page.locator('[data-slot="billing-state"]')).toContainText(
        `You are on ${title}. It has no end.`,
      );
      await expect(page.locator('[data-slot="read-only-banner"]')).toHaveCount(0);
      await expect(page.locator('#billing-title')).toBeFocused();
      await expect(next).toHaveCount(0);
      await expectNoSidewaysScroll(page);
      await scanNow(page, 'billing, an offer without an end');
      expect((await call(page, host, 'me.get')).data.stage).toBe('ok');
    });
  } finally {
    endPlan(plan);
  }
});
