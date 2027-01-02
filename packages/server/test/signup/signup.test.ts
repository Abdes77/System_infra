// signup.start and signup.status on app.<domain>, through the Stripe stand-in and the real
// provisioning: a paid signup becomes a workspace the owner can open, and the three funnel
// events of K8 exist once each with the tenant id filled in.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import {
  APP_HOST,
  DOMAIN,
  ensureCrmTemplate,
  ensureStandardPlan,
  funnelCount,
  funnelOf,
  isVerified,
  payCheckout,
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

let rig: SignupRig;
const app = () => testApp();
const savedInbox = process.env.FAKE_INBOX_DIR;

beforeAll(async () => {
  // A private inbox: another run's pruning of the shared `.tmp/inbox` must not remove a code
  // between its write and its read.
  process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'erp-inbox-signup-'));
  await ensureStandardPlan();
  await ensureCrmTemplate();
  rig = await signupRig();
  // The shared Stripe client of the process (used by `signup.start`) talks to this stand-in.
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
});
afterAll(async () => {
  if (savedInbox === undefined) delete process.env.FAKE_INBOX_DIR;
  else process.env.FAKE_INBOX_DIR = savedInbox;
  vi.unstubAllEnvs();
  await rig?.close();
});

/** A user who has not signed in before, signed in on the app host by code. */
async function visitor(): Promise<{ email: string; userId: string; session: TestSession }> {
  const email = `${unique('owner')}@example.test`;
  const userId = await findOrCreateUser(email);
  return { email, userId, session: await signInAs(email, APP_HOST) };
}

const start = (session: TestSession, input: Record<string, unknown>) =>
  app()
    .as(session, APP_HOST)
    .call('signup.start', { workspaceName: 'Acme Ltd', seats: 3, ...input });

describe('signup.start', () => {
  it('creates the signup, records signup_started and returns the Checkout URL', async () => {
    const { session, email, userId } = await visitor();
    const subdomain = unique('s');
    const res = await start(session, { subdomain });
    expect(res.status).toBe(200);
    const { signupId, checkoutUrl } = res.data as { signupId: string; checkoutUrl: string };
    expect(checkoutUrl).toBe(`${rig.mock.publicUrl}/checkout/${checkoutUrl.split('/').at(-1)}`);

    expect(await signupOf(signupId)).toMatchObject({
      status: 'started',
      email,
      userId,
      companyName: 'Acme Ltd',
      subdomain,
      planKey: 'standard',
      seats: 3,
      tenantId: null,
    });
    expect(await funnelOf(signupId)).toEqual({ signup_started: null });
    // The session was told where to come back to.
    const checkout = [...rig.mock.state.sessions.values()].find(
      (s) => s.client_reference_id === signupId,
    );
    expect(checkout?.success_url).toBe(`https://${APP_HOST}/signup/done?signupId=${signupId}`);
    expect(checkout?.cancel_url).toBe(`https://${APP_HOST}/signup?cancelled=1`);
  });

  it('refuses reserved, malformed and taken subdomains and a missing company name', async () => {
    const { session } = await visitor();
    const issues = async (input: Record<string, unknown>) => {
      const res = await start(session, input);
      expect(res.status).toBe(422);
      return (res.data as { data: { issues: unknown[] } }).data.issues;
    };
    for (const name of ['admin', 'app', 'api', 'www', 'staging']) {
      expect(await issues({ subdomain: name })).toEqual([{ path: 'subdomain', code: 'reserved' }]);
    }
    expect(await issues({ subdomain: 'Bad_Name' })).toEqual([
      { path: 'subdomain', code: 'invalid' },
    ]);
    expect(await issues({ subdomain: 'a' })).toEqual([{ path: 'subdomain', code: 'invalid' }]);
    expect(await issues({ subdomain: unique('s'), workspaceName: '  ' })).toEqual([
      { path: 'workspaceName', code: 'required' },
    ]);
    expect(await issues({ subdomain: unique('s'), seats: 0 })).toEqual([
      { path: 'seats', code: 'out_of_range' },
    ]);
    expect(await issues({ subdomain: unique('s'), planKey: 'nope' })).toEqual([
      { path: 'planKey', code: 'unknown' },
    ]);
  });

  it('refuses a subdomain that a workspace already has, and a user who is not signed in', async () => {
    const owner = await visitor();
    const subdomain = unique('s');
    const first = (await start(owner.session, { subdomain })).data as {
      checkoutUrl: string;
    };
    await payCheckout(rig.mock, first.checkoutUrl);

    const other = await visitor();
    const taken = await start(other.session, { subdomain });
    expect(taken.status).toBe(422);
    expect((taken.data as { data: { issues: unknown[] } }).data.issues).toEqual([
      { path: 'subdomain', code: 'taken' },
    ]);

    // The name of a deleted workspace: the same answer, word for word.
    const gone = unique('s');
    const id = newId();
    const certificate = (text: string, params: unknown[]) =>
      withConn('migrator', 'platform', (c) => c.query(text, params));
    await certificate(
      `insert into platform.deletion_certificates
         (tenant_id, operation_id, name, subdomain, deleted_at, rows, files_removed, retained)
       values ($1::uuid, $1::uuid, 'Gone', $2, now(), '{}', 0, '[]')`,
      [id, gone],
    );
    try {
      const held = await start(other.session, { subdomain: gone });
      expect({ status: held.status, data: held.data }).toEqual({
        status: taken.status,
        data: taken.data,
      });
      // Written otherwise it is the same name, as that of a living workspace is.
      for (const name of [subdomain, gone]) {
        const again = await start(other.session, { subdomain: ` ${name.toUpperCase()} ` });
        expect(again.data).toEqual(taken.data);
      }
    } finally {
      await certificate('delete from platform.deletion_certificates where tenant_id = $1::uuid', [
        id,
      ]);
    }

    const anonymous = await app()
      .as(null, APP_HOST)
      .call('signup.start', { workspaceName: 'X', subdomain: unique('s') });
    expect(anonymous.status).toBe(401);
  });
});

