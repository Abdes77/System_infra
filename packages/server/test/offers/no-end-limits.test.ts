// A company that signed up on an offer without an end has exactly the amounts and kinds of record it was
// shown (TOF1S09ab; Q42.107, Q42.108, Q42.110): the cases of ./small-plan.ts, which the company on a trial
// goes through too; what an open page is told of the kinds (`kindsKey` of `me.get`), at no reading of the
// database more; and a plan paid at the stand-in, after which every kind is there and stays there, also
// once that plan is cancelled. What else `billing_state` answers then: offer-state.test.ts of `@erp/db`.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitVersion, getPublished } from '@erp/config/server';
import { getTenantDb, platformApi } from '@erp/db';
import { closeConnections, purgeTenant, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInboxSince } from '../../src/adapters/email.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { forgetOfferKinds, kindsKeyOf } from '../../src/limits/offer-kinds.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { type BillingRig, billingRig, testPlan } from '../billing/support.ts';
import { DEAL } from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';
import { APP_HOST, DOMAIN, ensureCrmTemplate, signupOf } from '../signup/support.ts';
import { clientAddresses } from '../support/client-address.ts';
import { countStatements } from '../support/statements.ts';
import {
  CONTACT,
  SMALL_FEATURES,
  SMALL_OFFER,
  SMALL_PLAN_LIMITS,
  SMALL_VIEW,
  type SmallCompany,
  smallPlanCases,
} from './small-plan.ts';
import { offerOf } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});

const actor = { userId: null, staffId: null, requestId: 'no-end-limits-test' };
const freshAddress = clientAddresses('others');
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

let rig: BillingRig;
let company: SmallCompany;
let planKey = '';
const admin = () => testApp().as(company.session, company.host);
/** What an open page is told of the kinds, as the server reads them anew. */
const told = async (): Promise<string | undefined> => {
  forgetOfferKinds(company.tenantId);
  const { status, data } = await admin().call('me.get');
  expect(status, JSON.stringify(data)).toBe(200);
  return (data as { kindsKey?: string }).kindsKey;
};
const count = async (typeId: string) => {
  const { data } = await admin().call('records.list', { typeId, limit: 1 });
  return (data as { rows: unknown[] }).rows.length;
};

