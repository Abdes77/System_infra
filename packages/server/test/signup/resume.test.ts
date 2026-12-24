// A paid signup whose provisioning stopped part-way (the webhook's event id is then spent, so
// Stripe's retry does not run it again) is finished by `signup.status` while the owner waits; a
// signup that is not paid is never provisioned that way; two runs at once make one workspace.

import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { provision, RESUME_AFTER_MS, resumeProvision } from '../../src/provision.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import {
  APP_HOST,
  DOMAIN,
  ensureCrmTemplate,
  ensureStandardPlan,
  funnelOf,
  leftoversOf,
  signupOf,
  startSignup,
  unique,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

beforeAll(async () => {
  await ensureStandardPlan();
  await ensureCrmTemplate();
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** A signed-in visitor with a started signup of their own. */
async function ownSignup(): Promise<{ signupId: string; session: TestSession; subdomain: string }> {
  const email = `${unique('owner')}@example.test`;
  const userId = await findOrCreateUser(email);
  const subdomain = unique('s');
  const created = await platformApi().signup_create({
    id: newId(),
    email,
    userId,
    companyName: `Company ${unique('c')}`,
    subdomain,
    planKey: 'standard',
    seats: 2,
  });
  return { signupId: created.id, session: await signInAs(email, APP_HOST), subdomain };
}

const statusOf = (session: TestSession, signupId: string) =>
  testApp().as(session, APP_HOST).call('signup.status', { signupId });

/** Moves `Date.now` forward by `ms` from here on. */
function later(ms: number): void {
  const real = Date.now.bind(Date);
  vi.spyOn(Date, 'now').mockImplementation(() => real() + ms);
}

describe('signup.status finishes an interrupted provisioning', () => {
  it('provisions a paid signup that waited, then offers the hand-off', async () => {
    const { signupId, session, subdomain } = await ownSignup();
    // The webhook marked it paid; its provisioning then failed before anything was made.
    await platformApi().signup_mark_paid(signupId);

    const waiting = { status: 'paid', host: null, handoffUrl: null };
    expect((await statusOf(session, signupId)).data).toEqual(waiting);
    expect((await statusOf(session, signupId)).data).toEqual(waiting);
    expect((await signupOf(signupId))?.tenantId).toBeNull();

    later(RESUME_AFTER_MS + 1000);
    const res = await statusOf(session, signupId);
    expect(res.status).toBe(200);
    const done = res.data as { status: string; host: string; handoffUrl: string };
    expect(done).toMatchObject({ status: 'provisioned', host: `${subdomain}.${DOMAIN}` });
    expect(new URL(done.handoffUrl).pathname).toBe('/api/handoff/redeem');

    const tenantId = (await signupOf(signupId))?.tenantId as string;
    expect(await leftoversOf(tenantId)).toEqual({
      tenants: 1,
      domains: 1,
      organizations: 1,
      members: 1,
    });
    expect(await funnelOf(signupId)).toEqual({ payment_completed: tenantId });
  });

  it('never provisions a signup that is not paid', async () => {
    const { signupId, session } = await ownSignup();
    const started = { status: 'started', host: null, handoffUrl: null };
    expect((await statusOf(session, signupId)).data).toEqual(started);
    later(RESUME_AFTER_MS + 1000);
    expect((await statusOf(session, signupId)).data).toEqual(started);
    expect(await resumeProvision({ id: signupId, status: 'started' }, {}, 0)).toBe(false);
    expect(
      await resumeProvision({ id: signupId, status: 'started' }, {}, RESUME_AFTER_MS * 10),
    ).toBe(false);
    expect(await signupOf(signupId)).toMatchObject({ status: 'started', tenantId: null });
  });
});

describe('provision', () => {
  it('runs at the same time for the same signup make one workspace', async () => {
    const signup = await startSignup();
    const [a, b] = await Promise.all([provision(signup.id), provision(signup.id)]);
    expect(b.tenantId).toBe(a.tenantId);
    expect(await leftoversOf(a.tenantId)).toEqual({
      tenants: 1,
      domains: 1,
      organizations: 1,
      members: 1,
    });
  });
});
