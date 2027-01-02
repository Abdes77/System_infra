// From a cancellation to the open workspace (TOF3S11, Q42.306): staff name what may follow on a plan; a company that
// pays for that plan ends its subscription and reads, before it confirms, what it could go on with; the last day
// passes, by the stand-in's own clock; the workspace is shut; the person who pays goes on with the offer, by the
// keyboard and on a page 360 px wide; what was there is there, and a further user is refused. Plan and offer are the
// test's own, and no name in the code under test comes from them. What each page says in which case is held by
// `plan-next-offer.test.tsx` and `billing-after-plan.test.tsx`, who may take it by the tests of the server.
import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { literal, psql } from '../tools/db/lib.mjs';
import { expectNoSidewaysScroll, scanNow, sideBySide, useLanguage } from './a11y/walk';
import { ADMIN, signInStaff } from './admin/helpers';
import { subscriptionIdOf } from './db';
import { call, expectToday, signIn, tenantHost, unique } from './helpers';
import { expectSeen, part } from './plan-pages';

const APP = 'app.localhost:3000';
const MOCK = 'http://127.0.0.1:12111';
const db = { db: 'erp_e2e' };
const WIDE = { width: 1280, height: 800 };
const NARROW = { width: 360, height: 800 };

const post = async (path: string, body: object) => {
  const res = await fetch(`${MOCK}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  expect(res.status).toBe(200);
};

/** A plan of the test's own at 10.00 EUR a month, and an offer on it: no end, one user, companies and contacts. */
async function makePlan(plan: string, code: string, title: string): Promise<void> {
  const offer = randomUUID();
  psql(
    `insert into platform.plans (key, name, limits, status, public, sort, seat_min, seat_max)
       select ${literal(plan)}, ${literal(plan)}, limits, 'active', true, 99, 1, seat_max
         from platform.plans where key = 'standard';
     insert into platform.features (key) values ('billing.offers') on conflict do nothing;
     insert into platform.plan_features (plan_key, feature_key)
       select ${literal(plan)}, feature_key from platform.plan_features where plan_key = 'standard'
       union select ${literal(plan)}, 'billing.offers';
     insert into platform.trial_offers
         (id, family, scope, code, plan_key, days, card_required, limits, record_types, title, created_by)
       values (${literal(offer)}, ${literal(offer)}, 'campaign', ${literal(code)}, ${literal(plan)}, null, false,
               '{"seats": 1, "records.count": 500}'::jsonb, array['company', 'contact'],
               jsonb_build_object('en', ${literal(title)}::text), ${literal(randomUUID())});`,
    db,
  );
  await post('/mock/prices', { lookup_key: plan, unit_amount: 1000 });
}

/** Nobody can take the offer any more, and the plan is retired. */
function endPlan(plan: string): void {
  psql(
    `update platform.trial_offers set status = 'ended' where plan_key = ${literal(plan)};
     update platform.plans set status = 'retired', public = false, next_family = null where key = ${literal(plan)};`,
    db,
  );
}

test('a plan is cancelled, and the company goes on with the offer after it', async ({
  browser,
  page,
}) => {
  test.setTimeout(90_000);
  const [plan, code] = [unique('zz'), unique('zz-after')];
  const title = `Small ${unique('zz')}`;
  const email = `${unique('after')}@signup.test`;
  const [company, kept, subdomain] = [unique('After'), unique('Kept'), unique('zz')];
  const host = tenantHost(subdomain);
  const staff = await (await browser.newContext()).newPage();
  const next = page.locator('[data-slot="next-offer"]');
  const goOn = next.getByRole('button', { name: `Go on with ${title}` });
  await page.setViewportSize(WIDE);

  try {
    await makePlan(plan, code, title);
    const named = part(staff, 'staff name what may follow a cancellation', async () => {
      await signInStaff(staff, 'owner');
      await staff.goto(`http://${ADMIN}/plans/${plan}`);
      const after = staff.locator('[data-slot="plan-after"]');
      await expect(after).toHaveText('After a cancellation nothing follows: the workspace ends.');
      await staff.getByRole('button', { name: 'Change name and terms' }).click();
      await staff
        .getByRole('combobox', { name: 'After a cancellation' })
        .selectOption({ label: `${title} (${code})` });
      await staff.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(after).toHaveText(
        `After a cancellation a company can go on with ${title} (${code}).`,
      );
    });

    let record = {};
    const pays = part(page, 'a company pays for the plan and adds a record', async () => {
      await signIn(page, email, APP);
      // The pages of the signup are walked in `signup.spec.ts`.
      const begun = await call(page, APP, 'signup.start', {
        workspaceName: company,
        subdomain,
        planKey: plan,
        seats: 1,
      });
      expect(begun.status, JSON.stringify(begun.data)).toBe(200);
      await page.goto(begun.data.checkoutUrl);
      await page.getByRole('button', { name: 'Pay', exact: true }).click();
      await expectToday(page, host, company, 45_000);
      const { config } = (await call(page, host, 'config.resolved')).data as {
        config: {
          recordTypes: { id: string; key: string; fields: { id: string; key: string }[] }[];
        };
      };
      const type = config.recordTypes.find((t) => t.key === 'company');
      const name = type?.fields.find((f) => f.key === 'name')?.id ?? '';
      const made = await call(page, host, 'records.create', {
        typeId: type?.id,
        values: { [name]: kept },
      });
      expect(made.status).toBe(200);
      record = { typeId: type?.id, id: made.data.id };
    });

    // Neither waits for the other: the offer is named for the plan, whoever is on it.
    await sideBySide(named, pays);

    await part(page, 'it ends the subscription, and reads first what could follow', async () => {
      await page.goto(`http://${host}/billing`);
      await expect(next).toHaveCount(0);
      await page.getByRole('button', { name: 'End subscription' }).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog.locator('[data-point="data"]')).toContainText('is kept until');
      await expect(dialog.locator('[data-point="next"]')).toContainText(
        `As things stand now, you can go on with ${title} without paying. You have to choose that here yourself,`,
      );
      await expect(dialog.locator('[data-point="next"]')).toContainText('At most 1 user.');
      await dialog.getByRole('button', { name: /^End the subscription on/ }).click();
      await expect(next).toContainText('once access has ended, as things stand now.');
      await expect(next.getByRole('button')).toHaveCount(0);
    });

    await part(page, 'the last day passes: shut, with two ways back', async () => {
      await post(`/mock/subscriptions/${await subscriptionIdOf(subdomain)}/period-end`, {});
      expect((await call(page, host, 'me.get')).data).toMatchObject({ locked: true });
      await page.goto(`http://${host}/`);
      await expect(page).toHaveURL(`http://${host}/billing`);
      await expect(page.locator('[data-slot="billing-state"]')).toContainText(
        'The subscription ended on',
      );
      await expect(page.locator('[data-slot="billing-data"]')).toContainText('kept');
      await expectSeen(page.getByRole('button', { name: 'Add payment' }));
      await expectSeen(goOn);
      await useLanguage(page, 'ar-XB');
      await page.setViewportSize(NARROW);
      await expectNoSidewaysScroll(page);
      await scanNow(page, 'billing, ended, with an offer, right to left');
      await page.setViewportSize(WIDE);
      await useLanguage(page, 'en');
      await page.setViewportSize(NARROW);
      await expectNoSidewaysScroll(page);
    });

    await part(page, 'one press and one question, by the keyboard: open again', async () => {
      await goOn.focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog', { name: `Go on with ${title}?` });
      await expectSeen(dialog);
      await expect(dialog).toContainText('All others stay readable.');
      await expectNoSidewaysScroll(page);
      await dialog.getByRole('button', { name: `Go on with ${title}` }).focus();
      await page.keyboard.press('Enter');
      // The workspace opens on its first page, and there it is said what came of the press.
      await expectSeen(page.getByText(`You are now on ${title}.`));
      await expectToday(page, host, company);
      await page.setViewportSize(WIDE);
      const { data } = await call(page, host, 'billing.status');
      expect(data).toMatchObject({ state: 'active', offer: { title: { en: title } } });
      expect(data.endedAt).toBeUndefined();
    });

    await part(page, 'what was there is there, and a further user is refused', async () => {
      expect((await call(page, host, 'me.get')).data).toMatchObject({ locked: false, stage: 'ok' });
      const read = await call(page, host, 'records.get', record);
      expect(read.status).toBe(200);
      expect(JSON.stringify(read.data)).toContain(kept);
      const { members } = (await call(page, host, 'members.list')).data;
      const invited = await call(page, host, 'members.invite', {
        email: `${unique('more')}@signup.test`,
        roleIds: members[0].roleIds,
      });
      expect(invited.data.code).toBe('SEAT_LIMIT');
    });
  } finally {
    endPlan(plan);
    await staff.context().close();
  }
});
