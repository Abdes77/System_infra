// A kept sign-in rule that relies on company sign-on (J-3): while the policy requires it, or names
// no other method, the saved connection goes on serving without the key `signin.sso`, with every
// check that guards it (the daily look at the domains, the directory's tokens, the network list);
// its editor is locked, and what only takes a way in away stays open. Nothing of it is served where
// no rule relies on it. And no billing state cuts a session such a rule asked for.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { isMember } from '../../src/auth/index.ts';
import { forgetSigninPolicy } from '../../src/auth/signin-policy.ts';
import { ssoDomainsRecheckRun } from '../../src/jobs/sso-domains-recheck.ts';
import { forgetNetworkPolicy } from '../../src/network-policy.ts';
import { type SsoConnection, saveSsoConnection } from '../../src/sso/connections.ts';
import { setSsoTxtResolverForTests } from '../../src/sso/domains.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { randomNetwork, setNetworkPolicy } from '../network/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { seedPlan, unique } from '../request-path/support.ts';
import {
  authorizeOidc,
  getFrom,
  IDP,
  location,
  noCallbackYet,
  oidcCallbackOf,
  type Provider,
  registerClient,
  rows,
  sessionCookie,
  sql,
  startOidc,
  startProvider,
  userOf,
  verifyDomain,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const KEYS = ['signin.sso', 'signin.scim', 'signin.policy', 'signin.methods'];
const CLIENT = { clientId: 'client-j3', clientSecret: 'the-client-secret' };
const DOMAIN = `${unique('kept')}.test`;
const app = testApp();
let provider: Provider;
let w: Workspace;
let acme: SsoConnection;

const allKeys = (on: boolean) => Object.fromEntries(KEYS.map((key) => [key, on]));

/** Stores the policy row, as saved while the plan held the keys. */
async function store(rule: { methods?: string[]; required?: boolean } | null): Promise<void> {
  await rows(w, 'delete from tenant.signin_policy where tenant_id = $1::uuid');
  if (rule) {
    await rows(
      w,
      `insert into tenant.signin_policy (tenant_id, methods, second_factor, idle_minutes,
         remember_idle_days, absolute_hours, sso_required)
       values ($1::uuid, $2::text[], 'optional', 60, 1, 48, $3)`,
      [rule.methods ?? ['email-code'], rule.required ?? false],
    );
  }
  forgetSigninPolicy(w.tenantId);
}
const REQUIRED = { required: true };

/** The whole way for a person of the verified domain: start, provider, callback. */
async function signIn(email = `${unique('p')}@${DOMAIN}`) {
  const person = { provider: 'oidc:acme', sub: unique('sub'), email, emailVerified: true };
  await provider.askJson('POST', `${IDP}/control/next`, person);
  const { url, cookie } = await startOidc(app, w, acme);
  const res = await getFrom(app, w.host, await authorizeOidc(provider, url), { cookie });
  return { email, res };
}
const startStatus = async () =>
  (await getFrom(app, w.host, `/api/sso/start?connection=${acme.id}`)).status;
const call = (path: string, input?: unknown, who = w.members.admin.session) =>
  testApp().as(who, w.host).call(path, input);

/** Loosens the stored rule; its methods afterwards. */
const loosen = async (drop: string[]) => {
  const { data } = (await call('signin.policyGet')) as { data: { version: number } };
  const res = await call('signin.policyLoosen', { version: data.version, drop });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const [row] = await rows<{ methods: string[] }>(
    w,
    'select methods from tenant.signin_policy where tenant_id = $1::uuid',
  );
  return row?.methods;
};

beforeAll(async () => {
  provider = await startProvider();
  setEgressForTests(provider.egress);
  w = await crmWorkspace(await seedPlan(['core', 'builder', ...KEYS]));
  await provider.askJson('POST', `${IDP}/control/oidc-client`, {
    issuer: 'acme',
    ...CLIENT,
    redirectUris: [noCallbackYet(w.host)],
  });
  await verifyDomain(w, DOMAIN);
  acme = await saveSsoConnection(
    getTenantDb(w.tenantId),
    { userId: null, staffId: null, requestId: 'saved-rule-test' },
    {
      protocol: 'oidc',
      name: 'Acme ID',
      status: 'active',
      jit: true,
      oidc: { issuer: `${IDP}/oidc/acme`, ...CLIENT },
    },
    (ids) => [...ids],
  );
  await registerClient(provider, CLIENT, [oidcCallbackOf(w.host, acme)]);
}, 180_000);

beforeEach(async () => {
  await overrideFeatures(w.tenantId, allKeys(false));
});

afterAll(async () => {
  setEgressForTests(null);
  setSsoTxtResolverForTests(null);
  await provider.close();
}, 30_000);

describe('the routes without the key signin.sso', () => {
  it('start and callback serve a connection the rule requires, or names as the only method', async () => {
    for (const rule of [REQUIRED, { methods: ['sso'] }]) {
      await store(rule);
      const { email, res } = await signIn();
      expect([res.status, location(res)], JSON.stringify(rule)).toEqual([302, '/']);
      const user = await userOf(email);
      expect(await isMember(w.tenantId, user?.id ?? '')).toBe(true);
      expect((await call('me.get', undefined, { cookie: sessionCookie(res) })).status).toBe(200);
      const options = (await (await getFrom(app, w.host, '/api/signin/options')).json()) as {
        sso: unknown[];
      };
      expect(options.sso).toHaveLength(1);
    }
  });

  it('are 404 where no rule relies on it: no row, one method of several, the connection off', async () => {
    for (const rule of [null, { methods: ['email-code', 'sso'] }]) {
      await store(rule);
      expect(await startStatus(), JSON.stringify(rule)).toBe(404);
    }
    await store(REQUIRED);
    const status = (to: string) =>
      rows(w, 'update tenant.sso_connections set status = $2 where tenant_id = $1::uuid', [to]);
    await status('disabled');
    try {
      expect(await startStatus()).toBe(404);
    } finally {
      await status('active');
    }
  });

  it('keep the network list', async () => {
    await store(REQUIRED);
    const net = randomNetwork();
    const { url, cookie } = await startOidc(app, w, acme);
    const back = await authorizeOidc(provider, url);
    await setNetworkPolicy(w.tenantId, [net.range]);
    try {
      const res = await getFrom(app, w.host, back, { cookie, 'x-forwarded-for': net.outside });
      expect(res.status).toBe(403);
    } finally {
      await rows(w, 'delete from tenant.network_policy where tenant_id = $1::uuid');
      forgetNetworkPolicy(w.tenantId);
    }
  });
});

describe('what guards the connection goes on without the keys', () => {
  it('a kept token of the directory still stops people from joining by themselves', async () => {
    await store(REQUIRED);
    await rows(
      w,
      `insert into tenant.scim_tokens (tenant_id, id, name, token_hash)
       values ($1::uuid, $2::uuid, 'Directory', $3)`,
      [newId(), unique('hash')],
    );
    try {
      const { email, res } = await signIn();
      expect(location(res)).toBe('/login?error=sso_not_member');
      const user = await userOf(email);
      expect(user ? await isMember(w.tenantId, user.id) : false).toBe(false);
    } finally {
      await rows(w, 'delete from tenant.scim_tokens where tenant_id = $1::uuid');
    }
  });

  it('the daily look at the domains goes on while the rule relies on them, and only then', async () => {
    const asked: string[] = [];
    setSsoTxtResolverForTests(async (name) => {
      asked.push(name);
      return [];
    });
    const db = getTenantDb(w.tenantId);
    const run = () =>
      ssoDomainsRecheckRun({
        job: 'sso.domains.recheck',
        tenantId: w.tenantId,
        attempt: 1,
        lastAttempt: false,
        signal: new AbortController().signal,
        db,
        actor: { userId: null, staffId: null, requestId: 'saved-rule-test' },
        idempotencyKey: newId(),
        commit: (change) => commitChange(db, change),
      });
    await store({ methods: ['email-code', 'sso'] });
    await run();
    expect(asked).toEqual([]);
    await store(REQUIRED);
    await run();
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain(DOMAIN);
  });
});

describe('loosening a rule that relied on company sign-on', () => {
  const offered = async () =>
    (await (await getFrom(app, w.host, '/api/signin/options')).json()) as {
      methods: string[];
      sso: unknown[];
    };

  it('without the key, the connection goes with it: the emailed code comes instead, so nobody is left outside', async () => {
    vi.stubEnv('SIGNIN_METHODS', 'passkey,totp');
    try {
      await store({ methods: ['sso', 'passkey'], required: true });
      const { email, res } = await signIn();
      const session = { cookie: sessionCookie(res) };
      expect((await call('me.get', undefined, session)).status).toBe(200);
      expect((await offered()).methods).not.toContain('email-code');
      expect(await loosen(['ssoRequired'])).toEqual(['sso', 'passkey', 'email-code']);
      const now = await offered();
      expect(now.sso).toEqual([]);
      expect(now.methods).toContain('email-code');
      // The sign-on session goes at once, not when a kept copy of the rule runs out; the person comes
      // in by the code.
      expect((await call('me.get', undefined, session)).status).toBe(401);
      expect((await call('me.get', undefined, await signInAs(email, w.host))).status).toBe(200);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('adds nothing where company sign-on stays, or let nobody in before', async () => {
    const rule = { methods: ['sso', 'passkey'], required: true };
    await store(rule);
    await overrideFeatures(w.tenantId, { ...allKeys(false), 'signin.sso': true });
    expect(await loosen(['ssoRequired'])).toEqual(rule.methods);
    await overrideFeatures(w.tenantId, allKeys(false));
    await store(rule);
    const status = (to: string) =>
      rows(w, 'update tenant.sso_connections set status = $2 where tenant_id = $1::uuid', [to]);
    await status('disabled');
    try {
      expect(await loosen(['ssoRequired'])).toEqual(rule.methods);
    } finally {
      await status('active');
    }
  });
});

describe('the procedures without the keys', () => {
  it('a rule with company sign-on as one method of several is not saved without signin.sso', async () => {
    await overrideFeatures(w.tenantId, { ...allKeys(false), 'signin.policy': true });
    await store(REQUIRED);
    const { data } = (await call('signin.policyGet')) as {
      data: { version: number; policy: object };
    };
    const set = (methods: string[]) =>
      call('signin.policySet', {
        version: data.version,
        policy: { ...data.policy, methods, ssoRequired: false },
        dryRun: true,
      });
    expect(await set(['email-code', 'sso'])).toMatchObject({
      status: 422,
      data: { data: { issues: [{ path: 'policy.methods', code: 'method_unavailable' }] } },
    });
    expect((await set(['email-code'])).status).toBe(200);
  });

  it('read, check and remove what is kept; saving a connection and adding a domain stay locked', async () => {
    await store(REQUIRED);
    const listed = await call('signin.ssoList');
    expect(listed.status, JSON.stringify(listed.data)).toBe(200);
    expect(listed.data).toMatchObject({
      editable: false,
      connections: [{ id: acme.id }],
      domains: [{ domain: DOMAIN }],
    });
    expect((await call('signin.domainCheck', { domain: DOMAIN })).status).toBe(200);
    const save = { protocol: 'oidc', name: 'Other', status: 'draft' };
    expect((await call('signin.ssoSave', save)).status).toBe(404);
    expect((await call('signin.domainAdd', { domain: `${unique('new')}.test` })).status).toBe(404);

    const spare = await rows<{ id: string }>(
      w,
      `insert into tenant.sso_connections (tenant_id, id, protocol, name, status, oidc_issuer, oidc_client_id)
       values ($1::uuid, $2::uuid, 'oidc', 'Spare', 'draft', 'https://idp.test', 'spare')
       returning id::text`,
      [newId()],
    );
    expect((await call('signin.ssoRemove', { id: spare[0]?.id })).status).toBe(200);
    const extra = `${unique('extra')}.test`;
    await verifyDomain(w, extra);
    expect((await call('signin.domainRemove', { domain: extra })).status).toBe(200);
  });

  it('are NOT_FOUND where nothing is kept', async () => {
    const none = await crmWorkspace(await seedPlan(['core']));
    const at = testApp().as(none.members.admin.session, none.host);
    for (const [path, input] of [
      ['signin.ssoList', undefined],
      ['signin.ssoRemove', { id: newId() }],
      ['signin.domainRemove', { domain: DOMAIN }],
    ] as const) {
      expect((await at.call(path, input)).status, path).toBe(404);
    }
  });
});

describe('a billing state that switches the keys off', () => {
  const billing = (trial: string | null, overdueDays: number | null) =>
    sql(
      `insert into platform.tenant_billing
         (tenant_id, past_due_since, trial_ends_at, trial_offer_id, updated_at)
       values ($1::uuid, now() - make_interval(days => $2::int),
               case when $3::uuid is null then null else now() + interval '10 days' end,
               $3::uuid, now())
       on conflict (tenant_id) do update
         set past_due_since = excluded.past_due_since, trial_ends_at = excluded.trial_ends_at,
             trial_offer_id = excluded.trial_offer_id, updated_at = now()`,
      [w.tenantId, overdueDays, trial],
    );

  it('a session of company sign-on works on in a trial and in a read-only workspace', async () => {
    await overrideFeatures(w.tenantId, allKeys(true));
    await store(REQUIRED);
    const { res } = await signIn();
    const session = { cookie: sessionCookie(res) };
    const me = async () => (await call('me.get', undefined, session)).status;
    expect(await me()).toBe(200);
    const [offer, policy] = [newId(), unique('kept-ro')];
    await sql(
      `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required,
         features_off, limits, created_by)
       values ($1::uuid, 'campaign', $2, 'standard', 14, false, $3, '{}'::jsonb, $4::uuid)`,
      [offer, unique('kept'), KEYS, newId()],
    );
    await sql(
      `insert into platform.billing_policy (key, name, readonly_features) values ($1, $1, $2)`,
      [policy, ['builder']],
    );
    const readOnly = (key: string | null) =>
      sql('update platform.tenant_overrides set billing_policy = $2 where tenant_id = $1::uuid', [
        w.tenantId,
        key,
      ]);
    try {
      await billing(offer, null);
      expect(await me()).toBe(200);
      await billing(null, 15);
      await readOnly(policy);
      expect(await me()).toBe(200);
      // The plan holds the key all along: loosening the rule leaves the connection serving, so it
      // brings in no other way.
      await store({ methods: ['sso', 'passkey'], required: true });
      expect(await loosen(['ssoRequired'])).toEqual(['sso', 'passkey']);
      expect(await me()).toBe(200);
      await store(REQUIRED);
      // Nobody new gets a seat then; whoever is a member signs in.
      await readOnly(null);
      await billing(null, null);
      // The plan itself loses the key: the rule relies on company sign-on, so the session stays.
      await overrideFeatures(w.tenantId, allKeys(false));
      expect(await me()).toBe(200);
      // One method of several: it leaves with the key, as before.
      await store({ methods: ['email-code', 'sso'] });
      expect(await me()).toBe(401);
    } finally {
      await readOnly(null);
      await billing(null, null);
      await sql('delete from platform.billing_policy where key = $1', [policy]);
      await sql('delete from platform.trial_offers where id = $1::uuid', [offer]);
    }
  });

  it("a passkey session of a kept rule works on without signin.methods, others of the deployment's do not", async () => {
    await store({ methods: ['passkey', 'email-code'] });
    const { session, userId } = w.members.sales;
    const as = (methods: string[]) =>
      sql('update auth.session set methods = $2::text[] where user_id = $1::uuid', [
        userId,
        methods,
      ]);
    vi.stubEnv('SIGNIN_METHODS', 'password,passkey,totp');
    try {
      for (const [methods, status] of [
        [['passkey'], 200],
        [['password'], 401],
      ] as const) {
        await as([...methods]);
        expect((await call('me.get', undefined, session)).status, methods[0]).toBe(status);
      }
      vi.stubEnv('SIGNIN_METHODS', 'password');
      await as(['passkey']);
      expect((await call('me.get', undefined, session)).status).toBe(401);
    } finally {
      vi.unstubAllEnvs();
      await as(['email-code']);
    }
  });
});
