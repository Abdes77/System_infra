// T12D repair (T12D-F5): provisioning makes the founder a member and the workspace's admin once,
// before the first configuration version, which marks it as done. A founder the workspace removed or
// demoted stays so, whatever runs again (`signup.status` that polls, a repeated webhook); a first
// provisioning killed at any step still completes, membership and admin role included.
import { getPublished } from '@erp/config/server';
import { closeTenantToChanges, getTenantDb, platformApi, purgeTenantData } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { getUserRoleIds, setUserRoles } from '@erp/permissions/server';
import { listEntities } from '@erp/records/entities';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { addOrganizationMember, findOrCreateUser, isMember } from '../../src/auth/index.ts';
import { provision, RESUME_AFTER_MS } from '../../src/provision.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import {
  APP_HOST,
  DOMAIN,
  ensureCrmTemplate,
  ensureStandardPlan,
  funnelOf,
  leftoversOf,
  type SignupRig,
  signupOf,
  signupRig,
  startSignup,
  unique,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** The step the next run is killed at: `<function> before` or `after` it did its work. */
const kill = vi.hoisted(() => ({ at: null as string | null }));
const killing = vi.hoisted(
  () =>
    <A extends unknown[], R>(name: string, run: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      const hit = (when: string) => {
        if (kill.at !== `${name} ${when}`) return;
        kill.at = null;
        throw new Error('killed');
      };
      hit('before');
      const result = await run(...args);
      hit('after');
      return result;
    },
);
vi.mock('@erp/config/server', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/config/server')>();
  return { ...real, commitVersion: killing('commitVersion', real.commitVersion) };
});
vi.mock('@erp/permissions/server', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/permissions/server')>();
  return { ...real, setUserRoles: killing('setUserRoles', real.setUserRoles) };
});
vi.mock('@erp/records/entities', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/records/entities')>();
  return { ...real, ensureDefaultEntity: killing('ensureDefaultEntity', real.ensureDefaultEntity) };
});
let rig: SignupRig;
beforeAll(async () => {
  await ensureStandardPlan();
  await ensureCrmTemplate();
  rig = await signupRig();
});
afterAll(() => rig?.close());
afterEach(() => {
  kill.at = null;
  vi.restoreAllMocks();
});

const seedActor = { userId: null, staffId: null, requestId: 'founder-tests' };
const WAITING = { status: 'paid', host: null, handoffUrl: null };

const status = async (session: TestSession, signupId: string) =>
  (await testApp().as(session, APP_HOST).call('signup.status', { signupId })).data as {
    status: string;
    host: string | null;
    handoffUrl: string | null;
  };
/** `signup.status` twice, the second time after an interrupted run may be resumed. */
async function polled(session: TestSession, signupId: string) {
  const first = await status(session, signupId);
  const real = Date.now.bind(Date);
  const clock = vi.spyOn(Date, 'now').mockImplementation(() => real() + RESUME_AFTER_MS + 1000);
  const second = await status(session, signupId);
  clock.mockRestore();
  return [first, second];
}
const sql = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** A finished workspace: its founder signed in at the platform address, and a second admin. */
async function workspace() {
  const signup = await startSignup();
  const { tenantId, host } = await provision(signup.id);
  const founder = signup.userId as string;
  const db = getTenantDb(tenantId);
  const [adminRole] = await getUserRoleIds(db, founder);
  const email = `${unique('second')}@example.test`;
  const second = await findOrCreateUser(email);
  await addOrganizationMember(tenantId, second);
  await setUserRoles(db, seedActor, second, [adminRole as string]);
  return {
    signup,
    tenantId,
    host,
    founder,
    db,
    session: await signInAs(signup.email, APP_HOST),
    second: await signInAs(email, host),
  };
}
type Made = Awaited<ReturnType<typeof workspace>>;

/** Neither polling nor a repeated paid webhook brings the founder back, or tells them anything. */
async function staysOut({ session, signup, tenantId, founder, db }: Made): Promise<void> {
  expect(await polled(session, signup.id)).toEqual([WAITING, WAITING]);
  expect(await isMember(tenantId, founder)).toBe(false);
  expect(await getUserRoleIds(db, founder)).toEqual([]);
  await paidAgain(signup.id);
  expect(await isMember(tenantId, founder)).toBe(false);
  expect(await getUserRoleIds(db, founder)).toEqual([]);
}
/** Stripe tells of the payment in an event of its own, not seen before. */
async function paidAgain(signupId: string): Promise<void> {
  const runs = rig.durations.length;
  const { status: answered } = await rig.mock.send('checkout.session.completed', {
    id: `cs_test_${unique('again')}`,
    object: 'checkout.session',
    mode: 'subscription',
    payment_status: 'paid',
    client_reference_id: signupId,
    metadata: { signupId },
  });
  expect(answered).toBe(200);
  expect(rig.durations.length).toBe(runs + 1);
}

