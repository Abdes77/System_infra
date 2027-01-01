// `billing.takeOffer` (TOF1S09b; Q42.109): the billing user goes on with the offer named as the next one,
// while the present one runs and in the read-only time after it. What the company has stays; a refusal
// changes nothing; however often and beside whatever it is asked, it is done once and never lets more
// people in than the number that holds. Plans and offers are this file's own.
import { contract } from '@erp/api-contract';
import { authDb, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, pollUntil, withConn } from '@erp/db/testing';
import { jobFeatures } from '@erp/jobs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { seatsInForce } from '../../src/billing/index.ts';
import { saveSubscription } from '../../src/billing/store.ts';
import { forgetOfferKinds, offerKinds } from '../../src/limits/offer-kinds.ts';
import { addMembership } from '../../src/sso/membership.ts';
import { testApp } from '../../src/testing.ts';
import { type BillingRig, billingRig, supportCookie, testPlan } from '../billing/support.ts';
import { objectOf, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import {
  as,
  audited,
  companyBefore,
  issueOf,
  offer,
  planOf,
  putOnOffer,
  rowsOf,
  sql,
  staffSay,
} from './next-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const CONTACT = objectOf('record_type', 'contact').id;
const COMPANY = objectOf('record_type', 'company').id;
const LAST_NAME = objectOf('field', 'last_name', CONTACT).id;
const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
const TIMEOUT = 120_000;

let rig: BillingRig;
let presentPlan = '';
let nextPlan = '';
let next = '';
let present = '';
let ws: Workspace;
const take = (offerId = next, by = as(ws)) => by.call('billing.takeOffer', { offerId });
const invite = (by = as(ws)) =>
  by.call('members.invite', {
    email: `${unique('take')}@example.test`,
    roleIds: [ROLE_IDS.viewer],
  });
const back = async (ends: number | null = 10) => {
  const { tenantId, members } = ws;
  await putOnOffer(tenantId, members.admin.userId, present, ends);
  await sql('update platform.tenants set plan_key = $2 where id = $1::uuid', [
    tenantId,
    presentPlan,
  ]);
  await sql(
    `update platform.tenant_billing set checkout_session_id = null, checkout_terms = null
      where tenant_id = $1::uuid`,
    [tenantId],
  );
  await sql('delete from auth.subscription where reference_id = $1::uuid', [tenantId]);
  await sql('delete from auth.invitation where organization_id = $1::uuid', [tenantId]);
  forgetOfferKinds(tenantId);
};
const people = async (): Promise<number> => {
  const [row] = await sql(
    `select (select count(*) from auth.member where organization_id = $1::uuid)
          + (select count(*) from auth.invitation
              where organization_id = $1::uuid and status = 'pending' and expires_at > now()) as n`,
    [ws.tenantId],
  );
  return Number(row?.n);
};

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  presentPlan = await planOf(['core', 'records.csv', 'billing.offers'], { seats: 40 });
  nextPlan = await testPlan(rig, 'takenext', {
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
    seats: 7,
    kinds: ['contact'],
    featuresOff: ['records.csv'],
  });
  present = await offer({ planKey: presentPlan, days: 14, next });
  ws = await companyBefore(present, 10);
}, TIMEOUT);
afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
  await closeConnections();
  vi.resetModules();
}, 60_000);

