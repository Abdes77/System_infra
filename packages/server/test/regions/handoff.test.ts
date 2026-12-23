// The hand-off into a workspace of another region (docs/design/part-31.md 2.18, Q31.43;
// docs/contracts/tenancy.md §6.3). In the EU, `tenants.handoff`, `signup.status` and the sign-in
// options route answer for a North American workspace without opening its database (`getTenantDb`
// of `@erp/db` is counted, not replaced); in the North American deployment the workspace's own
// policy decides, and only the founder, named by `signup=<id>`, is judged once more. Deployments
// are played by `APP_REGION` and `SIGNIN_METHODS`; the tenants (this file's own) get their region
// by hand, their rows still lie in `main`. Google is the stand-in of tools/idp-mock.
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startIdpMock } from '../../../../tools/idp-mock/server.mjs';

const probe = vi.hoisted(() => ({ tenantReads: [] as string[] }));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    getTenantDb: (...args: Parameters<typeof real.getTenantDb>) => {
      probe.tenantReads.push(args[0]);
      return real.getTenantDb(...args);
    },
  };
});

const { getTenantDb, platformApi } = await import('@erp/db');
const { getUserRoleIds } = await import('@erp/permissions/server');
const { addOrganizationMember, createAuth, isMember } = await import('../../src/auth/index.ts');
const { RESUME_AFTER_MS } = await import('../../src/provision.ts');
const { testApp } = await import('../../src/testing.ts');
const { features, passkeySetup, policyRow } = await import('../auth/passkey-support.ts');
const { appHost, Jar, localPerson, socialSetup } = await import('../auth/social-support.ts');
const { cookieOf, sql, unique } = await import('../auth/support.ts');
const { ensureStandardPlan, provisionForTest } = await import('../billing/support.ts');
const { handoffUsed } = await import('../workspace/support.ts');

type Auth = ReturnType<typeof createAuth>;
type Region = 'eu' | 'na' | 'ca';
/** The features that make a workspace's sign-in policy lie in its own database. */
const OWN_POLICY = ['signin.methods', 'signin.policy'];

let mock: Awaited<ReturnType<typeof startIdpMock>>;
const tenants: string[] = [];

beforeAll(async () => {
  mock = await startIdpMock({ port: 0 });
  await ensureStandardPlan();
});

afterAll(async () => {
  await mock.close();
  for (const tenantId of tenants) await purgeTenant(tenantId);
});

beforeEach(async () => {
  await fetch(`${mock.url}/control/reset`, { method: 'POST' });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

/** The North American deployment from here on, with these sign-in methods; its app. */
function northAmerica(methods = 'totp') {
  vi.stubEnv('APP_REGION', 'na');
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
  await platformApi().signup_mark_paid(signup.id);
  const tenantId = await provisionForTest(signup.id, auth);
  tenants.push(tenantId);
  await sql('update platform.tenants set region = $2 where id = $1::uuid', [tenantId, region]);
  if (keys.length > 0) await features(tenantId, keys);
  const [row] = await sql(
    `select hostname from platform.tenant_domains where tenant_id = $1::uuid and kind = 'subdomain'`,
    [tenantId],
  );
  return { signupId: signup.id, tenantId, host: String(row?.hostname), userId };
}
type Workspace = Awaited<ReturnType<typeof workspace>>;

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
  await fn();
  return [...probe.tenantReads];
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
    '%s: the three places answer without opening its database, and its own side refuses',
    async (region) => {
      const founder = await googlePerson();
      const w = await workspace(founder.userId, founder.email, region, OWN_POLICY, founder.auth);
      await policyRow(w.tenantId, { methods: ['passkey'] });
      const member = await googlePerson();
      await addOrganizationMember(w.tenantId, member.userId, member.auth);

      const urls: URL[] = [];
      const reads = await tenantReads(async () => {
        urls.push(await memberUrl(member, w), await statusUrl(founder, w));
        expect(await options(member, w)).toMatchObject({
          workspace: { tenantId: w.tenantId, host: w.host },
          workspaceMethods: null,
        });
      });
      expect(reads).toEqual([]);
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

  it('without `signin.policy` its features say it all: the early refusal and the list stay', async () => {
    const p = await googlePerson();
    const w = await workspace(p.userId, p.email, 'na', [], p.auth);
    const reads = await tenantReads(async () => {
      const res = await onPlatform(p).call('tenants.handoff', { tenantId: w.tenantId });
      expect(res.status).toBe(403);
      expect(JSON.stringify(res.data)).toContain('SIGNIN_REQUIRED');
      expect((await options(p, w)).workspaceMethods).toEqual(['email-code']);
      expect((await statusUrl(p, w)).searchParams.get('signup')).toBe(w.signupId);
    });
    expect(reads).toEqual([]);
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
    await addOrganizationMember(w.tenantId, other.userId, other.auth);
    const asFounder = await statusUrl(p, w);
    const asOther = await memberUrl(other, w);
    const na = northAmerica();
    await refused(na, asOther, w, other.userId);
    await getsIn(na, asFounder, w, ['email-code', 'google']);
  });

  it('a stored policy whose feature was taken away: the same answer as in the EU', async () => {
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
    await getsIn(testApp({ auth: eu.p.auth }), inEu, eu.w, ['email-code', 'google']);

    const na = await make('na');
    const inNa = await statusUrl(na.p, na.w);
    await without(na.w.tenantId);
    await getsIn(northAmerica(), inNa, na.w, ['email-code', 'google']);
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
    const reads = await tenantReads(async () => {
      const waiting = { status: 'paid', host: null, handoffUrl: null };
      expect(await polled(p, w)).toEqual([waiting, waiting]);
    });
    expect(reads).toEqual([]);
    expect(await isMember(w.tenantId, p.userId, p.auth)).toBe(false);
    expect(await getUserRoleIds(getTenantDb(w.tenantId), p.userId)).toEqual([]);
  });

  it.each(['na', 'ca'] as const)('%s: without a role, they are handed over', async (region) => {
    const p = await googlePerson();
    // `provisionForTest` gives the founder no role: what a demoted founder holds.
    const w = await workspace(p.userId, p.email, region, OWN_POLICY, p.auth);
    const reads = await tenantReads(async () => {
      for (const answer of await polled(p, w)) {
        expect(answer.status).toBe('provisioned');
        expect(new URL(String(answer.handoffUrl)).searchParams.get('signup')).toBe(w.signupId);
      }
    });
    expect(reads).toEqual([]);
    expect(await getUserRoleIds(getTenantDb(w.tenantId), p.userId)).toEqual([]);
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
    await addOrganizationMember(w.tenantId, other, auth());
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

  it('a password session', async () => {
    const w = await founded();
    await refused(northAmerica(), await url(w, `&signup=${w.signupId}`, ['password']), w);
  });

  it('a sign-in older than the workspace’s limits', async () => {
    const w = await founded();
    const day = 24 * 3600_000;
    await refused(northAmerica(), await url(w, `&signup=${w.signupId}`, GOOGLE, w.userId, day), w);
  });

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