describe('a paid signup', () => {
  it('becomes a workspace the owner opens, with the three funnel events once each', async () => {
    const { session, userId } = await visitor();
    const subdomain = unique('s');
    const { signupId, checkoutUrl } = (await start(session, { subdomain })).data as {
      signupId: string;
      checkoutUrl: string;
    };
    const status = () => app().as(session, APP_HOST).call('signup.status', { signupId });

    expect((await status()).data).toEqual({ status: 'started', host: null, handoffUrl: null });

    const before = rig.durations.length;
    await payCheckout(rig.mock, checkoutUrl);
    expect(rig.durations.length).toBe(before + 1);
    expect(rig.durations.at(-1)).toBeLessThan(5000);

    const host = `${subdomain}.${DOMAIN}`;
    const done = (await status()).data as {
      status: string;
      host: string;
      handoffUrl: string;
    };
    expect(done).toMatchObject({ status: 'provisioned', host });
    const url = new URL(done.handoffUrl);
    expect(url.origin).toBe(`https://${host}`);
    expect(url.pathname).toBe('/api/handoff/redeem');

    // The hand-off signs the owner in on the workspace, who is the admin of a CRM.
    const redeemed = await app().as(null, host).get(`${url.pathname}${url.search}`);
    expect(redeemed.status).toBe(302);
    const cookie = redeemed.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    const owner = { cookie, userId, host };
    expect(await funnelOf(signupId)).toEqual({
      signup_started: expect.any(String),
      payment_completed: expect.any(String),
    });

    const me = await app().as(owner, host).call('me.get');
    expect(me.status).toBe(200);
    const body = me.data as { tenant: { id: string; name: string }; roles: { key: string }[] };
    expect(body.tenant.name).toBe('Acme Ltd');
    expect(body.roles.map((r) => r.key)).toEqual(['admin']);
    await app().as(owner, host).call('me.get');

    const tenantId = body.tenant.id;
    expect(await funnelOf(signupId)).toEqual({
      signup_started: tenantId,
      payment_completed: tenantId,
      workspace_first_opened: tenantId,
    });
    expect(await funnelCount(signupId)).toBe(3);
    expect((await platformApi().tenant_runtime(tenantId))?.billingUserId).toBe(userId);
    // The user proved the address by signing in on the app host before they paid.
    expect(await isVerified(userId)).toBe(true);
  });

  it('is not offered to another user', async () => {
    const owner = await visitor();
    const { signupId } = (await start(owner.session, { subdomain: unique('s') })).data as {
      signupId: string;
    };
    const other = await visitor();
    const res = await app().as(other.session, APP_HOST).call('signup.status', { signupId });
    expect(res.status).toBe(404);
    const unknown = await app()
      .as(owner.session, APP_HOST)
      .call('signup.status', { signupId: 'not-an-id' });
    expect(unknown.status).toBe(404);
  });
});