describe('a founder the workspace let go', () => {
  it('stays removed after members.remove', async () => {
    const made = await workspace();
    const remove = () =>
      testApp().as(made.second, made.host).call('members.remove', { userId: made.founder });
    // The sign-in library keeps whoever made the organization; the roles come back with it.
    expect((await remove()).status).toBe(422);
    expect(await getUserRoleIds(made.db, made.founder)).toHaveLength(1);
    // A founder added by a resumed run is an ordinary member.
    await sql(
      `update auth.member set role = 'member' where organization_id = $1::uuid and user_id = $2::uuid`,
      [made.tenantId, made.founder],
    );
    expect((await remove()).status).toBe(200);
    await staysOut(made);
  });

  it('stays removed when staff took the membership in the sign-in store', async () => {
    const made = await workspace();
    await setUserRoles(made.db, seedActor, made.founder, []);
    await sql('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
      made.tenantId,
      made.founder,
    ]);
    await staysOut(made);
  });

  it('stays demoted when the paid webhook comes again, and is still handed over', async () => {
    const made = await workspace();
    await setUserRoles(made.db, seedActor, made.founder, []);
    await paidAgain(made.signup.id);
    expect(await getUserRoleIds(made.db, made.founder)).toEqual([]);
    const [first] = await polled(made.session, made.signup.id);
    expect(first).toMatchObject({ status: 'provisioned', host: made.host });
    expect(first?.handoffUrl).toContain('/api/handoff/redeem?token=');
    expect(await getUserRoleIds(made.db, made.founder)).toEqual([]);
  });

  it('a workspace being deleted is not made again', async () => {
    const made = await workspace();
    // Deletion closes the tenant and empties its database before the signup's row goes.
    await sql(`update platform.tenants set status = 'closed' where id = $1::uuid`, [made.tenantId]);
    await closeTenantToChanges(made.tenantId);
    await purgeTenantData(made.tenantId);
    expect(await getPublished(made.db)).toBeNull();
    expect(await polled(made.session, made.signup.id)).toEqual([WAITING, WAITING]);
    await paidAgain(made.signup.id);
    expect(await getPublished(made.db)).toBeNull();
    expect(await getUserRoleIds(made.db, made.founder)).toEqual([]);
  });
});

describe('a first provisioning killed part-way is finished by signup.status', () => {
  const steps = ['setUserRoles', 'ensureDefaultEntity', 'commitVersion'].flatMap((step) => [
    `${step} before`,
    `${step} after`,
  ]);

  it.each(steps)('%s', async (step) => {
    const signup = await startSignup();
    const session = await signInAs(signup.email, APP_HOST);
    kill.at = step;
    await expect(provision(signup.id)).rejects.toThrow('killed');
    expect(kill.at).toBeNull();
    await completes(session, signup);
  });

  it('with the tenant made and nothing in it yet', async () => {
    const signup = await startSignup();
    const session = await signInAs(signup.email, APP_HOST);
    await platformApi().signup_mark_paid(signup.id);
    const host = `${signup.subdomain}.${DOMAIN}`;
    await platformApi().provision_tenant(signup.id, newId(), signup.userId as string, host);
    await completes(session, signup);
  });

  it('with the organization made and the founder not in it yet', async () => {
    const signup = await startSignup();
    const session = await signInAs(signup.email, APP_HOST);
    kill.at = 'setUserRoles before';
    await expect(provision(signup.id)).rejects.toThrow('killed');
    const tenantId = (await signupOf(signup.id))?.tenantId;
    await sql('delete from auth.member where organization_id = $1::uuid', [tenantId]);
    await completes(session, signup);
  });

  async function completes(
    session: TestSession,
    signup: Awaited<ReturnType<typeof startSignup>>,
  ): Promise<void> {
    const founder = signup.userId as string;
    const [, done] = await polled(session, signup.id);
    expect(done).toMatchObject({ status: 'provisioned', host: `${signup.subdomain}.${DOMAIN}` });
    expect(done?.handoffUrl).toContain('/api/handoff/redeem?token=');
    const tenantId = (await signupOf(signup.id))?.tenantId as string;
    const db = getTenantDb(tenantId);
    expect(await leftoversOf(tenantId)).toEqual({
      tenants: 1,
      domains: 1,
      organizations: 1,
      members: 1,
    });
    expect(await isMember(tenantId, founder)).toBe(true);
    expect((await getPublished(db))?.version).toBe(1);
    expect(await getUserRoleIds(db, founder)).toHaveLength(1);
    expect(await listEntities(db)).toHaveLength(1);
    // The payment is recorded by the run that finished, or by the next webhook.
    await paidAgain(signup.id);
    expect(await funnelOf(signup.id)).toEqual({ payment_completed: tenantId });
  }
});
