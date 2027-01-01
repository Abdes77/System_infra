// A company on an offer without an end (TOF1S09a; Q42.107, Q42.110), with an offer of this file's own:
// what it leaves out is off for the member and for the jobs, its limits lie over the plan's, and with a
// plan that is paid at the stand-in the plan holds. The menu: ../shell/locks.test.ts; who joins:
// ../auth/seats-in-force.test.ts; what a cancelled company is told: offer-state.test.ts of `@erp/db`.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, withConn } from '@erp/db/testing';
import { jobFeatures } from '@erp/jobs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { seatsInForce, tenantAllowance } from '../../src/billing/index.ts';
import { testApp } from '../../src/testing.ts';
import { type BillingRig, billingRig, testPlan } from '../billing/support.ts';
import { crmWorkspace, objectOf, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const CONTACT = objectOf('record_type', 'contact').id;
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

let rig: BillingRig;
let ws: Workspace;
let planKey = '';
let people = 0;
/** As the next request that reads the company's state anew. */
const admin = () => testApp().as(ws.members.admin.session, ws.host);
const exported = async () => (await admin().call('records.exportCsv', { typeId: CONTACT })).status;
const invite = () =>
  admin().call('members.invite', {
    email: `${unique('noend')}@example.test`,
    roleIds: [ROLE_IDS.sales],
  });
const state = () => platformApi().billing_state(ws.tenantId);

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  planKey = await testPlan(rig, 'noendoffer', {
    features: ['core', 'records.csv'],
    unitAmount: 2000,
  });
  await sql('update platform.plans set limits = $2::jsonb where key = $1', [
    planKey,
    JSON.stringify({ seats: 50, 'records.count': 900, 'rate.key': 700 }),
  ]);
  ws = await crmWorkspace(planKey);
  const [row] = await sql(
    'select count(*)::int as n from auth.member where organization_id = $1::uuid',
    [ws.tenantId],
  );
  people = Number(row?.n);
  const offerId = newId();
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, plan_key, days, card_required, features_off, limits, created_by)
     values ($1::uuid, 'campaign', $2, $3, null, false, '{records.csv}', $4::jsonb, $1::uuid)`,
    [
      offerId,
      `noend-${offerId.slice(-12)}`,
      planKey,
      JSON.stringify({ seats: people + 1, 'records.count': 40 }),
    ],
  );
  await sql(
    `insert into platform.tenant_billing (tenant_id, billing_user_id, trial_offer_id, updated_at)
     values ($1::uuid, $2::uuid, $3::uuid, now())
     on conflict (tenant_id) do update
       set billing_user_id = excluded.billing_user_id, trial_offer_id = excluded.trial_offer_id,
           trial_ends_at = null`,
    [ws.tenantId, ws.members.admin.userId, offerId],
  );
}, 120_000);
afterAll(async () => {
  if (ws) await purgeTenant(ws.tenantId);
  vi.unstubAllEnvs();
  await rig?.close();
  await closeConnections();
  vi.resetModules();
}, 60_000);

describe('a company on an offer without an end', () => {
  it('has the features and the limits of the offer, for a member and for a job', async () => {
    const billing = await state();
    expect(billing).toMatchObject({ state: 'active', stage: 'ok', trialEndsAt: null });
    expect(await exported()).toBe(404);
    const runtime = await platformApi().tenant_runtime(ws.tenantId);
    if (!runtime) throw new Error('no such company');
    expect(runtime.features).toContain('records.csv');
    expect(jobFeatures(runtime.features, billing)).not.toContain('records.csv');
    const allowed = await tenantAllowance(ws.tenantId, runtime);
    expect(allowed.features).not.toContain('records.csv');
    expect(allowed.limits).toMatchObject({
      seats: people + 1,
      'records.count': 40,
      'rate.key': 700,
    });
  });

  it('invites as many people as the offer allows', async () => {
    expect(await seatsInForce(ws.tenantId)).toBe(people + 1);
    const one = await invite();
    expect(one.status, JSON.stringify(one.data)).toBe(200);
    expect((await invite()).data).toMatchObject({
      code: 'SEAT_LIMIT',
      data: { used: people + 1, limit: people + 1 },
    });
  });

  it('pays for a plan: the plan holds from the payment on, and the offer is over', async () => {
    const seats = people + 3;
    const checkout = await admin().call('billing.checkout', { planKey, seats });
    expect(checkout.status, JSON.stringify(checkout.data)).toBe(200);
    const id = (checkout.data as { url: string }).url.split('/').at(-1);
    const paid = await fetch(`${rig.mock.url}/checkout/${id}/pay`, {
      method: 'POST',
      redirect: 'manual',
    });
    expect(paid.status).toBe(303);
    expect(await state()).toMatchObject({
      state: 'active',
      stage: 'ok',
      trialFeaturesOff: null,
      trialLimits: null,
    });
    expect(await exported()).toBe(200);
    expect(await seatsInForce(ws.tenantId)).toBe(seats);
    expect((await invite()).status).toBe(200);
  });
});