/** Somebody signs up with the code of the offer, on the host and by the procedures of the signup. */
async function signUp(code: string): Promise<SmallCompany> {
  const email = `${unique('noendsmall')}@example.test`;
  await findOrCreateUser(email);
  const visitor = await signInAs(email, APP_HOST);
  const ip = freshAddress();
  const call = async (procedure: string, input: object) => {
    const res = await testApp().fetch(
      new Request(`https://${APP_HOST}/api/rpc/${procedure.replace('.', '/')}`, {
        method: 'POST',
        headers: {
          origin: `https://${APP_HOST}`,
          cookie: visitor.cookie,
          'content-type': 'application/json',
          'x-forwarded-for': ip,
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    const { json } = JSON.parse(await res.text());
    expect(res.status, JSON.stringify(json)).toBe(200);
    return json;
  };
  const shown = await call('signup.terms', { planKey, offer: code });
  // What they are shown is what the cases below hold them to.
  expect(shown.offer).toMatchObject({
    days: null,
    kinds: SMALL_OFFER.kinds,
    limits: { seats: 2, records: 500 },
  });
  const since = Date.now();
  const subdomain = unique('n');
  const { signupId } = await call('signup.start', {
    ...{ workspaceName: 'Small Ltd', subdomain, seats: 1, planKey, offer: code },
  });
  const mail = (await readFakeInboxSince(email, since)).at(-1);
  await call('signup.verify', { signupId, code: mail?.subject.match(/\b(\d{6})\b/)?.[1] });
  const tenantId = (await signupOf(signupId))?.tenantId as string;
  const host = `${subdomain}.${DOMAIN}`;
  return { tenantId, host, session: await signInAs(email, host) };
}

/** The company buys its plan at the stand-in, as the page for paying does. */
async function pay(): Promise<void> {
  const checkout = await admin().call('billing.checkout', { planKey, seats: 2 });
  expect(checkout.status, JSON.stringify(checkout.data)).toBe(200);
  const id = (checkout.data as { url: string }).url.split('/').at(-1);
  const paid = await fetch(`${rig.mock.url}/checkout/${id}/pay`, {
    method: 'POST',
    redirect: 'manual',
  });
  expect(paid.status).toBe(303);
}

beforeAll(async () => {
  process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-inbox-no-end-limits-'));
  await ensureCrmTemplate();
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  planKey = await testPlan(rig, 'noendsmall', {
    features: ['core', ...SMALL_FEATURES],
    unitAmount: 2000,
  });
  await sql('update platform.plans set limits = $2::jsonb where key = $1', [
    planKey,
    JSON.stringify(SMALL_PLAN_LIMITS),
  ]);
  const offer = await offerOf({ ...SMALL_OFFER, planKey, days: null });
  company = await signUp(`offer-${offer.slice(-12)}`);
  const db = getTenantDb(company.tenantId);
  const published = await getPublished(db);
  if (!published) throw new Error('the signup published nothing');
  await commitVersion(db, actor, {
    source: 'upgrade',
    expectedVersion: published.version,
    pins: published.pins,
    doc: { ...published.doc, objects: [...published.doc.objects, SMALL_VIEW] },
  });
}, 120_000);
afterAll(async () => {
  if (company) await purgeTenant(company.tenantId);
  vi.unstubAllEnvs();
  await rig?.close();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
}, 60_000);

describe('what an open page is told of the kinds', () => {
  it('a text that is the same for the same kinds in any order, and none for all of them', () => {
    expect(kindsKeyOf(['task', 'contact'])).toBe(kindsKeyOf(['contact', 'task', 'contact']));
    expect(kindsKeyOf(['task'])).not.toBe(kindsKeyOf(['contact', 'task']));
    expect(kindsKeyOf(null)).toBeUndefined();
  });

  it('on the offer it is told them, by no reading more than a company with every kind', async () => {
    expect(await told()).toBe('contact task');
    const app = testApp().as(company.session, company.host);
    await app.call('me.get');
    const warm = () =>
      countStatements(async () => {
        expect((await app.call('me.get')).status).toBe(200);
      });
    const withKinds = await warm();
    const [row] = await sql(
      'select trial_offer_id::text as id from platform.tenant_billing where tenant_id = $1::uuid',
      [company.tenantId],
    );
    // Without an end either way: only the offer that the company is on is another one.
    const standsOn = (id: string) =>
      sql(
        'update platform.tenant_billing set trial_offer_id = $2::uuid where tenant_id = $1::uuid',
        [company.tenantId, id],
      );
    await standsOn(await offerOf({ ...SMALL_OFFER, kinds: null, planKey, days: null }));
    expect(await told()).toBeUndefined();
    await app.call('me.get');
    expect(await warm()).toBe(withKinds);
    await standsOn(row?.id as string);
    expect(await told()).toBe('contact task');
  });
});

smallPlanCases(() => company, pay);

describe('after the payment', () => {
  it('a page is told of every kind, and what was made before is there', async () => {
    expect(await told()).toBeUndefined();
    expect(await count(CONTACT)).toBe(1);
    expect(await count(DEAL)).toBe(1);
  });

  it('cancelled and over: the offer does not come back, nor do its kinds', async () => {
    await sql(
      `update auth.subscription
          set status = 'canceled', period_end = now() - interval '1 day', ended_at = now()
        where reference_id = $1::uuid`,
      [company.tenantId],
    );
    const api = platformApi();
    expect(await api.tenant_offer_kinds(company.tenantId)).toBeNull();
    expect(await api.billing_state(company.tenantId)).toMatchObject({
      trialFeaturesOff: null,
      trialLimits: null,
    });
  });
});