describe('the company goes on with the next offer', () => {
  it.each([
    ['while the present one runs', 10, 'trialing'],
    ['in the read-only time after it', -1, 'restricted'],
  ])(
    '%s: plan, offer and numbers are the next ones at once, and every record stays',
    async (_name, ends, state) => {
      await back();
      const made = async (typeId: string, field: string, value: string) => {
        const res = await as(ws).call('records.create', { typeId, values: { [field]: value } });
        expect(res.status, JSON.stringify(res.data)).toBe(200);
        return (res.data as { id: string }).id;
      };
      const contact = await made(CONTACT, LAST_NAME, 'Stays');
      const company = await made(COMPANY, COMPANY_NAME, 'Stays too');
      await back(ends);
      expect((await platformApi().billing_state(ws.tenantId)).state).toBe(state);
      const [usedBefore] = await sql('select uses from platform.trial_offers where id = $1', [
        next,
      ]);

      // One server for all that follows: what it kept of the company is read anew.
      const same = as(ws);
      expect((await same.call('records.get', { typeId: CONTACT, id: contact })).status).toBe(200);
      await offerKinds(ws.tenantId);
      const res = await take(next, same);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toEqual({ planKey: nextPlan, offerId: next });

      expect(await offerKinds(ws.tenantId)).toEqual(['contact']);
      expect(await seatsInForce(ws.tenantId)).toBe(7);
      const billing = await platformApi().billing_state(ws.tenantId);
      expect(billing).toMatchObject({ state: 'active', stage: 'ok', trialEndsAt: null });
      const runtime = await platformApi().tenant_runtime(ws.tenantId);
      expect(runtime?.planKey).toBe(nextPlan);
      expect(jobFeatures(runtime?.features ?? [], billing)).not.toContain('records.csv');
      const [used] = await sql('select uses from platform.trial_offers where id = $1', [next]);
      expect(Number(used?.uses) - Number(usedBefore?.uses)).toBe(1);

      expect((await same.call('records.exportCsv', { typeId: CONTACT })).status).toBe(404);
      for (const [typeId, id] of [
        [CONTACT, contact],
        [COMPANY, company],
      ] as const) {
        expect((await same.call('records.get', { typeId, id })).status).toBe(200);
      }
      const other = await same.call('records.create', {
        typeId: COMPANY,
        values: { [COMPANY_NAME]: 'No' },
      });
      expect(other.status).not.toBe(200);
      for (const [typeId, id] of [
        [CONTACT, contact],
        [COMPANY, company],
      ] as const) {
        const gone = await same.call('records.remove', { typeId, id, expectedVersion: 1 });
        expect(gone.status, JSON.stringify(gone.data)).toBe(200);
      }
    },
    TIMEOUT,
  );

  it(
    'a plan paid afterwards holds from the payment on',
    async () => {
      await back();
      expect((await take()).status).toBe(200);
      const checkout = await as(ws).call('billing.checkout', { planKey: nextPlan, seats: 9 });
      expect(checkout.status, JSON.stringify(checkout.data)).toBe(200);
      const id = (checkout.data as { url: string }).url.split('/').at(-1);
      await fetch(`${rig.mock.url}/checkout/${id}/pay`, { method: 'POST', redirect: 'manual' });
      expect(await platformApi().billing_state(ws.tenantId)).toMatchObject({
        state: 'active',
        trialLimits: null,
      });
      expect(await seatsInForce(ws.tenantId)).toBe(9);
      expect(issueOf(await take())).toEqual({ path: 'offerId', code: 'has_subscription' });
    },
    TIMEOUT,
  );

  it(
    'is refused while a payment is on its way, and nothing changes',
    async () => {
      await back();
      const checkout = await as(ws).call('billing.checkout', { planKey: nextPlan, seats: 9 });
      const id = (checkout.data as { url: string }).url.split('/').at(-1);
      // A page that nobody paid is in nobody's way, and stays open.
      const before = await rowsOf(ws.tenantId, [present, next]);
      await rig.hold(async () => {
        await fetch(`${rig.mock.url}/checkout/${id}/pay`, { method: 'POST', redirect: 'manual' });
      });
      expect(issueOf(await take())).toEqual({ path: 'offerId', code: 'payment_processing' });
      expect(await rowsOf(ws.tenantId, [present, next])).toEqual(before);
    },
    TIMEOUT,
  );
});

