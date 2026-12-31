// The hand-off into a workspace of another region (docs/design/part-31.md 2.18, Q31.43;
// docs/contracts/tenancy.md §6.3). In the EU, `tenants.handoff`, `signup.status` and the sign-in
// options route answer for a North American workspace without opening its database (`getTenantDb`
// of `@erp/db` is counted, not replaced), but for the one read of `signup.status` that asks whether
// provisioning is finished, inside the scope of provisioning (TS7BS12); in the North American
// deployment the workspace's own policy decides, and only the founder, named by `signup=<id>`, is
// judged once more. Deployments are played by their variables and `SIGNIN_METHODS`; each tenant
// lies in a database of its region (`twoRegions`). Google is the stand-in of tools/idp-mock.
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startIdpMock } from '../../../../tools/idp-mock/server.mjs';
import {
  SCRATCH_TIMEOUT_MS,
  type TwoRegions,
  twoRegions,
} from '../../../db/test/regions/two-regions.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const probe = vi.hoisted(() => ({
  tenantReads: [] as string[],
  /** Whether each of them was asked for inside `withCrossRegion`. */
  inScope: [] as boolean[],
  /** The SQL texts they ran. */
  statements: [] as string[],
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const { AsyncLocalStorage } = await import('node:async_hooks');
  const scope = new AsyncLocalStorage<true>();
  const withCrossRegion: typeof real.withCrossRegion = (purpose, fn) =>
    real.withCrossRegion(purpose, () => scope.run(true, fn));
  return {
    ...real,
    withCrossRegion,
    getTenantDb: (...args: Parameters<typeof real.getTenantDb>) => {
      probe.tenantReads.push(args[0]);
      probe.inScope.push(scope.getStore() === true);
      const db = real.getTenantDb(...args);
      const read = db.read;
      db.read = (fn) =>
        read((tx) =>
          fn({
            ...tx,
            query: (text, params) => {
              probe.statements.push(text);
              return tx.query(text, params);
            },
          }),
        );
      return db;
    },
  };
});

const { getTenantDb, platformApi, withCrossRegion } = await import('@erp/db');
const { getUserRoleIds } = await import('@erp/permissions/server');
const { addOrganizationMember, createAuth, isMember } = await import('../../src/auth/index.ts');
const { RESUME_AFTER_MS } = await import('../../src/provision.ts');
const { testApp } = await import('../../src/testing.ts');
const { saveSsoConnection } = await import('../../src/sso/connections.ts');
const { features, passkeySetup, policyRow } = await import('../auth/passkey-support.ts');
const { appHost, Jar, localPerson, socialSetup } = await import('../auth/social-support.ts');
const { cookieOf, sql, unique } = await import('../auth/support.ts');
const { ensureStandardPlan, provisionForTest } = await import('../billing/support.ts');
const { IDP, pem } = await import('../sso/support.ts');
const { handoffUsed } = await import('../workspace/support.ts');

type Auth = ReturnType<typeof createAuth>;
type Region = 'eu' | 'na' | 'ca';
/** The features that make a workspace's sign-in policy lie in its own database. */
const OWN_POLICY = ['signin.methods', 'signin.policy'];

let mock: Awaited<ReturnType<typeof startIdpMock>>;
let regions: TwoRegions;

/** This process has the databases of `region`'s deployment from here on. */
function deploy(region: 'eu' | 'na'): void {
  for (const [name, value] of Object.entries(regions.stubWithHelpers(region))) {
    vi.stubEnv(name, value);
  }
}

