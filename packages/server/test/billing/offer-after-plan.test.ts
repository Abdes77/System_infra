// `billing.takeOffer` and `billing.status` of a company whose plan has ended (TOF3S10, Q42.306): the billing user goes
// on with the offer staff named for that plan, from the page a shut workspace still has. What the company has
// stays; whoever may not, or cannot yet, changes nothing; what is paid holds over the offer; and the mails about
// the end name it. Which company is in this case is decided by migration 6190 (packages/db/test/platform/
// offer-after-plan.test.ts). Plans and offers are this file's own; Stripe is the stand-in.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { seatsInForce } from '../../src/billing/index.ts';
import { saveSubscription } from '../../src/billing/store.ts';
import { forgetOfferKinds } from '../../src/limits/offer-kinds.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalApp, portalSignIn, seedPortalUser, testApp } from '../../src/testing.ts';
import {
  as,
  audited,
  issueOf,
  offer,
  planOf,
  rowsOf,
  sql,
  staffSay,
} from '../offers/next-support.ts';
import { portalCall } from '../portal/limits-support.ts';
import { crmWorkspace, objectOf, type Workspace } from '../procedures/support.ts';
import { linedPlan, retirePlans } from './price-lines.ts';
import { type BillingRig, billingRig, supportCookie, testPlan } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const sent = vi.hoisted(() => [] as { to: string; text: string; subject: string }[]);
vi.mock('../../src/adapters/email.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/adapters/email.ts')>();
  return {
    ...real,
    sendEmail: async (...args: Parameters<typeof real.sendEmail>) => {
      sent.push(args[0] as (typeof sent)[number]);
      return real.sendEmail(...args);
    },
  };
});
const { sendBillingNotice } = await import('../../src/jobs/billing-notice.ts');

const CONTACT = objectOf('record_type', 'contact').id;
const COMPANY = objectOf('record_type', 'company').id;
const LAST_NAME = objectOf('field', 'last_name', CONTACT).id;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const TITLE = 'Small and steady';
const DAY_MS = 86_400_000;
const TIMEOUT = 120_000;

let rig: BillingRig;
/** The plan that ended, and the plan of the offer after it. */
let plan = '';
let nextPlan = '';
let next = '';
let ws: Workspace;

const names = (family: string | null) =>
  sql('update platform.plans set next_family = $2::uuid where key = $1', [plan, family]);
const take = (offerId = next, by = as(ws)) => by.call('billing.takeOffer', { offerId });
const at = (days: number) => new Date(Date.now() + days * DAY_MS);
/** Staff keep the workspace open until that day, whatever its plan says. */
const staffGive = (until: Date | null) =>
  sql(
    `insert into platform.tenant_overrides (tenant_id, shut_until) values ($1::uuid, $2::timestamptz)
     on conflict (tenant_id) do update set shut_until = excluded.shut_until`,
    [ws.tenantId, until],
  );
/** Pays an open payment page; answers the invoices that are new, whoever they are of. */
async function paid(url: string): Promise<{ total: number | undefined }[]> {
  const before = new Set(rig.mock.state.invoices.keys());
  await rig.mock.pay(url.split('/').at(-1) as string);
  return [...rig.mock.state.invoices]
    .filter(([id]) => !before.has(id))
    .map(([, invoice]) => ({ total: (invoice as { amount_due?: number }).amount_due }));
}
const paymentPage = async (planKey: string, seats: number): Promise<string> => {
  const res = await as(ws).call('billing.checkout', { planKey, seats });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { url: string }).url;
};