describe('a refusal leaves every row as it was', () => {
  const unchanged = async (offers: string[], ask: () => Promise<unknown>) => {
    const before = await rowsOf(ws.tenantId, offers);
    const answer = await ask();
    expect(await rowsOf(ws.tenantId, offers)).toEqual(before);
    return answer;
  };

  it(
    'more people than it allows: both numbers, an open invitation counts',
    async () => {
      const small = await offer({ planKey: nextPlan, days: null, seats: 5 });
      const from = await offer({ planKey: presentPlan, days: 14, next: small });
      await back();
      await putOnOffer(ws.tenantId, ws.members.admin.userId, from, 10);
      expect((await invite()).status).toBe(200);
      const answer = await unchanged([from, small], async () => issueOf(await take(small)));
      expect(answer).toEqual({ code: 'SEAT_LIMIT', data: { used: 6, limit: 5 } });
      await sql('delete from auth.invitation where organization_id = $1::uuid', [ws.tenantId]);
      expect((await take(small)).status).toBe(200);
    },
    TIMEOUT,
  );

  it(
    "the number of the next plan where the offer names none, and staff's own number",
    async () => {
      const plan = await planOf(['core'], { seats: 4 });
      const open = await offer({ planKey: plan, days: null });
      const from = await offer({ planKey: presentPlan, days: 14, next: open });
      await back();
      await putOnOffer(ws.tenantId, ws.members.admin.userId, from, 10);
      expect(issueOf(await take(open))).toEqual({
        code: 'SEAT_LIMIT',
        data: { used: 5, limit: 4 },
      });
      await sql(
        `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, '{"seats":5}')
         on conflict (tenant_id) do update set limits = excluded.limits`,
        [ws.tenantId],
      );
      expect((await take(open)).status).toBe(200);
      await sql(`update platform.tenant_overrides set limits = '{}' where tenant_id = $1::uuid`, [
        ws.tenantId,
      ]);
    },
    TIMEOUT,
  );

  it(
    'each refusal by its code, at `offerId`',
    async () => {
      await back();
      const code = async (offerId = next) => {
        const answer = await unchanged([present, next, offerId], async () =>
          issueOf(await take(offerId)),
        );
        expect(answer).toMatchObject({ path: 'offerId' });
        return (answer as { code: string }).code;
      };
      expect(await code(newId())).toBe('offer_changed');
      await sql(`update platform.trial_offers set status = 'ended' where id = $1`, [next]);
      expect(await code()).toBe('offer_changed');
      await sql(`update platform.trial_offers set status = 'active' where id = $1`, [next]);

      const last = await offer({ planKey: presentPlan, days: 14 });
      await putOnOffer(ws.tenantId, ws.members.admin.userId, last, 10);
      expect(await code()).toBe('no_offer');
      const card = await offer({ planKey: nextPlan, days: 14, card: true });
      const beforeCard = await offer({ planKey: presentPlan, days: 14, next: card });
      await putOnOffer(ws.tenantId, ws.members.admin.userId, beforeCard, 10);
      expect(await code(card)).toBe('no_offer');

      await back(-1);
      await sql(
        `update platform.tenant_billing set past_due_since = now() - interval '20 days' where tenant_id = $1`,
        [ws.tenantId],
      );
      expect(await code()).toBe('not_open');
      await back();
      await sql(
        `insert into platform.trial_uses (id, offer_id, email_hash, card_required, tenant_id, no_end)
       select gen_random_uuid(), $2::uuid, email_hash, false, null, true
         from platform.trial_uses where tenant_id = $1::uuid`,
        [ws.tenantId, next],
      );
      expect(await code()).toBe('already_used');
      await sql('delete from platform.trial_uses where tenant_id is null and offer_id = $1', [
        next,
      ]);
    },
    TIMEOUT,
  );

  it('an offer id that is none, and a field too many: not read', async () => {
    expect((await as(ws).call('billing.takeOffer', { offerId: 'next' })).status).toBe(400);
    expect(
      (await as(ws).call('billing.takeOffer', { offerId: next, planKey: nextPlan })).status,
    ).toBe(400);
  });
});

