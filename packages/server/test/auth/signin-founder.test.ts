// Finding T05S14a F2 (step T05S14b): `founderProof` puts `email-code` in front of a founder's
// Google, Microsoft or passkey proof only while the new workspace keeps the policy its signup gave
// it (no stored row, version 0). Once an admin stored a policy, `signup.status` hands the founder's
// proof over as it is and that policy decides at the redemption. A Google sign-in against the
// stand-in identity provider of tools/idp-mock, started in this process on a free port.
// (signin-handoff.test.ts is protected; the pure rule's new argument is proved here too.)

import { createHash } from 'node:crypto';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startIdpMock } from '../../../../tools/idp-mock/server.mjs';
import { founderProof } from '../../src/auth/handoff.ts';
import { LEGACY_POLICY } from '../../src/auth/signin-policy.ts';
import { testApp } from '../../src/testing.ts';
import { ensureStandardPlan, provisionForTest } from '../billing/support.ts';
import { features, policyRow } from './passkey-support.ts';
import { appHost, type IdpMock, Jar, socialSetup } from './social-support.ts';
import { sql, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const REDEEM = /^https:\/\/([^/]+)\/api\/handoff\/redeem\?token=([0-9a-f]{64})(&next=.*)?$/;
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

let mock: IdpMock;

beforeAll(async () => {
  mock = await startIdpMock({ port: 0 });
  await ensureStandardPlan();
});

afterAll(async () => {
  await mock.close();
});

beforeEach(async () => {
  await fetch(`${mock.url}/control/reset`, { method: 'POST' });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

const cookieLine = (res: Response): string =>
  res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');

const sessionsOn = async (userId: string, tenantId: string): Promise<number> =>
  Number(
    (
      await sql(
        'select count(*)::int as n from auth.session where user_id = $1::uuid and tenant_id = $2::uuid',
        [userId, tenantId],
      )
    )[0]?.n ?? 0,
  );

/** The methods a hand-off carries, by the token of its URL. */
async function carried(url: string): Promise<string[] | null> {
  const token = REDEEM.exec(url)?.[2] ?? '';
  const [row] = await sql('select methods from platform.handoffs where token_hash = $1', [
    sha256(token),
  ]);
  return (row?.methods as string[] | null) ?? null;
}

/**
 * A founder signed in with Google on the platform address whose paid signup was provisioned;
 * `before` runs on the new workspace before `signup.status` is asked.
 */
async function founder(before: (tenantId: string) => Promise<void>) {
  const s = socialSetup(mock);
  const app = testApp({ auth: s.auth });
  const email = `${unique('founder')}@example.test`;
  const jar = new Jar();
  const { location } = await s.signIn(jar, 'google', {
    sub: unique('g-sub'),
    email,
    emailVerified: true,
  });
  expect(location).toBe('/home');
  const userId = String((await s.sessionOf(jar))?.userId);
  expect((await s.sessionOf(jar))?.methods).toEqual(['google']);
  const signup = await platformApi().signup_create({
    id: newId(),
    email,
    userId,
    companyName: `Company ${unique('c')}`,
    subdomain: unique('f'),
    planKey: 'standard',
    seats: 1,
  });
  await platformApi().signup_mark_paid(signup.id);
  const tenantId = await provisionForTest(signup.id, s.auth);
  await before(tenantId);
  const session = { cookie: jar.header() };
  const status = await app.as(session, appHost()).call('signup.status', { signupId: signup.id });
  expect(status.status, JSON.stringify(status.data)).toBe(200);
  const done = status.data as { status: string; host: string; handoffUrl: string };
  expect(done.status).toBe('provisioned');
  const u = new URL(done.handoffUrl);
  const res = await app.as(null, done.host).get(u.pathname + u.search);
  return { app, userId, tenantId, done, res };
}

describe('the founder hand-off and a policy stored later (T05S14a F2)', () => {
  it('a stored policy of the emailed code only: the hand-off carries {google} and its redemption gives no session', async () => {
    const { userId, tenantId, done, res } = await founder(async (tenantId) => {
      await features(tenantId, ['signin.methods', 'signin.policy']);
      await policyRow(tenantId, { methods: ['email-code'] });
    });
    expect(await carried(done.handoffUrl)).toEqual(['google']);
    expect(res.status).toBe(403);
    expect(cookieLine(res)).not.toMatch(/session_token=/);
    expect(await sessionsOn(userId, tenantId)).toBe(0);
  });

  it('control: with no stored policy the founder enters as before', async () => {
    const { app, userId, tenantId, done, res } = await founder(async () => {});
    expect(await carried(done.handoffUrl)).toEqual(['email-code', 'google']);
    expect(res.status).toBe(302);
    expect(await sessionsOn(userId, tenantId)).toBe(1);
    const me = await app.as({ cookie: cookieLine(res) }, done.host).call('me.get');
    expect(me.status).toBe(200);
  });

  it('control: a stored policy that accepts Google lets the founder in with {google}', async () => {
    const { userId, tenantId, done, res } = await founder(async (tenantId) => {
      await features(tenantId, ['signin.methods', 'signin.policy']);
      await policyRow(tenantId, { methods: ['email-code', 'google'] });
    });
    expect(await carried(done.handoffUrl)).toEqual(['google']);
    expect(res.status).toBe(302);
    expect(await sessionsOn(userId, tenantId)).toBe(1);
  });
});

describe('founderProof with the stored version (pure)', () => {
  const proof = { methods: ['google'], authenticatedAt: new Date(), remember: false };

  it('version 0 puts the emailed code in front; any stored version leaves the proof as it is', () => {
    expect(founderProof(LEGACY_POLICY, proof, true).methods).toEqual(['email-code', 'google']);
    expect(founderProof(LEGACY_POLICY, proof, true, 0).methods).toEqual(['email-code', 'google']);
    expect(founderProof(LEGACY_POLICY, proof, true, 1)).toBe(proof);
    expect(founderProof(LEGACY_POLICY, proof, true, 7)).toBe(proof);
  });
});