interface Life {
  /** Days from now the plan ends, or ended; null: it runs on. */
  ends?: number | null;
  status?: 'active' | 'canceled';
  /** Days ago a debt began. */
  owes?: number;
}
/** The company as it was before: on the plan, which is over since 20 days unless said otherwise. */
async function back({ ends = -20, status, owes }: Life = {}): Promise<void> {
  const { tenantId, members } = ws;
  await names(next);
  await staffSay(tenantId, null);
  await sql('delete from auth.subscription where reference_id = $1::uuid', [tenantId]);
  await sql('delete from auth.invitation where organization_id = $1::uuid', [tenantId]);
  await sql('delete from platform.trial_uses where tenant_id = $1::uuid', [tenantId]);
  await staffGive(null);
  await sql(
    `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1::uuid, $2::uuid)
     on conflict (tenant_id) do update
       set billing_user_id = excluded.billing_user_id, trial_offer_id = null, trial_ends_at = null,
           offer_taken_at = null, left_subscriptions = null, past_due_since = $3::timestamptz,
           checkout_session_id = null, checkout_terms = null`,
    [tenantId, members.admin.userId, owes === undefined ? null : at(-owes)],
  );
  await sql(
    `update platform.tenants set plan_key = $2, status = 'active', closed_at = null where id = $1::uuid`,
    [tenantId, plan],
  );
  const running = ends === null || ends > 0;
  await sql(
    `insert into auth.subscription
       (id, plan, reference_id, stripe_subscription_id, status, period_end, cancel_at_period_end, ended_at)
     values ($1::uuid, $2, $3::uuid, $4, $5, $6::timestamptz, $7, $8::timestamptz)`,
    [
      newId(),
      plan,
      tenantId,
      `sub_after_${newId()}`,
      status ?? (running ? 'active' : 'canceled'),
      at(ends ?? 20),
      ends !== null,
      running ? null : at(ends ?? 0),
    ],
  );
  forgetOfferKinds(tenantId);
}
const statusOf = async (by = as(ws)) => {
  const res = await by.call('billing.status');
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Record<string, unknown> & { nextOffer?: Record<string, unknown> };
};
/** Asks, and every row that taking an offer writes is as it was. */
async function unmoved<T>(ask: () => Promise<T>, offers = [next]): Promise<T> {
  const before = await rowsOf(ws.tenantId, offers);
  const answer = await ask();
  expect(await rowsOf(ws.tenantId, offers)).toEqual(before);
  return answer;
}

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  plan = await planOf(['core', 'records.csv', 'billing.offers'], { seats: 40 });
  nextPlan = await testPlan(rig, 'afterplan', {
    features: ['core', 'records.csv'],
    unitAmount: 2000,
  });
  await sql('update platform.plans set limits = $2::jsonb where key = $1', [
    nextPlan,
    JSON.stringify({ seats: 30, 'records.count': 500 }),
  ]);
  next = await offer({
    planKey: nextPlan,
    days: null,
    seats: 5,
    kinds: ['contact'],
    featuresOff: ['records.csv'],
    title: { en: TITLE },
  });
  ws = await crmWorkspace(plan);
}, TIMEOUT);
afterAll(async () => {
  await names(null);
  await retirePlans();
  vi.unstubAllEnvs();
  await rig?.close();
  await closeConnections();
  vi.resetModules();
}, 60_000);