describe('asked more than once', () => {
  it(
    'twice in a row and ten at once: one use, one audit row, every answer the same',
    async () => {
      await back();
      const before = (await audited(ws.tenantId, 'billing.offer')).length;
      const [was] = await sql('select uses from platform.trial_offers where id = $1', [next]);
      const answers = await Promise.all(Array.from({ length: 10 }, () => take()));
      answers.push(await take());
      for (const a of answers) {
        expect(a.status, JSON.stringify(a.data)).toBe(200);
        expect(a.data).toEqual({ planKey: nextPlan, offerId: next });
      }
      const [is] = await sql('select uses from platform.trial_offers where id = $1', [next]);
      expect(Number(is?.uses) - Number(was?.uses)).toBe(1);
      const rows = (await audited(ws.tenantId, 'billing.offer')).slice(before);
      expect(rows.map((r) => r.detail)).toMatchObject([
        {
          before: { planKey: presentPlan, offerId: present },
          after: { planKey: nextPlan, offerId: next },
        },
      ]);
    },
    TIMEOUT,
  );

  it(
    'an audit row that could not be written is written by the next call',
    async () => {
      await back();
      const before = (await audited(ws.tenantId, 'billing.offer')).length;
      await authDb().transaction((tx) =>
        tx.query('select platform_api.tenant_take_offer($1::uuid, $2::uuid)', [ws.tenantId, next]),
      );
      expect(await audited(ws.tenantId, 'billing.offer')).toHaveLength(before);
      expect((await take()).status).toBe(200);
      expect((await take()).status).toBe(200);
      expect((await audited(ws.tenantId, 'billing.offer')).slice(before)).toMatchObject([
        { detail: { before: { offerId: present }, after: { offerId: next } } },
      ]);
    },
    TIMEOUT,
  );

  it(
    'nor is it lost when nobody asks again: it is written when the billing user sees the page',
    async () => {
      await back();
      const before = (await audited(ws.tenantId, 'billing.offer')).length;
      await authDb().transaction((tx) =>
        tx.query('select platform_api.tenant_take_offer($1::uuid, $2::uuid)', [ws.tenantId, next]),
      );
      expect((await as(ws, 'sales').call('billing.status')).status).toBe(200);
      expect(await audited(ws.tenantId, 'billing.offer')).toHaveLength(before);
      for (let n = 0; n < 2; n += 1) {
        expect((await as(ws).call('billing.status')).status).toBe(200);
      }
      expect((await audited(ws.tenantId, 'billing.offer')).slice(before)).toMatchObject([
        {
          detail: {
            before: { planKey: presentPlan, offerId: present },
            after: { planKey: nextPlan, offerId: next },
          },
        },
      ]);
    },
    TIMEOUT,
  );

  it(
    'the plan it went on to lacks the feature: the offer it is on is answered as done, another is not found',
    async () => {
      await back();
      expect((await take()).status).toBe(200);
      expect((await platformApi().tenant_runtime(ws.tenantId))?.features).not.toContain(
        'billing.offers',
      );
      expect((await take()).data).toEqual({ planKey: nextPlan, offerId: next });
      expect((await take(present)).status).toBe(404);
      expect((await take(next, as(ws, 'sales'))).status).toBe(404);
    },
    TIMEOUT,
  );

  it(
    'a policy that leaves a read-only workspace few features does not stand in the way',
    async () => {
      await back(-1);
      const policy = unique('few');
      await sql(
        `insert into platform.billing_policy (key, name, grace_days, shut_days, trial_readonly_days,
                                              reminder_days, readonly_features)
         values ($1, 'Few', 5, 10, 30, '{1}', '{records.csv}')`,
        [policy],
      );
      await sql('update platform.plans set billing_policy = $2 where key = $1', [
        presentPlan,
        policy,
      ]);
      try {
        const status = await as(ws).call('billing.status');
        expect(status.data).toMatchObject({ stage: 'restricted', nextOffer: { id: next } });
        expect((await take()).status).toBe(200);
      } finally {
        await sql('update platform.plans set billing_policy = null where key = $1', [presentPlan]);
      }
    },
    TIMEOUT,
  );
});