beforeAll(async () => {
  mock = await startIdpMock({ port: 0 });
  regions = await twoRegions();
  // The first tenant of `ca` adds its database.
  await regions.createTenant('ca');
  deploy('eu');
  await ensureStandardPlan();
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await mock.close();
  await regions?.drop();
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  deploy('eu');
  await fetch(`${mock.url}/control/reset`, { method: 'POST' });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** The North American deployment from here on, with these sign-in methods; its app. */
function northAmerica(methods = 'totp') {
  deploy('na');
  vi.stubEnv('SIGNIN_METHODS', methods);
  return testApp({ auth: createAuth({ sendCode: async () => {} }) });
}

/** A provisioned signup of `userId` whose workspace is in `region`, with `keys` switched on. */
async function workspace(
  userId: string,
  email: string,
  region: Region,
  keys: string[],
  auth?: Auth,
) {
  const signup = await platformApi().signup_create({
    id: newId(),
    email,
    userId,
    companyName: `Company ${unique('c')}`,
    subdomain: unique('rh'),
    planKey: 'standard',
    seats: 3,
  });
  // By hand: no signup may choose `ca`. The tenant is placed in a database of this region.
  await sql('update platform.signups set region = $2 where id = $1::uuid', [signup.id, region]);
  await platformApi().signup_mark_paid(signup.id);
  const tenantId = await withCrossRegion('provision', () => provisionForTest(signup.id, auth));
  if (keys.length > 0) await features(tenantId, keys);
  const [row] = await sql(
    `select hostname from platform.tenant_domains where tenant_id = $1::uuid and kind = 'subdomain'`,
    [tenantId],
  );
  return { signupId: signup.id, tenantId, host: String(row?.hostname), userId };
}
type Workspace = Awaited<ReturnType<typeof workspace>>;

/** The workspace has a company sign-in (SAML) that is switched on, made in its own region. */
async function companySignin(w: Workspace): Promise<void> {
  const actor = { userId: null, staffId: null, requestId: 'regions-sso' };
  const saml = { entityId: 'urn:acme', ssoUrl: `${IDP}/saml/sso`, certificates: [pem('cert')] };
  await withCrossRegion('provision', () =>
    saveSsoConnection(
      getTenantDb(w.tenantId),
      actor,
      { protocol: 'saml', name: 'Acme', status: 'active', saml },
      (ids) => [...ids],
    ),
  );
}

/** Makes a person a member; of a workspace of another region too, as this deployment does not. */
const join = (w: Workspace, userId: string, auth: Auth) =>
  withCrossRegion('provision', () => addOrganizationMember(w.tenantId, userId, auth));

interface Person {
  email: string;
  userId: string;
  auth: Auth;
  cookie: string;
}

/** A person signed in with Google on the platform address of the EU. */
async function googlePerson(): Promise<Person> {
  const s = socialSetup(mock);
  const jar = new Jar();
  const email = `${unique('rh-google')}@example.test`;
  await s.signIn(jar, 'google', { sub: unique('g-sub'), email, emailVerified: true });
  const session = await s.sessionOf(jar);
  expect(session?.methods).toEqual(['google']);
  return { email, userId: String(session?.userId), auth: s.auth, cookie: jar.header() };
}

/** A person signed in with a passkey on the platform address of the EU. */
async function passkeyPerson(): Promise<Person> {
  const s = passkeySetup();
  const { email, userId, key } = await s.personWithPasskey('rh-passkey');
  const jar = new Jar();
  expect((await s.signInWithPasskey(jar, key)).status).toBe(200);
  expect((await s.sessionOf(jar))?.methods).toEqual(['passkey']);
  return { email, userId, auth: s.auth, cookie: jar.header() };
}

const onPlatform = (p: Person) => testApp({ auth: p.auth }).as({ cookie: p.cookie }, appHost());

/** The hand-off URL `signup.status` answers the founder. */
async function statusUrl(p: Person, w: Workspace): Promise<URL> {
  const res = await onPlatform(p).call('signup.status', { signupId: w.signupId });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  expect(res.data).toMatchObject({ status: 'provisioned', host: w.host });
  return new URL((res.data as { handoffUrl: string }).handoffUrl);
}

/** The hand-off URL `tenants.handoff` answers. */
async function memberUrl(p: Person, w: Workspace): Promise<URL> {
  const res = await onPlatform(p).call('tenants.handoff', { tenantId: w.tenantId });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return new URL((res.data as { url: string }).url);
}

async function options(p: Person, w: Workspace) {
  const res = await onPlatform(p).get(`/api/signin/options?workspace=${w.host}`);
  expect(res.status).toBe(200);
  return (await res.json()) as { workspace: unknown; workspaceMethods: string[] | null };
}

/** Runs `fn`; the tenants whose database was asked for meanwhile. */
async function tenantReads(fn: () => Promise<unknown>): Promise<string[]> {
  probe.tenantReads.length = 0;
  probe.inScope.length = 0;
  probe.statements.length = 0;
  await fn();
  return [...probe.tenantReads];
}

/**
 * `tenantReads` of `signup.status` for a workspace of another region: each is the question whether
 * provisioning is finished (`provisionState`), asked inside its scope, and none reads the policy.
 */
async function provisioningReads(fn: () => Promise<unknown>): Promise<string[]> {
  const reads = await tenantReads(fn);
  expect(probe.inScope).toEqual(reads.map(() => true));
  expect(probe.statements).toHaveLength(reads.length);
  for (const text of probe.statements) {
    expect(text).toContain('tenant.config_');
    expect(text).not.toContain('signin_policy');
  }
  return reads;
}

/** The methods of each session of a user on a tenant. */
const sessionsOn = async (userId: string, tenantId: string) =>
  (
    await sql(
      'select methods from auth.session where user_id = $1::uuid and tenant_id = $2::uuid',
      [userId, tenantId],
    )
  ).map((r) => r.methods as string[] | null);

const follow = (app: ReturnType<typeof testApp>, url: URL) =>
  app.as(null, url.hostname).get(url.pathname + url.search);

/** The redeem let the user in: one session with `methods`, and it works on the workspace. */
async function getsIn(app: ReturnType<typeof testApp>, url: URL, w: Workspace, methods: string[]) {
  const res = await follow(app, url);
  expect(res.status).toBe(302);
  expect(await sessionsOn(w.userId, w.tenantId)).toEqual([methods]);
  const me = await app.as({ cookie: cookieOf(res) }, w.host).call('me.get');
  expect(me.status).toBe(200);
}

/** The redeem answered the plain `403`: no cookie, no session, the token spent. */
async function refused(app: ReturnType<typeof testApp>, url: URL, w: Workspace, userId = w.userId) {
  const res = await follow(app, url);
  expect(res.status).toBe(403);
  expect(await res.json()).toMatchObject({ json: { code: 'FORBIDDEN' } });
  expect(cookieOf(res)).toBe('');
  expect(await sessionsOn(userId, w.tenantId)).toEqual([]);
  expect(await handoffUsed(url.searchParams.get('token') as string)).toBe(true);
}

describe('from the EU, a workspace of another region with a policy of its own', () => {
  it.each(['na', 'ca'] as const)(
    '%s: the three places answer without reading its policy, and its own side refuses',
    async (region) => {
      const founder = await googlePerson();
      const w = await workspace(founder.userId, founder.email, region, OWN_POLICY, founder.auth);
      await policyRow(w.tenantId, { methods: ['passkey'] });
      const member = await googlePerson();
      await join(w, member.userId, member.auth);

      const urls: URL[] = [];
      const reads = await tenantReads(async () => {
        urls.push(await memberUrl(member, w));
        expect(await options(member, w)).toMatchObject({
          workspace: { tenantId: w.tenantId, host: w.host },
          workspaceMethods: null,
        });
      });
      expect(reads).toEqual([]);
      // Whether provisioning is finished, once.
      const status = await provisioningReads(async () => urls.push(await statusUrl(founder, w)));
      expect(status).toEqual([w.tenantId]);
      const [asMember, asFounder] = urls as [URL, URL];
      expect(asMember.searchParams.has('signup')).toBe(false);
      expect(asFounder.searchParams.get('signup')).toBe(w.signupId);

      const na = northAmerica('google,passkey,totp');
      await refused(na, asMember, w, member.userId);
      // The founder too: a stored policy is in force, and it takes passkeys only.
      await refused(na, asFounder, w);
    },
  );

  it('the answers name no region', async () => {
    const p = await googlePerson();
    const w = await workspace(p.userId, p.email, 'na', OWN_POLICY, p.auth);
    const mine = await onPlatform(p).call('tenants.mine');
    const [listed] = (mine.data as { tenants: Record<string, unknown>[] }).tenants;
    expect(Object.keys(listed ?? {}).sort()).toEqual(['host', 'id', 'name', 'subdomain']);
    expect(Object.keys((await options(p, w)).workspace as object).sort()).toEqual([
      'host',
      'name',
      'tenantId',
    ]);
  });

  it('without any key a saved policy may still hold (J-3): nothing is read, its own side decides', async () => {
    const p = await googlePerson();
    const w = await workspace(p.userId, p.email, 'na', [], p.auth);
    const member = await googlePerson();
    await join(w, member.userId, member.auth);
    const urls: URL[] = [];
    const reads = await tenantReads(async () => {
      urls.push(await memberUrl(member, w));
      expect((await options(p, w)).workspaceMethods).toBeNull();
    });
    expect(reads).toEqual([]);
    const status = await provisioningReads(async () => urls.push(await statusUrl(p, w)));
    expect(status).toEqual([w.tenantId]);
    const [asMember, asFounder] = urls as [URL, URL];
    expect(asFounder.searchParams.get('signup')).toBe(w.signupId);
    // No row there: the legacy policy, which takes the emailed code only.
    const na = northAmerica();
    await refused(na, asMember, w, member.userId);
    await getsIn(na, asFounder, w, ['email-code', 'google']);
  });

  it('with a company sign-in and no `signin.policy`: nothing is read, and its own side decides', async () => {
    const p = await googlePerson();
    const w = await workspace(p.userId, p.email, 'na', ['signin.sso'], p.auth);
    await companySignin(w);
    const other = await googlePerson();
    await join(w, other.userId, other.auth);
    const urls: URL[] = [];
    const reads = await tenantReads(async () => {
      urls.push(await memberUrl(other, w));
      expect((await options(p, w)).workspaceMethods).toBeNull();
    });
    expect(reads).toEqual([]);
    expect(await provisioningReads(async () => urls.push(await statusUrl(p, w)))).toEqual([
      w.tenantId,
    ]);
    const [asOther, asFounder] = urls as [URL, URL];
    const na = northAmerica();
    await refused(na, asOther, w, other.userId);
    await getsIn(na, asFounder, w, ['email-code', 'google']);
    // In the EU the same workspace says itself what it accepts.
    deploy('eu');
    const home = await workspace(p.userId, p.email, 'eu', ['signin.sso'], p.auth);
    await companySignin(home);
    expect((await options(p, home)).workspaceMethods).toEqual(['email-code', 'sso']);
  });

  it('control: a workspace of the EU is read, refused early and gets no `signup`, as before', async () => {
    const p = await googlePerson();
    const w = await workspace(p.userId, p.email, 'eu', OWN_POLICY, p.auth);
    await policyRow(w.tenantId, { methods: ['passkey', 'email-code'] });
    const reads = await tenantReads(async () => {
      const res = await onPlatform(p).call('tenants.handoff', { tenantId: w.tenantId });
      expect(res.status).toBe(403);
      expect((await options(p, w)).workspaceMethods).toEqual(['email-code']);
      expect([...(await statusUrl(p, w)).searchParams.keys()]).toEqual(['token']);
    });
    expect(new Set(reads)).toEqual(new Set([w.tenantId]));
    // Once each, and `signup.status` once more: whether provisioning is finished (T12D-F5).
    expect(reads).toHaveLength(4);
  });
});

describe('the founder reaches the workspace the signup just made', () => {
  it.each([
    ['google', googlePerson],
    ['passkey', passkeyPerson],
  ] as const)('signed in with %s', async (method, signIn) => {
    const p = await signIn();
    const w = await workspace(p.userId, p.email, 'na', ['signin.policy'], p.auth);
    const url = await statusUrl(p, w);
    await getsIn(northAmerica(), url, w, ['email-code', method]);
  });

  it('`signin.methods` only, Google deployed in the EU and not there: the founder, no other member', async () => {
    const p = await googlePerson();
    const w = await workspace(p.userId, p.email, 'na', ['signin.methods'], p.auth);
    const other = await googlePerson();
    await join(w, other.userId, other.auth);
    const asFounder = await statusUrl(p, w);
    const asOther = await memberUrl(other, w);
    const na = northAmerica();
    await refused(na, asOther, w, other.userId);
    await getsIn(na, asFounder, w, ['email-code', 'google']);
  });

  it('a stored policy whose feature was taken away still holds (J-3): refused, as in the EU', async () => {
    const without = (tenantId: string) =>
      sql(
        `update platform.tenant_overrides set features = features || '{"signin.policy": false}'
          where tenant_id = $1::uuid`,
        [tenantId],
      );
    const make = async (region: Region) => {
      const p = await googlePerson();
      const w = await workspace(p.userId, p.email, region, ['signin.policy'], p.auth);
      await policyRow(w.tenantId, { methods: ['passkey'] });
      return { p, w };
    };
    const eu = await make('eu');
    await without(eu.w.tenantId);
    const inEu = await statusUrl(eu.p, eu.w);
    await refused(testApp({ auth: eu.p.auth }), inEu, eu.w);

    const na = await make('na');
    const inNa = await statusUrl(na.p, na.w);
    await without(na.w.tenantId);
    await refused(northAmerica(), inNa, na.w);
  });
});

describe('from the EU, a founder the workspace of another region let go (T12D-F5)', () => {
  /** `signup.status` twice, the second time after an interrupted run may be resumed. */
  async function polled(p: Person, w: Workspace) {
    const ask = async () =>
      (await onPlatform(p).call('signup.status', { signupId: w.signupId })).data as {
        status: string;
        handoffUrl: string | null;
      };
    const first = await ask();
    const real = Date.now.bind(Date);
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => real() + RESUME_AFTER_MS + 1000);
    const second = await ask();
    clock.mockRestore();
    return [first, second] as const;
  }

  it.each(['na', 'ca'] as const)('%s: removed, they stay out', async (region) => {
    const p = await googlePerson();
    const w = await workspace(p.userId, p.email, region, OWN_POLICY, p.auth);
    await sql('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
      w.tenantId,
      p.userId,
    ]);
    const reads = await provisioningReads(async () => {
      const waiting = { status: 'paid', host: null, handoffUrl: null };
      expect(await polled(p, w)).toEqual([waiting, waiting]);
    });
    // Once for each question: finished, so nothing is resumed.
    expect(reads).toEqual([w.tenantId, w.tenantId]);
    expect(await isMember(w.tenantId, p.userId, p.auth)).toBe(false);
    expect(await getUserRoleIds(getTenantDb(w.tenantId, 'admin'), p.userId)).toEqual([]);
  });

  it('whose hostname names no workspace any more: they wait, and nothing is opened', async () => {
    const p = await googlePerson();
    const w = await workspace(p.userId, p.email, 'na', OWN_POLICY, p.auth);
    await sql('delete from platform.tenant_domains where tenant_id = $1::uuid', [w.tenantId]);
    const reads = await tenantReads(async () => {
      const waiting = { status: 'paid', host: null, handoffUrl: null };
      expect(await polled(p, w)).toEqual([waiting, waiting]);
    });
    expect(reads).toEqual([]);
  });

  it.each(['na', 'ca'] as const)('%s: without a role, they are handed over', async (region) => {
    const p = await googlePerson();
    // `provisionForTest` gives the founder no role: what a demoted founder holds.
    const w = await workspace(p.userId, p.email, region, OWN_POLICY, p.auth);
    const reads = await provisioningReads(async () => {
      for (const answer of await polled(p, w)) {
        expect(answer.status).toBe('provisioned');
        expect(new URL(String(answer.handoffUrl)).searchParams.get('signup')).toBe(w.signupId);
      }
    });
    expect(reads).toEqual([w.tenantId, w.tenantId]);
    expect(await getUserRoleIds(getTenantDb(w.tenantId, 'admin'), p.userId)).toEqual([]);
  });
});