describe('the plan has ended', () => {
  it(
    'shut, the offer taken: the next request works, every record is there, and what it does not give is refused',
    async () => {
      await back({ ends: null });
      const made = async (typeId: string, field: string, value: string) => {
        const res = await as(ws).call('records.create', { typeId, values: { [field]: value } });
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        return (res.data as { id: string }).id;
      };
      const contact = await made(CONTACT, LAST_NAME, 'Stays');
      const company = await made(COMPANY, COMPANY_NAME, 'Stays too');
      await back();
      // One server for all that follows: what it kept of the company is read anew.
      const same = as(ws);
      expect((await same.call('records.get', { typeId: CONTACT, id: contact })).status).not.toBe(
        200,
      );
      const before = (await audited(ws.tenantId, 'billing.offer')).length;
      const shown = (await statusOf(same)).nextOffer;
      expect(shown).toMatchObject({ id: next, title: { en: TITLE }, fits: true });
      expect(shown).not.toHaveProperty('from');
      const res = await take(next, same);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toEqual({ planKey: nextPlan, offerId: next });

      const status = await statusOf(same);
      expect(status).toMatchObject({
        state: 'active',
        stage: 'ok',
        locked: false,
        offer: { title: { en: TITLE }, limits: { seats: 5, records: 500 }, kinds: ['contact'] },
      });
      for (const key of ['nextOffer', 'endedAt', 'endsAt', 'openUntil']) {
        expect(status).not.toHaveProperty(key);
      }
      for (const [typeId, id] of [
        [CONTACT, contact],
        [COMPANY, company],
      ] as const) {
        expect((await same.call('records.get', { typeId, id })).status).toBe(200);
      }
      // Its features, its kinds of record and its number of users, with the five people here.
      expect((await same.call('records.exportCsv', { typeId: CONTACT })).status).toBe(404);
      const other = await same.call('records.create', {
        typeId: COMPANY,
        values: { [COMPANY_NAME]: 'No' },
      });
      expect(other.status).not.toBe(200);
      expect(await seatsInForce(ws.tenantId)).toBe(5);
      const invited = await same.call('members.invite', {
        email: `after.${newId()}@example.test`,
        roleIds: [],
      });
      expect(invited.status).not.toBe(200);
      const rows = (await audited(ws.tenantId, 'billing.offer')).slice(before);
      expect(rows.map((r) => r.detail)).toMatchObject([
        { before: { planKey: plan }, after: { planKey: nextPlan, offerId: next } },
      ]);
    },
    TIMEOUT,
  );

  it(
    'twice, and ten at once: one use, one audit row, every answer the same',
    async () => {
      await back();
      const before = (await audited(ws.tenantId, 'billing.offer')).length;
      const answers = await Promise.all(Array.from({ length: 10 }, () => take()));
      answers.push(await take());
      for (const a of answers) {
        expect(a.status, JSON.stringify(a.data)).toBe(200);
        expect(a.data).toEqual({ planKey: nextPlan, offerId: next });
      }
      const [used] = await sql(
        'select count(*)::int as n from platform.trial_uses where tenant_id = $1::uuid',
        [ws.tenantId],
      );
      expect(used?.n).toBe(1);
      expect(await audited(ws.tenantId, 'billing.offer')).toHaveLength(before + 1);
    },
    TIMEOUT,
  );

  it(
    'it buys again: what is paid holds, by the price it was told; cancelled again, it is on no offer until it takes one',
    async () => {
      await back();
      expect((await take()).status).toBe(200);
      const told = (await statusOf()).toPay as { total: number; seats: number } | undefined;
      expect(told).toMatchObject({ seats: 5, total: 10_000 });
      expect(await paid(await paymentPage(nextPlan, 5))).toEqual([{ total: 10_000 }]);
      expect(await platformApi().billing_state(ws.tenantId)).toMatchObject({
        state: 'active',
        trialLimits: null,
      });
      expect((await statusOf()).offer).toBeUndefined();
      expect(issueOf(await take())).toEqual({ path: 'offerId', code: 'has_subscription' });

      await sql('update platform.plans set next_family = $2::uuid where key = $1', [
        nextPlan,
        next,
      ]);
      await sql(
        `update auth.subscription set status = 'canceled', ended_at = now() - interval '1 day',
                period_end = now() - interval '1 day', cancel_at_period_end = true
          where reference_id = $1::uuid and status = 'active'`,
        [ws.tenantId],
      );
      expect(await platformApi().billing_state(ws.tenantId)).toMatchObject({
        state: 'shut',
        trialLimits: null,
      });
      await staffSay(ws.tenantId, true);
      expect((await statusOf()).nextOffer).toMatchObject({ id: next });
      expect((await take()).status).toBe(200);
      await sql('update platform.plans set next_family = null where key = $1', [nextPlan]);
    },
    TIMEOUT,
  );

  it(
    'an offer with a price of its own: it is told that price and charged it, once',
    async () => {
      const own = await linedPlan(rig, 'ownafter', { features: ['core', 'billing.offers'] });
      await own.sell({ amountMinor: 2500 });
      const price = await own.ready({ amountMinor: 700 });
      const version = await offer({ planKey: own.key, days: null, seats: 5, price: price.id });
      await back();
      await names(version);
      expect((await take(version)).status).toBe(200);
      expect((await statusOf()).toPay).toMatchObject({ unitAmount: 700, seats: 5, total: 3500 });
      expect(await paid(await paymentPage(own.key, 5))).toEqual([{ total: 3500 }]);
    },
    TIMEOUT,
  );

  it(
    'the number of records it allows holds for what is there already',
    async () => {
      const limits = (records: number, more: object = {}) =>
        sql('update platform.plans set limits = $2::jsonb where key = $1', [
          nextPlan,
          JSON.stringify({ seats: 30, 'records.count': records, ...more }),
        ]);
      const add = () =>
        as(ws).call('records.create', { typeId: CONTACT, values: { [LAST_NAME]: 'One more' } });
      await back({ ends: null });
      expect((await add()).status).toBe(200);
      await back();
      await limits(1, { 'limits.enforce_quotas': 1 });
      try {
        expect((await take()).status).toBe(200);
        const refused = await add();
        expect(refused.status, JSON.stringify(refused.data)).toBe(402);
        expect((refused.data as { code: string }).code).toBe('QUOTA_EXCEEDED');
      } finally {
        await limits(500);
      }
    },
    TIMEOUT,
  );

  it(
    'a payment page that is paid at that moment: the paid plan holds, charged once',
    async () => {
      for (let round = 0; round < 4; round += 1) {
        await back();
        const url = await paymentPage(nextPlan, 9);
        const [taken, invoices] = await Promise.all([take(), paid(url)]);
        if (taken.status !== 200) {
          const code = (issueOf(taken) as { code: string }).code;
          expect(['has_subscription', 'payment_processing'], `round ${round}`).toContain(code);
        }
        expect(invoices, `round ${round}`).toEqual([{ total: 18_000 }]);
        expect(await platformApi().billing_state(ws.tenantId)).toMatchObject({
          state: 'active',
          trialLimits: null,
          trialFeaturesOff: null,
        });
        expect(await seatsInForce(ws.tenantId)).toBe(9);
        expect((await platformApi().tenant_runtime(ws.tenantId))?.planKey).toBe(nextPlan);
      }
    },
    TIMEOUT,
  );

  it('together with a purchase: what was paid holds, and nothing of the offer beside it', async () => {
    for (let round = 0; round < 10; round += 1) {
      await back();
      const now = new Date();
      const [taken, saved] = await Promise.all([
        take(),
        saveSubscription(ws.tenantId, plan, {
          stripeSubscriptionId: `sub_after_${newId()}`,
          stripeCustomerId: null,
          status: 'active',
          seats: 9,
          periodStart: now,
          periodEnd: at(30),
          trialStart: null,
          trialEnd: null,
          cancelAtPeriodEnd: false,
          cancelAt: null,
          canceledAt: null,
          endedAt: null,
          billingInterval: 'month',
        }),
      ]);
      expect(saved).toBe(true);
      if (taken.status !== 200) {
        expect(issueOf(taken), `round ${round}`).toEqual({
          path: 'offerId',
          code: 'has_subscription',
        });
      }
      const state = await platformApi().billing_state(ws.tenantId);
      expect(state, `round ${round}`).toMatchObject({ trialLimits: null, trialFeaturesOff: null });
    }
  }, 240_000);
});