describe('beside what else happens at that moment', () => {
  it.each([
    ['invites', 3, 0, [200, 200, 200, 402]],
    ['joins', 2, 1, [200, 200, 200, 402]],
  ])(
    'who %s, asked before it and gets the place after it, meets the new number',
    async (_name, invites, joins, statuses) => {
      await back();
      const joining = await findOrCreateUser(`${unique('join')}@example.test`);
      // As a single sign-on adds a person while there is no number (`requireSeat`).
      const join = () =>
        addMembership(ws.tenantId, joining, undefined, undefined, {
          limit: Number.POSITIVE_INFINITY,
          email: null,
        }).then(
          () => ({ status: 200, data: null }),
          (error: Error) => ({ status: 402, data: error.message }),
        );
      const key = `hashtextextended('auth.seats:' || $1::text, 0)`;
      const answers = await withConn('migrator', 'platform', async (holder) => {
        /** Until so many calls wait for the lock of the seats, in the order they came. */
        const waiting = (n: number) =>
          pollUntil(async () => {
            const [row] = await holder.query(
              `select count(*)::int as n from pg_locks h
                 join pg_locks w on w.locktype = h.locktype and w.classid = h.classid
                  and w.objid = h.objid and w.objsubid = h.objsubid and not w.granted
                where h.pid = pg_backend_pid() and h.locktype = 'advisory'`,
            );
            return Number(row?.n) >= n;
          });
        await holder.query(`select pg_advisory_lock(${key})`, [ws.tenantId]);
        try {
          const calls: Promise<{ status: number; data: unknown }>[] = [take()];
          await waiting(1);
          // The number they read before they wait is still that of the present offer: 40.
          for (let n = 0; n < invites; n += 1) calls.push(invite());
          await waiting(1 + invites);
          if (joins > 0) calls.push(join());
          await waiting(1 + invites + joins);
          await holder.query(`select pg_advisory_unlock(${key})`, [ws.tenantId]);
          return await Promise.all(calls);
        } finally {
          await holder.query('select pg_advisory_unlock_all()');
        }
      });
      // Seven places and five people: the offer is taken, two invitations fit, and nobody more.
      // Which of the calls after it gets the last place is not said.
      expect(answers[0]?.status).toBe(200);
      expect(answers.map((a) => a.status).sort()).toEqual(statuses);
      expect(await people()).toBe(7);
    },
    TIMEOUT,
  );

  // The next offer allows 7 people: with the five here, two more places.
  it('an invitation and a joining: never more people than the number that holds', async () => {
    for (let round = 0; round < 20; round += 1) {
      await back();
      const joining = await findOrCreateUser(`${unique('join')}@example.test`);
      const calls = [
        take(),
        ...Array.from({ length: 2 }, () => invite()),
        addMembership(ws.tenantId, joining, undefined, undefined, {
          limit: Number.POSITIVE_INFINITY,
          email: null,
        }).then(
          (added) => ({ status: added ? 200 : 409, data: null }),
          (error: Error) => ({ status: 402, data: { code: 'SEAT_LIMIT', data: error.message } }),
        ),
      ];
      const [taken, ...others] = await Promise.all(calls);
      for (const a of [taken, ...others]) {
        expect([200, 402], `round ${round}: ${JSON.stringify(a?.data)}`).toContain(a?.status);
      }
      const limit = await seatsInForce(ws.tenantId);
      expect(limit).toBe(taken?.status === 200 ? 7 : 40);
      expect(await people(), `round ${round}`).toBeLessThanOrEqual(limit ?? 0);
      await sql('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        ws.tenantId,
        joining,
      ]);
    }
  }, 240_000);

  it('a payment: never an offer in force beside a subscription that runs', async () => {
    for (let round = 0; round < 20; round += 1) {
      await back();
      const now = new Date();
      const [taken, saved] = await Promise.all([
        take(),
        saveSubscription(ws.tenantId, nextPlan, {
          stripeSubscriptionId: `sub_take_${newId()}`,
          stripeCustomerId: null,
          status: 'active',
          seats: 9,
          periodStart: now,
          periodEnd: new Date(now.getTime() + 30 * 86_400_000),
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

describe('nobody but the billing user', () => {
  const unmoved = async (ask: () => Promise<{ status: number }>, status: number) => {
    await back();
    const before = await rowsOf(ws.tenantId, [present, next]);
    expect((await ask()).status).toBe(status);
    expect(await rowsOf(ws.tenantId, [present, next])).toEqual(before);
  };

  it('a member', () => unmoved(() => take(next, as(ws, 'sales')), 403), TIMEOUT);
  it(
    'an administrator who does not pay',
    () =>
      unmoved(async () => {
        await sql(
          'update platform.tenant_billing set billing_user_id = $2::uuid where tenant_id = $1::uuid',
          [ws.tenantId, ws.members.sales.userId],
        );
        const before = await take();
        await sql(
          'update platform.tenant_billing set billing_user_id = $2::uuid where tenant_id = $1::uuid',
          [ws.tenantId, ws.members.admin.userId],
        );
        return before;
      }, 403),
    TIMEOUT,
  );
  it(
    'a support session in the name of the billing user',
    () =>
      unmoved(async () => {
        const support = await supportCookie(ws.members.admin.userId, ws.tenantId);
        return testApp().as(support, ws.host).call('billing.takeOffer', { offerId: next });
      }, 403),
    TIMEOUT,
  );
  it(
    'nobody who is not signed in',
    () =>
      unmoved(() => testApp().as(null, ws.host).call('billing.takeOffer', { offerId: next }), 401),
    TIMEOUT,
  );
  it(
    'without the feature there is no such procedure',
    async () => {
      await staffSay(ws.tenantId, null);
      await unmoved(async () => {
        await staffSay(ws.tenantId, false);
        const answer = await take();
        await staffSay(ws.tenantId, null);
        return answer;
      }, 404);
    },
    TIMEOUT,
  );
  it('no API key and no workflow: it is not in the public API', () => {
    const meta = (contract.billing.takeOffer as { '~orpc': { meta: Record<string, unknown> } })[
      '~orpc'
    ].meta;
    expect(meta.publicApi).toBeUndefined();
  });
});
