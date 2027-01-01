// The start values of the trial (tools/seed/start-values.mjs) walked from a signup without a card
// into the workspace: how many users fit, what an open invitation counts, and what limit of records
// the workspace has. The offer goes on a plan of this file's own, never on `standard` of the shared
// database, where other files sign up. And the draft beside it, on a plan and with a code of this file's
// own: nobody gets it, whatever they name.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { loadDbEnv } from '../../../../packages/db/src/env.ts';
import { connect } from '../../../../packages/db/src/migrate.ts';
import { seedStaffRoles } from '../../../../tools/seed/platform.mjs';
import {
  START_OFFERS,
  START_PLANS,
  seedStartOffers,
  seedStartPlans,
} from '../../../../tools/seed/start-values.mjs';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { limitsMode } from '../../src/limits/mode.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { clientAddresses } from '../support/client-address.ts';
import {
  APP_HOST,
  DOMAIN,
  ensureCrmTemplate,
  ensureStandardPlan,
  type SignupRig,
  signupOf,
  signupRig,
  unique,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const TIMEOUT = 120_000;
const PLAN = `trial_s_${Math.random().toString(36).slice(2, 8)}`;
const DRAFT_PLAN = `${PLAN}_d`;
const DRAFT_CODE = `draft-${PLAN.slice(-6)}`;

let rig: SignupRig;

beforeAll(async () => {
  delete process.env.LIMITS_ENFORCE;
  process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-inbox-start-values-'));
  await ensureStandardPlan();
  await ensureCrmTemplate();
  rig = await signupRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.plans (key, name, public) values ($1, 'Start values test', true)`,
      [PLAN],
    );
    await c.query(
      `insert into platform.plan_features (plan_key, feature_key)
       select $1, f.feature_key from platform.plan_features f where f.plan_key = 'standard'`,
      [PLAN],
    );
    // The seed writes every feature before its plans; a database that only tests use may lack some.
    await c.query(
      `insert into platform.features (key) select unnest($1::text[]) on conflict do nothing`,
      [START_PLANS.flatMap((plan) => plan.features)],
    );
  });
  // The seed needs a staff owner. One is made for the length of this transaction only, so no other
  // test finds one more owner.
  const sql = connect(loadDbEnv('admin', process.env).platformUrl);
  try {
    await sql.begin(async (tx) => {
      await seedStaffRoles(tx);
      const staffId = newId();
      await tx.unsafe(
        `insert into staff."user" (id, name, email, role_key) values ($1, 'Seed', $2, 'owner')`,
        [staffId, `${unique('startowner')}@seed.test`],
      );
      const plans = START_PLANS.map((plan) => ({ ...plan, key: DRAFT_PLAN }));
      expect(await seedStartPlans(tx, plans)).toEqual(['added']);
      const offers = START_OFFERS.map((offer) =>
        offer.scope === 'plan'
          ? { ...offer, planKey: PLAN }
          : { ...offer, planKey: DRAFT_PLAN, code: DRAFT_CODE },
      );
      expect(await seedStartOffers(tx, offers, newId)).toEqual(['added', 'added']);
      await tx.unsafe('delete from staff."user" where id = $1', [staffId]);
    });
  } finally {
    await sql.end({ timeout: 5 });
  }
  const price = await fetch(`${rig.mock.url}/mock/prices`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ lookup_key: PLAN, unit_amount: 1500 }),
  });
  expect(price.status).toBe(200);
}, TIMEOUT);

afterAll(async () => {
  vi.unstubAllEnvs();
  await rig?.close();
});

const freshAddress = clientAddresses('others');

/** A new visitor, signed in on the signup's host, and their calls. */
async function visitor() {
  const email = `${unique('startvalues')}@example.test`;
  await findOrCreateUser(email);
  const ip = freshAddress();
  const session: TestSession = await signInAs(email, APP_HOST);
  const call = async (procedure: string, input: unknown) => {
    const res = await testApp().fetch(
      new Request(`https://${APP_HOST}/api/rpc/${procedure.split('.').join('/')}`, {
        method: 'POST',
        headers: {
          origin: `https://${APP_HOST}`,
          cookie: session.cookie,
          'content-type': 'application/json',
          'x-forwarded-for': ip,
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    const text = await res.text();
    return { status: res.status, data: text ? JSON.parse(text).json : undefined };
  };
  return { email, call };
}

/** Signs up without a card, on this file's plan or with a code, and answers the founder on their new workspace. */
async function foundWorkspace(asked: { planKey: string; offer?: string } = { planKey: PLAN }) {
  const { email, call } = await visitor();
  const since = Date.now();
  const subdomain = unique('s');
  const started = await call('signup.start', {
    workspaceName: 'Start Values Ltd',
    subdomain,
    seats: 2,
    ...asked,
  });
  expect(started.status, JSON.stringify(started.data)).toBe(200);
  expect(started.data).toMatchObject({ trial: { cardRequired: false }, verify: true });
  // Without days: no end.
  const { days } = (started.data as { trial: { days?: number } }).trial;
  expect(days).toBe(asked.offer ? undefined : 14);
  const signupId = (started.data as { signupId: string }).signupId;
  const code = (await readFakeInboxSince(email, since)).at(-1)?.subject.match(/\b(\d{6})\b/)?.[1];
  expect((await call('signup.verify', { signupId, code })).data).toEqual({ ok: true });
  const tenantId = (await signupOf(signupId))?.tenantId as string;
  const host = `${subdomain}.${DOMAIN}`;
  return { tenantId, founder: testApp().as(await signInAs(email, host), host) };
}

describe('the start values of the trial', () => {
  it(
    'hold 10 users, open invitations included, and 10,000 records without enforcement',
    async () => {
      expect(process.env.LIMITS_ENFORCE).toBeUndefined();
      const { tenantId, founder } = await foundWorkspace();

      const invite = () =>
        founder.call('members.invite', {
          email: `${unique('invited')}@example.test`,
          roleIds: [],
        });
      const seats = async () => {
        const res = await founder.call('members.list');
        return (res.data as { seats: { used: number; limit: number | null } }).seats;
      };
      expect(await seats()).toEqual({ used: 1, limit: 10 });
      for (let i = 0; i < 6; i++) expect((await invite()).status).toBe(200);
      // Three seats are free and six ask at one moment.
      const atOnce = await Promise.all(Array.from({ length: 6 }, invite));
      expect(atOnce.filter((a) => a.status === 200)).toHaveLength(3);
      const refusal = { code: 'SEAT_LIMIT', data: { used: 10, limit: 10 } };
      for (const refused of atOnce.filter((a) => a.status !== 200)) {
        expect(refused.data).toMatchObject(refusal);
      }
      // The founder and nine open invitations: the 11th user is refused.
      expect(await seats()).toEqual({ used: 10, limit: 10 });
      const eleventh = await invite();
      expect(eleventh.status).not.toBe(200);
      expect(eleventh.data).toMatchObject(refusal);

      const status = await founder.call('limits.status');
      expect(status.status, JSON.stringify(status.data)).toBe(200);
      const items = (status.data as { items: { key: string; limit: number | null }[] }).items;
      expect(items.find((item) => item.key === 'records.count')?.limit).toBe(10_000);

      // Nothing of the offer switches enforcement on, and nothing else did for this company.
      const { trialLimits } = await platformApi().billing_state(tenantId);
      expect(limitsMode(trialLimits as Record<string, number>, {})).toBe('observe');
      const overrides = await withConn('migrator', 'platform', (c) =>
        c.query('select 1 from platform.tenant_overrides where tenant_id = $1::uuid', [tenantId]),
      );
      expect(overrides).toHaveLength(0);
    },
    TIMEOUT,
  );
});

describe('the draft of the start values', () => {
  it(
    'is given to nobody: not by its code, its plan or its id',
    async () => {
      const [draft] = await withConn('migrator', 'platform', (c) =>
        c.query('select id::text, status from platform.trial_offers where code = $1', [DRAFT_CODE]),
      );
      expect(draft?.status).toBe('draft');
      const { email, call } = await visitor();
      const input = { workspaceName: 'Draft Ltd', seats: 2 };
      // Its plan is not public, and a draft opens it to nobody.
      for (const offer of [{}, { offer: DRAFT_CODE }]) {
        const asked = { planKey: DRAFT_PLAN, ...offer };
        for (const refused of [
          await call('signup.terms', asked),
          await call('signup.start', { ...input, subdomain: unique('s'), ...asked }),
        ]) {
          expect(refused.status).toBe(422);
          expect(refused.data.data.issues).toEqual([{ path: 'planKey', code: 'unknown' }]);
        }
      }
      // On another plan its code is no code: what applies is the plan's own trial.
      const started = await call('signup.start', {
        ...input,
        subdomain: unique('s'),
        planKey: PLAN,
        offer: DRAFT_CODE,
      });
      expect(started.status, JSON.stringify(started.data)).toBe(200);
      expect(started.data).toMatchObject({ trial: { days: 14 } });

      const api = platformApi();
      const id = draft?.id as string;
      expect(await api.trial_offer_resolve(DRAFT_PLAN, DRAFT_CODE, email)).toBeNull();
      expect(await api.plan_by_offer(DRAFT_PLAN, DRAFT_CODE, email)).toBeNull();
      expect(await api.offer_get(id)).toBeNull();
      const { signupId } = started.data as { signupId: string };
      await expect(api.signup_set_offer(signupId, id)).rejects.toMatchObject({
        code: 'OFFER_NOT_VALID',
      });
    },
    TIMEOUT,
  );

  it(
    'once published, whoever pays for a company on it chooses a paid plan by themselves',
    async () => {
      // As staff publish it; the order of the cases matters: the one above needs the draft.
      await withConn('migrator', 'platform', (c) =>
        c.query(`update platform.trial_offers set status = 'active' where code = $1`, [DRAFT_CODE]),
      );
      const { founder } = await foundWorkspace({ planKey: DRAFT_PLAN, offer: DRAFT_CODE });
      const me = (await founder.call('me.get')).data as { features: string[] };
      const [plan] = START_PLANS;
      expect([...me.features].sort()).toEqual([...(plan?.features ?? [])].sort());

      // The plans that are sold, with their prices, and the own one, which has none.
      const listed = await founder.call('billing.plans');
      expect(listed.status, JSON.stringify(listed.data)).toBe(200);
      const { current, plans } = listed.data as {
        current: unknown;
        plans: { key: string; price: unknown }[];
      };
      expect(current).toEqual({ planKey: DRAFT_PLAN, seats: null, state: 'active' });
      const priceOf = (key: string) => plans.find((one) => one.key === key)?.price;
      expect(priceOf(PLAN)).toMatchObject({ unitAmount: 1500, interval: 'month' });
      expect(priceOf(DRAFT_PLAN)).toBeNull();

      // Nothing can be changed before there is a subscription, and the own plan is not for sale.
      const terms = { planKey: PLAN, seats: 2 };
      for (const [procedure, input] of [
        ['billing.preview', terms],
        ['billing.change', { ...terms, prorationDate: 1 }],
      ] as const) {
        const refused = await founder.call(procedure, input);
        expect([refused.status, JSON.stringify(refused.data)], procedure).toEqual([
          422,
          expect.stringContaining('no_subscription'),
        ]);
      }
      const own = await founder.call('billing.checkout', { ...terms, planKey: DRAFT_PLAN });
      expect([own.status, JSON.stringify(own.data)]).toEqual([
        422,
        expect.stringContaining('no_price'),
      ]);

      const checkout = await founder.call('billing.checkout', terms);
      expect(checkout.status, JSON.stringify(checkout.data)).toBe(200);
      expect((checkout.data as { url: string }).url).toMatch(/\/checkout\/cs_/);
    },
    TIMEOUT,
  );
});