describe('a refusal changes nothing', () => {
  it(
    'each by its name: it runs, it is not over yet, it owes, another version, one the plan does not name',
    async () => {
      const code = async (offerId = next) => {
        const answer = await unmoved(async () => issueOf(await take(offerId)), [next, offerId]);
        expect(answer).toMatchObject({ path: 'offerId' });
        return (answer as { code: string }).code;
      };
      await back({ ends: null });
      expect(await code()).toBe('has_subscription');
      await back({ ends: 9 });
      expect(await code()).toBe('has_subscription');
      await back({ ends: 9, status: 'canceled' });
      expect(await code()).toBe('not_ended');
      await back({ owes: 25 });
      expect(await code()).toBe('has_debt');
      expect((await statusOf()).nextOffer).toBeUndefined();
      await back();
      const older = newId();
      await sql(
        `insert into platform.trial_offers
           (id, scope, code, plan_key, days, card_required, limits, family, offered, created_by)
         select $2::uuid, scope, code, plan_key, days, card_required, '{"seats": 30}', family, false, $2::uuid
           from platform.trial_offers where id = $1::uuid`,
        [next, older],
      );
      expect(await code(older)).toBe('offer_changed');
      const stranger = await offer({ planKey: nextPlan, days: null });
      expect(await code(stranger)).toBe('offer_changed');
      await names(null);
      expect(await code()).toBe('no_offer');
      await back();
      await sql(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
         values ($1::uuid, $2::uuid, 'delete', 'running', '{"phase": "purge"}')`,
        [newId(), ws.tenantId],
      );
      try {
        expect((await statusOf()).nextOffer).toBeUndefined();
        expect(await code()).toBe('deletion_started');
      } finally {
        await sql('delete from platform.tenant_operations where tenant_id = $1::uuid', [
          ws.tenantId,
        ]);
      }
    },
    TIMEOUT,
  );

  it(
    'more people than it allows: both numbers; with room it goes on',
    async () => {
      await back();
      await sql(
        `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id, created_at)
         values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '1 day', $4::uuid, now())`,
        [newId(), ws.tenantId, `after.${newId()}@example.test`, ws.members.admin.userId],
      );
      expect((await statusOf()).nextOffer).toMatchObject({ fits: false });
      expect(await unmoved(async () => issueOf(await take()))).toEqual({
        code: 'SEAT_LIMIT',
        data: { used: 6, limit: 5 },
      });
      await sql('delete from auth.invitation where organization_id = $1::uuid', [ws.tenantId]);
      expect((await take()).status).toBe(200);
    },
    TIMEOUT,
  );

  it(
    'nobody but the billing user, and nobody without the feature',
    async () => {
      // (A person of the portal signs in while the workspace is open; a shut one lets nobody in there.)
      await back({ ends: null });
      const email = `after-${newId().slice(-12)}@example.test`;
      await seedPortalUser({ tenantId: ws.tenantId, email, roleIds: [] });
      const portalHost = portalHostFor(ws.host.split('.')[0] as string);
      const { cookie } = await portalSignIn(email, portalHost);
      await back();
      const denied = async (ask: () => Promise<{ status: number }>, status: number) =>
        expect((await unmoved(ask)).status).toBe(status);
      await denied(() => take(next, as(ws, 'sales')), 403);
      const { userId } = ws.members.admin;
      const support = testApp().as(await supportCookie(userId, ws.tenantId), ws.host);
      await denied(() => take(next, support), 403);
      // Who pays for another company, whose plan names the same offer; and a person of this one's portal, which is
      // shut as a whole. (No API key either: take-offer.test.ts.)
      const other = await crmWorkspace(plan);
      const stranger = testApp().as(other.members.admin.session, ws.host);
      await denied(() => take(next, stranger), 401);
      await denied(
        () =>
          portalApp().fetch(
            portalCall(portalHost, 'billing.takeOffer', cookie, { offerId: next }),
          ) as Promise<Response>,
        402,
      );
      expect((await statusOf(as(ws, 'sales'))).nextOffer).toBeUndefined();
      await staffSay(ws.tenantId, false);
      await denied(() => take(), 404);
      expect((await statusOf()).nextOffer).toBeUndefined();
      await staffSay(ws.tenantId, null);
      // An administrator who does not pay.
      await sql(
        'update platform.tenant_billing set billing_user_id = $2::uuid where tenant_id = $1::uuid',
        [ws.tenantId, ws.members.sales.userId],
      );
      await denied(() => take(), 403);
      // Nor who was the billing user when this server read the company last.
      await back();
      const former = as(ws);
      expect((await statusOf(former)).nextOffer).toMatchObject({ id: next });
      await sql(
        'update platform.tenant_billing set billing_user_id = $2::uuid where tenant_id = $1::uuid',
        [ws.tenantId, ws.members.sales.userId],
      );
      await denied(() => take(next, former), 403);
      // Closed, nothing of it answers.
      await back();
      await sql(
        `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
        [ws.tenantId],
      );
      await denied(() => take(), 404);
    },
    TIMEOUT,
  );
});