describe('the founder’s rule at the redeem, one condition missing', () => {
  const auth = () => createAuth({ sendCode: async () => {} });
  const GOOGLE = ['google'];

  /** A founder with a verified address and the workspace of their signup in `region`. */
  async function founded(region: Region = 'na', keys = ['signin.policy']) {
    const email = `${unique('rh-founder')}@example.test`;
    const userId = await localPerson(email, true, auth());
    return { email, ...(await workspace(userId, email, region, keys)) };
  }

  /** A hand-off of `userId` into `w` that carries `methods`, followed by `query`. */
  async function url(w: Workspace, query: string, methods = GOOGLE, userId = w.userId, age = 0) {
    const ticket = await platformApi().signin_handoff_create(userId, w.tenantId, {
      methods,
      authenticatedAt: new Date(Date.now() - age),
      remember: false,
    });
    return new URL(`https://${w.host}/api/handoff/redeem?token=${ticket.token}${query}`);
  }

  it('control: with every condition met the founder gets in', async () => {
    const w = await founded();
    await getsIn(northAmerica(), await url(w, `&signup=${w.signupId}`), w, [
      'email-code',
      'google',
    ]);
  });

  it('another user with the founder’s signup id', async () => {
    const w = await founded();
    const other = await localPerson(`${unique('rh-other')}@example.test`, true, auth());
    await join(w, other, auth());
    await refused(northAmerica(), await url(w, `&signup=${w.signupId}`, GOOGLE, other), w, other);
  });

  it('a tenant that is not that signup’s, though the same person founded both', async () => {
    const first = await founded();
    const second = await workspace(first.userId, first.email, 'na', ['signin.policy']);
    const na = northAmerica();
    await refused(na, await url(second, `&signup=${first.signupId}`), second);
    await getsIn(na, await url(second, `&signup=${second.signupId}`), second, [
      'email-code',
      'google',
    ]);
  });

  it('a stored policy in force (version 1), though it accepts the emailed code', async () => {
    const w = await founded();
    await policyRow(w.tenantId, { methods: ['email-code'] });
    await refused(northAmerica(), await url(w, `&signup=${w.signupId}`), w);
  });

  it('an address that is not verified', async () => {
    const w = await founded();
    await sql('update auth."user" set email_verified = false where id = $1::uuid', [w.userId]);
    await refused(northAmerica(), await url(w, `&signup=${w.signupId}`), w);
  });

  it('a founder who was removed and only invited again: as any invited person', async () => {
    const w = await founded();
    await sql('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
      w.tenantId,
      w.userId,
    ]);
    await sql(
      `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
       values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '1 day', $4::uuid)`,
      [newId(), w.tenantId, w.email, w.userId],
    );
    const na = northAmerica();
    await refused(na, await url(w, `&signup=${w.signupId}`), w);
    // What the policy accepts lets them in to the invitation, with or without the parameter.
    const res = await follow(na, await url(w, `&signup=${w.signupId}`, ['email-code']));
    expect(res.status).toBe(302);
    expect(await sessionsOn(w.userId, w.tenantId)).toEqual([['email-code']]);
    expect(await isMember(w.tenantId, w.userId)).toBe(false);
  });

  it('a password session', async () => {
    const w = await founded();
    await refused(northAmerica(), await url(w, `&signup=${w.signupId}`, ['password']), w);
  });

  it('a sign-in older than the workspace’s limits', async () => {
    const w = await founded();
    const day = 24 * 3600_000;
    await refused(northAmerica(), await url(w, `&signup=${w.signupId}`, GOOGLE, w.userId, day), w);
  });

  it('a company sign-in in the hand-off: it is for one workspace and is never handed over', async () => {
    const w = await founded('na', ['signin.sso']);
    await companySignin(w);
    const na = northAmerica();
    for (const methods of [['sso'], ['google', 'sso'], ['email-code', 'sso']]) {
      await refused(na, await url(w, `&signup=${w.signupId}`, methods), w);
    }
  });

  it.each(['na', 'eu'] as const)(
    '%s: a founder of whom the stored policy requires company sign-on, whatever they carry; the break-glass member gets in',
    async (region) => {
      const w = await founded(region, ['signin.policy', 'signin.sso']);
      const glass = await localPerson(`${unique('rh-glass')}@example.test`, true, auth());
      await join(w, glass, auth());
      await companySignin(w);
      await policyRow(w.tenantId, { methods: ['email-code'] });
      await withConn('migrator', region === 'na' ? 'tenant:na1' : 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [w.tenantId]);
        await c.query(
          `insert into tenant.sso_domains (tenant_id, domain, token, verified_at)
           values ($1::uuid, 'example.test', 'token', now())`,
          [w.tenantId],
        );
        await c.query(
          `update tenant.signin_policy set sso_required = true, break_glass_user_id = $2::uuid
            where tenant_id = $1::uuid`,
          [w.tenantId, glass],
        );
        await c.query('commit');
      });
      const app = region === 'na' ? northAmerica() : testApp({ auth: auth() });
      for (const methods of [['email-code'], GOOGLE]) {
        await refused(app, await url(w, `&signup=${w.signupId}`, methods), w);
      }
      const inside = await follow(app, await url(w, '', ['email-code'], glass));
      expect(inside.status).toBe(302);
      expect(await sessionsOn(glass, w.tenantId)).toEqual([['email-code']]);
    },
  );

  it('a missing, malformed, repeated or unknown `signup`', async () => {
    const w = await founded();
    const id = w.signupId;
    const na = northAmerica();
    for (const query of [
      '',
      '&signup=',
      '&signup=x',
      `&signup=${id}x`,
      `&signup=${id},${id}`,
      `&signup=%20${id}`,
      `&signup=${id}&signup=${id}`,
      `&signup=${id}&signup=`,
      `&signup=${newId()}`,
    ]) {
      await refused(na, await url(w, query), w);
    }
  });

  it('the same URL in the EU: the parameter is ignored', async () => {
    const w = await founded('eu');
    const app = testApp({ auth: auth() });
    vi.stubEnv('SIGNIN_METHODS', 'totp');
    for (const region of ['', 'eu']) {
      vi.stubEnv('APP_REGION', region);
      await refused(app, await url(w, `&signup=${w.signupId}`), w);
    }
  });
});