describe('what the page and the mails say', () => {
  it(
    'cancelled and still open: the offer, and the day it can be taken from',
    async () => {
      await back({ ends: null });
      expect((await statusOf()).nextOffer).toBeUndefined();
      await back({ ends: 9 });
      const { nextOffer, endsAt } = await statusOf();
      expect(nextOffer).toMatchObject({ id: next, title: { en: TITLE } });
      expect(Date.parse(String(nextOffer?.from))).toBe(Date.parse(String(endsAt)));
    },
    TIMEOUT,
  );

  it(
    'while it runs on: what would follow a cancellation made now, told to who pays and nobody else',
    async () => {
      await back({ ends: null });
      const before = await statusOf();
      expect(before.nextOffer).toBeUndefined();
      expect(before.offerAfterEnd).toMatchObject({
        id: next,
        title: { en: TITLE },
        limits: { seats: 5, records: 500 },
        kinds: ['contact'],
      });
      const { from } = before.offerAfterEnd as { from: string };
      expect(Date.parse(from)).toBe(Date.parse(String(before.cancelEndsAt)));
      // A later day that staff gave is the day access would end, and the one the offer can be taken from.
      await staffGive(at(60));
      const later = ((await statusOf()).offerAfterEnd as { from: string }).from;
      expect(Math.abs(Date.parse(later) - at(60).getTime())).toBeLessThan(60_000);
      await staffGive(null);
      expect(await statusOf(as(ws, 'sales'))).not.toHaveProperty('offerAfterEnd');
      await staffSay(ws.tenantId, false);
      expect(await statusOf()).not.toHaveProperty('offerAfterEnd');
      // Nor once it is cancelled, over, or owes, or while the plan names none.
      for (const life of [{ ends: 9 }, {}, { ends: null, owes: 3 }] satisfies Life[]) {
        await back(life);
        expect(await statusOf(), JSON.stringify(life)).not.toHaveProperty('offerAfterEnd');
      }
      await back({ ends: null });
      await names(null);
      expect(await statusOf()).not.toHaveProperty('offerAfterEnd');
    },
    TIMEOUT,
  );

  const day = (d: Date) => d.toISOString().slice(0, 10);
  async function mailed(kind: 'ending' | 'ended', ends: number, more = ''): Promise<string> {
    sent.length = 0;
    await sendBillingNotice(ws.tenantId, { kind, key: `${kind}:${day(at(ends))}${more}` });
    expect(sent.map((m) => m.to)).toEqual([ws.members.admin.email]);
    return sent[0]?.text ?? '';
  }
  it.each([
    ['ending', 9],
    ['ended', -20],
  ] as const)(
    '%s names it, and is otherwise the mail of before',
    async (kind, ends) => {
      await back({ ends });
      const named = await mailed(kind, ends);
      expect(named).toContain(TITLE);
      if (kind === 'ending') expect(named).toContain(`From ${day(at(ends))} (UTC)`);
      else expect(named).not.toContain('From ');
      await names(null);
      const without = await mailed(kind, ends);
      expect(without).not.toContain(TITLE);
      const words = (text: string) => text.split('\n\n');
      expect(words(named).filter((p) => !p.includes(TITLE))).toEqual(words(without));
    },
    TIMEOUT,
  );

  it(
    'one mail names one day, whatever staff gave; over and kept open to such a day, that day',
    async () => {
      await back({ ends: 9 });
      await staffGive(at(40));
      const ending = await mailed('ending', 9);
      expect(ending).toContain(`From ${day(at(9))} (UTC)`);
      expect(ending).not.toContain(day(at(40)));
      await back({ ends: -1 });
      await staffGive(at(12));
      const open = await mailed('ending', -1, `:open:${day(at(12))}`);
      expect(open).toContain(`From ${day(at(12))} (UTC)`);
      expect(open).toContain(TITLE);
    },
    TIMEOUT,
  );

  it(
    'an offer that runs out before the day it could be taken from is not named',
    async () => {
      const valid = (until: Date | null) =>
        sql('update platform.trial_offers set valid_until = $2::timestamptz where id = $1::uuid', [
          next,
          until,
        ]);
      await back({ ends: 9 });
      await valid(at(3));
      try {
        expect((await statusOf()).nextOffer).toBeUndefined();
        expect(await mailed('ending', 9)).not.toContain(TITLE);
        await valid(at(10));
        expect((await statusOf()).nextOffer).toMatchObject({ id: next });
        expect(await mailed('ending', 9)).toContain(TITLE);
      } finally {
        await valid(null);
      }
    },
    TIMEOUT,
  );

  it(
    'an administrator who gets the mail in place of a billing user is not told of it',
    async () => {
      await back();
      await sql(
        'update platform.tenant_billing set billing_user_id = $2::uuid where tenant_id = $1::uuid',
        [ws.tenantId, newId()],
      );
      expect(await mailed('ended', -20)).not.toContain(TITLE);
    },
    TIMEOUT,
  );
});
