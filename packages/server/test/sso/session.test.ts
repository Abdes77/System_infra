// T12ES07a: the session and the membership of a single sign-on (docs/design/part-12.md 2.19 and
// 2.20; docs/contracts/tenancy.md §6.1, §6.9), called directly, without a protocol:
// `createSsoSession` with the session hook, the second factor, no hand-off; `ensureMembership` and
// `scimTokensActive`.
import { getTenantDb, platformApi, setTenantWorkLimit, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  setTenantWorkWaitMs,
  type TestTenant,
  withConn,
} from '@erp/db/testing';
import { getUserRoleIds, setUserRoles } from '@erp/permissions/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { samlTestCredentials } from '../../../../tools/idp-mock/saml.mjs';
import {
  type AuthDeps,
  addOrganizationMember,
  authRouter,
  createAuth,
  createHandoffSession,
  createSsoSession,
  effectivePolicy,
  findOrCreateUser,
  getSession,
  handoffRefusal,
  isMember,
  policyOf,
  satisfies,
} from '../../src/auth/index.ts';
import { depsOf, instanceOf } from '../../src/auth/instance.ts';
import { type SsoConnection, saveSsoConnection } from '../../src/sso/connections.ts';
import { findOrCreatePerson } from '../../src/sso/identity.ts';
import { ensureMembership, scimTokensActive } from '../../src/sso/membership.ts';
import { post, sql, unique } from '../auth/support.ts';
import { removalAudit, revokedOf, seedLink } from '../portal/link-rows.ts';
import { crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const SSO = 'signin.sso';
const actor = { userId: null, staffId: null, requestId: 'sso-session-test' };
type Owner = Pick<TestTenant, 'tenantId'>;

const rows = (owner: Owner, text: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [owner.tenantId]);
    const found = await c.query(text, params);
    await c.query('commit');
    return found;
  });

/** An active connection of the tenant; `over` sets who it lets in. */
const connect = (
  owner: Owner,
  over: { jit?: boolean; defaultRoleIds?: string[] } = {},
): Promise<SsoConnection> =>
  saveSsoConnection(
    getTenantDb(owner.tenantId),
    actor,
    {
      protocol: 'saml',
      name: 'Acme SAML',
      status: 'active',
      saml: {
        entityId: `urn:${unique('idp')}`,
        ssoUrl: 'https://idp.test/saml',
        certificates: [samlTestCredentials().certificate],
      },
      ...over,
    },
    (ids) => [...ids],
  );
const change = (owner: Owner, c: SsoConnection, over: { status?: 'disabled'; name?: string }) =>
  saveSsoConnection(
    getTenantDb(owner.tenantId),
    actor,
    { id: c.id, version: c.version, protocol: 'saml', name: c.name, status: c.status, ...over },
    (ids) => [...ids],
  );

const instance = (features = [SSO], deps: AuthDeps = {}) =>
  createAuth({ tenantFeatures: async () => features, ...deps });
const person = () => findOrCreateUser(`${unique('sso')}@example.test`);
const sessionsOf = (userId: string) =>
  sql(
    `select tenant_id::text, host, methods, remember, pending, handoff_id::text, support_staff_id,
            authenticated_at, idle_seconds, absolute_expires_at
       from auth.session where user_id = $1::uuid`,
    [userId],
  );
const requestOf = (host: string, setCookie: string) =>
  new Request(`https://${host}/`, { headers: { cookie: setCookie.split(';')[0] ?? '' } });
const refused = (code: string) => expect.objectContaining({ name: 'SsoRefused', code });
const hookRefused = (code: string) =>
  expect.objectContaining({ body: expect.objectContaining({ code }) });

/**
 * Takes the one place the tenant's cap on database work leaves (tenancy.md §4.1), so its next
 * transaction fails with `TenantBusyError`; the answer gives the place back and lifts the cap.
 */
async function takeAllPlaces({ tenantId }: Owner): Promise<() => Promise<void>> {
  let release: () => void = () => {};
  const until = new Promise<void>((resolve) => {
    release = resolve;
  });
  setTenantWorkWaitMs(50);
  setTenantWorkLimit(tenantId, { max: 1, enforce: true });
  let held: Promise<void> = Promise.resolve();
  await new Promise<void>((begun) => {
    held = getTenantDb(tenantId).read(async () => {
      begun();
      await until;
    });
  });
  return async () => {
    release();
    await held;
    setTenantWorkLimit(tenantId, { max: 4, enforce: false });
    setTenantWorkWaitMs(null);
  };
}
const busy = expect.objectContaining({ name: 'TenantBusyError' });

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('createSsoSession', () => {
  let tenant: TestTenant;
  let connection: SsoConnection;
  beforeAll(async () => {
    tenant = await createTestTenant();
    connection = await connect(tenant);
  });

  it('makes a session {sso} of the tenant and host, signed in now, with a host-only cookie', async () => {
    const auth = instance();
    const userId = await person();
    const made = await createSsoSession(
      userId,
      tenant.tenantId,
      `${tenant.host.toUpperCase()}:443`,
      connection,
      auth,
    );
    const [row, ...more] = await sessionsOf(userId);
    expect(more).toEqual([]);
    expect(row).toMatchObject({
      tenant_id: tenant.tenantId,
      host: tenant.host,
      methods: ['sso'],
      remember: false,
      pending: null,
      handoff_id: null,
      support_staff_id: null,
    });
    const at = new Date(row?.authenticated_at as Date).getTime();
    expect(Math.abs(at - Date.now())).toBeLessThan(60_000);
    // The limits are the policy's.
    const { policy } = await policyOf(tenant.tenantId, depsOf(auth));
    expect(row?.idle_seconds).toBe(policy.idleSeconds);
    expect(new Date(row?.absolute_expires_at as Date).getTime()).toBe(
      at + policy.absoluteSeconds * 1000,
    );
    expect(made.setCookie).toContain('HttpOnly');
    expect(made.setCookie).not.toMatch(/domain=/i);
    expect(await getSession(requestOf(tenant.host, made.setCookie), auth)).toMatchObject({
      sessionId: made.sessionId,
      userId,
      tenantId: tenant.tenantId,
      methods: ['sso'],
      pending: null,
    });
  });

  it('is refused without a tenant (the platform address) or a host', async () => {
    const userId = await person();
    const none = null as unknown as string;
    for (const [tenantId, host] of [
      [none, 'app.erp.test'],
      [tenant.tenantId, none],
      [none, none],
    ] as const) {
      await expect(
        createSsoSession(userId, tenantId, host, connection, instance()),
      ).rejects.toEqual(hookRefused('method_not_allowed'));
    }
    expect(await sessionsOf(userId)).toEqual([]);
  });

  it('is refused where the tenant does not hold signin.sso or has no active connection', async () => {
    const userId = await person();
    await expect(
      createSsoSession(userId, tenant.tenantId, tenant.host, connection, instance([])),
    ).rejects.toEqual(hookRefused('method_not_allowed'));
    const bare = await createTestTenant();
    await expect(
      createSsoSession(userId, bare.tenantId, bare.host, connection, instance()),
    ).rejects.toEqual(hookRefused('method_not_allowed'));
    // A connection of another tenant, although this one has its own.
    await connect(bare);
    await expect(
      createSsoSession(userId, bare.tenantId, bare.host, connection, instance()),
    ).rejects.toEqual(refused('sso_connection_changed'));
    expect(await sessionsOf(userId)).toEqual([]);
  });

  it.each([
    ['switched off', { status: 'disabled' as const }],
    ['changed', { name: 'Another name' }],
  ])('leaves no session when the connection is %s while it is made', async (_n, over) => {
    const c = await connect(tenant);
    const userId = await person();
    // The hooks read the features before the row is written and again after it: the connection is
    // changed at the second read, so the hooks let the session through and the last look refuses it.
    // The tenant's other connection stays active all the time.
    let reads = 0;
    const auth = createAuth({
      tenantFeatures: async () => {
        reads += 1;
        if (reads === 2) {
          expect(await sessionsOf(userId)).toHaveLength(1);
          await change(tenant, c, over);
        }
        return [SSO];
      },
    });
    await expect(createSsoSession(userId, tenant.tenantId, tenant.host, c, auth)).rejects.toEqual(
      refused('sso_connection_changed'),
    );
    expect(reads).toBe(2);
    expect(await sessionsOf(userId)).toEqual([]);
  });

  it('leaves no session when the cap on database work refuses the look at the policy after it', async () => {
    const userId = await person();
    let reads = 0;
    let free = async () => {};
    const auth = createAuth({
      tenantFeatures: async () => {
        reads += 1;
        if (reads === 2) {
          expect(await sessionsOf(userId)).toHaveLength(1);
          free = await takeAllPlaces(tenant);
        }
        return [SSO];
      },
    });
    try {
      await expect(
        createSsoSession(userId, tenant.tenantId, tenant.host, connection, auth),
      ).rejects.toEqual(busy);
    } finally {
      await free();
    }
    expect(reads).toBe(2);
    expect(await sessionsOf(userId)).toEqual([]);
  });
});

describe('the second factor (§6.5, §6.6, §6.9)', () => {
  let tenant: TestTenant;
  let connection: SsoConnection;
  const FEATURES = [SSO, 'signin.methods', 'signin.policy'];
  beforeAll(async () => {
    tenant = await createTestTenant();
    connection = await connect(tenant);
  });
  const signedIn = async (userId: string, auth: ReturnType<typeof instance>) => {
    const made = await createSsoSession(userId, tenant.tenantId, tenant.host, connection, auth);
    return { made, session: await getSession(requestOf(tenant.host, made.setCookie), auth) };
  };

  it('a person with an authenticator gets a full session', async () => {
    const auth = instance();
    const userId = await person();
    await sql('update auth."user" set two_factor_enabled = true where id = $1::uuid', [userId]);
    expect((await signedIn(userId, auth)).session).toMatchObject({
      methods: ['sso'],
      pending: null,
    });
    // The emailed code alone gives none (R-A is as it was).
    await expect(
      createHandoffSession(userId, tenant.tenantId, newId(), tenant.host, auth, {
        methods: ['email-code'],
        authenticatedAt: new Date(),
        remember: false,
      }),
    ).rejects.toEqual(hookRefused('second_factor_required'));
  });

  it('a tenant that requires a second factor accepts it; the authenticator is out of its reach', async () => {
    vi.stubEnv('SIGNIN_METHODS', 'totp');
    await rows(
      tenant,
      `insert into tenant.signin_policy
         (tenant_id, methods, second_factor, idle_minutes, remember_idle_days, absolute_hours)
       values ($1::uuid, '{email-code}', 'required', 60, 7, 48)`,
      [tenant.tenantId],
    );
    const auth = instance(FEATURES);
    const { policy } = await policyOf(tenant.tenantId, depsOf(auth));
    expect(policy.secondFactor).toBe('required');
    expect(satisfies(policy, ['sso'])).toBe(true);
    expect(satisfies(policy, ['email-code'])).toBe(false);
    const userId = await person();
    const { made, session } = await signedIn(userId, auth);
    expect(session).toMatchObject({ methods: ['sso'], pending: null });

    // Rule 5 of design 2.17: the authenticator is the person's at every tenant, so a session one
    // tenant's provider vouched for does not change it.
    const cookie = made.setCookie.split(';')[0] ?? '';
    const router = authRouter(auth);
    for (const path of ['/two-factor/enable', '/two-factor/verify-totp']) {
      const res = await router.fetch(post(tenant.host, path, { code: '000000' }, cookie));
      expect(res.status, path).toBe(403);
      expect(await res.json(), path).toMatchObject({ code: 'sso_not_allowed' });
    }
    const [two] = await sql(
      'select count(*)::int as n from auth.two_factor where user_id = $1::uuid',
      [userId],
    );
    expect(two?.n).toBe(0);
  });
});

describe('never handed over (§6.9)', () => {
  it('handoffRefusal refuses a carried sso, whatever else it holds and the policy accepts', () => {
    const policy = effectivePolicy(null, [SSO], [], { ssoActive: true });
    expect(policy.methods).toEqual(['email-code', 'sso']);
    const proof = (methods: string[]) => ({
      methods,
      authenticatedAt: new Date(),
      remember: false,
    });
    expect(handoffRefusal(policy, proof(['email-code']))).toBeNull();
    for (const methods of [['sso'], ['sso', 'email-code'], ['email-code', 'passkey', 'sso']]) {
      expect(handoffRefusal(policy, proof(methods))).toBe('policy');
    }
  });

  it('the session hook refuses it too', async () => {
    const tenant = await createTestTenant();
    await connect(tenant);
    const userId = await person();
    await expect(
      createHandoffSession(userId, tenant.tenantId, newId(), tenant.host, instance(), {
        methods: ['sso'],
        authenticatedAt: new Date(),
        remember: false,
      }),
    ).rejects.toEqual(hookRefused('method_not_allowed'));
    expect(await sessionsOf(userId)).toEqual([]);
  });
});

describe('membership (design 2.19)', () => {
  let ws: Workspace;
  let db: TenantDb;
  beforeAll(async () => {
    ws = await crmWorkspace();
    db = ws.db;
  });
  const override = (column: 'features' | 'limits', value: unknown) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, ${column}) values ($1, $2::text::jsonb)
         on conflict (tenant_id) do update set ${column} = excluded.${column}`,
        [ws.tenantId, JSON.stringify(value)],
      ),
    );
  const token = async (revoked: boolean) => {
    const id = newId();
    await rows(
      ws,
      `insert into tenant.scim_tokens (tenant_id, id, name, token_hash, revoked_at)
       values ($1::uuid, $2::uuid, 'token', $3, ${revoked ? 'now()' : 'null'})`,
      [ws.tenantId, id, unique('hash')],
    );
    return id;
  };
  const dropTokens = () =>
    rows(ws, 'delete from tenant.scim_tokens where tenant_id = $1::uuid', [ws.tenantId]);

  it('a member goes on, with the roles they have, also where the connection adds nobody', async () => {
    const c = await connect(ws, { jit: false, defaultRoleIds: [ROLE_IDS.admin] });
    const { userId } = ws.members.viewer;
    expect(await ensureMembership(ws.tenantId, userId, c)).toEqual({ added: false });
    expect(await getUserRoleIds(db, userId)).toEqual([ROLE_IDS.viewer]);
  });

  it('jit: a new person is added with the default roles that still exist, and only those', async () => {
    const c = await connect(ws, { defaultRoleIds: [ROLE_IDS.sales, newId()] });
    const userId = await person();
    // Roles an unfinished removal left behind are not given back.
    await setUserRoles(db, actor, userId, [ROLE_IDS.admin]);
    expect(await ensureMembership(ws.tenantId, userId, c)).toEqual({ added: true });
    expect(await isMember(ws.tenantId, userId)).toBe(true);
    expect(await getUserRoleIds(db, userId)).toEqual([ROLE_IDS.sales]);
    expect(await ensureMembership(ws.tenantId, userId, c)).toEqual({ added: false });

    const plain = await person();
    await ensureMembership(ws.tenantId, plain, await connect(ws));
    expect(await isMember(ws.tenantId, plain)).toBe(true);
    expect(await getUserRoleIds(db, plain)).toEqual([]);
  });

  // T20DS03b: what a removal cut short left open belongs to nobody who comes back (design part 20, 4.6).
  it.each([
    ['with default roles', [ROLE_IDS.sales]],
    ['with default roles that are all gone', [newId()]],
    ['without default roles', []],
  ])('joining again by single sign-on revives no link (%s)', async (_, defaultRoleIds) => {
    const c = await connect(ws, { defaultRoleIds });
    const userId = await person();
    await setUserRoles(db, actor, userId, [ROLE_IDS.sales]);
    const links = [await seedLink(ws.tenantId, userId), await seedLink(ws.tenantId, userId)];
    const others = await seedLink(ws.tenantId, ws.members.sales.userId);
    expect(await ensureMembership(ws.tenantId, userId, c)).toEqual({ added: true });
    expect(await isMember(ws.tenantId, userId)).toBe(true);
    expect(await revokedOf(ws.tenantId, [...links, others])).toEqual([true, true, false]);
    expect(await removalAudit(ws.tenantId, userId)).toEqual([
      { actor: userId, request: expect.any(String), detail: { userId, links: 2 } },
    ]);

    // A member's own link stays, whenever they sign on.
    const mine = await seedLink(ws.tenantId, userId);
    expect(await ensureMembership(ws.tenantId, userId, c)).toEqual({ added: false });
    expect(await revokedOf(ws.tenantId, [mine])).toEqual([false]);
  });

  it('a sign-on beside the one that made them a member ends no link of the member', async () => {
    const c = await connect(ws, { defaultRoleIds: [ROLE_IDS.sales] });
    const userId = await person();
    // Both have seen no member; the second waits for the lock while the first one's member shares.
    const links: string[] = [];
    await withConn('admin', 'tenant', async (held) => {
      await held.query('begin');
      await held.query(
        `select pg_advisory_xact_lock(hashtextextended('tenant.user_roles:' || $1, 0))`,
        [ws.tenantId],
      );
      const late = ensureMembership(ws.tenantId, userId, c);
      await vi.waitFor(
        async () => {
          const [row] = await held.query<{ n: number }>(
            `select count(*)::int as n from pg_locks w join pg_locks h
               on h.locktype = 'advisory' and h.granted and h.pid = pg_backend_pid()
              and (w.database, w.classid, w.objid, w.objsubid)
                = (h.database, h.classid, h.objid, h.objsubid)
             where w.locktype = 'advisory' and not w.granted`,
          );
          expect(Number(row?.n)).toBe(1);
        },
        { timeout: 10_000, interval: 20 },
      );
      await addOrganizationMember(ws.tenantId, userId);
      links.push(await seedLink(ws.tenantId, userId));
      await held.query('rollback');
      expect(await late).toEqual({ added: false });
    });
    expect(await revokedOf(ws.tenantId, links)).toEqual([false]);
  });

  it('two sign-ins of one new person at once: one membership, the roles given', async () => {
    const c = await connect(ws, { defaultRoleIds: [ROLE_IDS.sales] });
    const userId = await person();
    const both = await Promise.all([
      ensureMembership(ws.tenantId, userId, c),
      ensureMembership(ws.tenantId, userId, c),
    ]);
    expect(both.filter((r) => r.added)).toHaveLength(1);
    expect(await getUserRoleIds(db, userId)).toEqual([ROLE_IDS.sales]);
  });

  it('the cap on database work, before or after the membership is written: never a member without their roles', async () => {
    const c = await connect(ws, { defaultRoleIds: [ROLE_IDS.sales] });
    const userId = await person();
    // Roles an unfinished removal left behind: they must not come back with the membership.
    await setUserRoles(db, actor, userId, [ROLE_IDS.admin]);
    const auth = createAuth();
    const { api } = instanceOf(auth);
    const addMember = api.addMember;
    let free = async () => {};
    const spy = vi.spyOn(api, 'addMember');
    try {
      // The membership is written, and from then on the workspace has no place left.
      spy.mockImplementationOnce((async (input: Parameters<typeof addMember>[0]) => {
        const made = await addMember(input);
        free = await takeAllPlaces(ws);
        return made;
      }) as unknown as typeof addMember);
      expect(await ensureMembership(ws.tenantId, userId, c, auth)).toEqual({ added: true });
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      await free();
    }
    expect(await isMember(ws.tenantId, userId)).toBe(true);
    expect(await getUserRoleIds(db, userId)).toEqual([ROLE_IDS.sales]);

    // No place left before anything is written: nobody is added, and the next sign-on adds them.
    const other = await person();
    const release = await takeAllPlaces(ws);
    try {
      await expect(ensureMembership(ws.tenantId, other, c, auth)).rejects.toEqual(busy);
    } finally {
      await release();
    }
    expect(await isMember(ws.tenantId, other)).toBe(false);
    expect(await ensureMembership(ws.tenantId, other, c, auth)).toEqual({ added: true });
    expect(await getUserRoleIds(db, other)).toEqual([ROLE_IDS.sales]);
  });

  it('jit off, or a connection switched off meanwhile: nobody is added', async () => {
    const userId = await person();
    const closed = await connect(ws, { jit: false });
    await expect(ensureMembership(ws.tenantId, userId, closed)).rejects.toEqual(
      refused('sso_not_member'),
    );
    const c = await connect(ws);
    await change(ws, c, { status: 'disabled' });
    await expect(ensureMembership(ws.tenantId, userId, c)).rejects.toEqual(
      refused('sso_connection_changed'),
    );
    expect(await isMember(ws.tenantId, userId)).toBe(false);
  });

  it('no free seat: seat_limit, open invitations counted; one more seat lets them in', async () => {
    const c = await connect(ws);
    const userId = await person();
    const [used] = await sql(
      'select count(*)::int as n from auth.member where organization_id = $1::uuid',
      [ws.tenantId],
    );
    const seats = Number(used?.n);
    await sql(
      `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
       values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '1 day', $4::uuid)`,
      [newId(), ws.tenantId, `${unique('inv')}@example.test`, ws.members.admin.userId],
    );
    try {
      await override('limits', { seats: seats + 1 });
      await expect(ensureMembership(ws.tenantId, userId, c)).rejects.toEqual(refused('seat_limit'));
      expect(await isMember(ws.tenantId, userId)).toBe(false);
      await override('limits', { seats: seats + 2 });
      expect(await ensureMembership(ws.tenantId, userId, c)).toEqual({ added: true });
    } finally {
      await override('limits', {});
    }
  });

  it('an open invitation of the person themselves holds the seat they take', async () => {
    const c = await connect(ws);
    const [used] = await sql(
      `select (select count(*) from auth.member where organization_id = $1::uuid)::int
            + (select count(*) from auth.invitation
                where organization_id = $1::uuid and status = 'pending' and expires_at > now())::int as n`,
      [ws.tenantId],
    );
    const email = `${unique('invited')}@example.test`;
    const { userId } = await findOrCreatePerson({ email });
    const { userId: other } = await findOrCreatePerson({ email: `${unique('x')}@example.test` });
    await sql(
      `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
       values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '1 day', $4::uuid)`,
      [newId(), ws.tenantId, email, ws.members.admin.userId],
    );
    try {
      // The last seat is the invited person's: nobody else gets it, they do.
      await override('limits', { seats: Number(used?.n) + 1 });
      await expect(ensureMembership(ws.tenantId, other, c)).rejects.toEqual(refused('seat_limit'));
      expect(await ensureMembership(ws.tenantId, userId, c)).toEqual({ added: true });
    } finally {
      await override('limits', {});
    }
  });

  it('sign-ons at one moment take the one free seat once, open invitations counted', async () => {
    const c = await connect(ws);
    await sql(
      `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
       values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '1 day', $4::uuid)`,
      [newId(), ws.tenantId, `${unique('inv')}@example.test`, ws.members.admin.userId],
    );
    const [used] = await sql(
      `select (select count(*) from auth.member where organization_id = $1::uuid)::int
            + (select count(*) from auth.invitation
                where organization_id = $1::uuid and status = 'pending' and expires_at > now())::int as n`,
      [ws.tenantId],
    );
    const people = await Promise.all(Array.from({ length: 4 }, () => person()));
    try {
      await override('limits', { seats: Number(used?.n) + 1 });
      const answers = await Promise.allSettled(
        people.map((userId) => ensureMembership(ws.tenantId, userId, c)),
      );
      const added = answers.filter((a) => a.status === 'fulfilled');
      expect(added.map((a) => a.value)).toEqual([{ added: true }]);
      for (const a of answers) {
        if (a.status === 'rejected') expect(a.reason).toEqual(refused('seat_limit'));
      }
    } finally {
      await override('limits', {});
    }
  });

  it.each([
    ['with a seat limit', 1_000],
    ['without one', null],
  ])('an invited person who signs on takes one seat, not two (%s)', async (_, seats) => {
    const c = await connect(ws);
    const email = `${unique('invited')}@example.test`;
    const other = `${unique('other')}@example.test`;
    const { userId } = await findOrCreatePerson({ email });
    const ids = [newId(), newId()];
    for (const [i, address] of [email.toUpperCase(), other].entries()) {
      await sql(
        `insert into auth.invitation (id, organization_id, email, role, status, expires_at, inviter_id)
         values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '1 day', $4::uuid)`,
        [ids[i], ws.tenantId, address, ws.members.admin.userId],
      );
    }
    try {
      await override('limits', seats === null ? {} : { seats });
      expect(await ensureMembership(ws.tenantId, userId, c)).toEqual({ added: true });
    } finally {
      await override('limits', {});
    }
    const left = await sql(
      'select id::text, status from auth.invitation where id = any($1::uuid[])',
      [ids],
    );
    expect(new Map(left.map((r) => [r.id, r.status]))).toEqual(
      new Map([
        [ids[0], 'canceled'],
        [ids[1], 'pending'],
      ]),
    );
    const audit = await withConn('migrator', 'tenant', async (conn) => {
      await conn.query('begin');
      await conn.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = await conn.query(
        `select object_id, detail from tenant.audit_log where action = 'invitation.cancel'
            and object_id = any($1::text[])`,
        [ids],
      );
      await conn.query('commit');
      return rows;
    });
    expect(audit).toMatchObject([{ object_id: ids[0], detail: { reason: 'joined' } }]);
  });

  it('an invitation taken back while its person signs on holds no seat for them any more', async () => {
    const c = await connect(ws);
    const [used] = await sql(
      `select (select count(*) from auth.member where organization_id = $1::uuid)::int
            + (select count(*) from auth.invitation
                where organization_id = $1::uuid and status = 'pending' and expires_at > now())::int as n`,
      [ws.tenantId],
    );
    const invite = `insert into auth.invitation
        (id, organization_id, email, role, status, expires_at, inviter_id)
       values ($1::uuid, $2::uuid, $3, 'member', 'pending', now() + interval '1 day', $4::uuid)`;
    const invitation = newId();
    const email = `${unique('back')}@example.test`;
    const { userId } = await findOrCreatePerson({ email });
    await sql(invite, [invitation, ws.tenantId, email, ws.members.admin.userId]);
    try {
      await override('limits', { seats: Number(used?.n) + 1 });
      // Whoever holds the lock of the seats takes the invitation back and gives the seat away.
      const signOn = await withConn('migrator', 'platform', async (holder) => {
        await holder.query('begin');
        const [lock] = await holder.query(
          `select pg_advisory_xact_lock(hashtextextended('auth.seats:' || $1::text, 0)),
                  pg_backend_pid() as pid`,
          [ws.tenantId],
        );
        const going = ensureMembership(ws.tenantId, userId, c).then(
          (value) => ({ value }),
          (reason: unknown) => ({ reason }),
        );
        await vi.waitFor(
          async () => {
            const waiting = await sql(
              'select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
              [lock?.pid],
            );
            expect(waiting).toHaveLength(1);
          },
          { timeout: 15_000, interval: 50 },
        );
        await sql(`update auth.invitation set status = 'canceled' where id = $1::uuid`, [
          invitation,
        ]);
        await sql(invite, [
          newId(),
          ws.tenantId,
          `${unique('next')}@example.test`,
          ws.members.admin.userId,
        ]);
        await holder.query('commit');
        return going;
      });
      expect(signOn).toEqual({ reason: refused('seat_limit') });
      expect(await isMember(ws.tenantId, userId)).toBe(false);
    } finally {
      await override('limits', {});
    }
  }, 30_000);

  it('a workspace that is read-only or shut for an unpaid bill takes nobody', async () => {
    const c = await connect(ws);
    const userId = await person();
    const overdue = (days: number | null) =>
      withConn('migrator', 'platform', (conn) =>
        conn.query(
          `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
           values ($1::uuid, now() - make_interval(days => $2::int), now())
           on conflict (tenant_id) do update
             set past_due_since = excluded.past_due_since, updated_at = now()`,
          [ws.tenantId, days],
        ),
      );
    try {
      for (const [stage, days] of [
        ['restricted', 15],
        ['shut', 31],
      ] as const) {
        await overdue(days);
        expect((await platformApi().billing_stage(ws.tenantId)).stage).toBe(stage);
        await expect(ensureMembership(ws.tenantId, userId, c), stage).rejects.toEqual(
          refused('seat_limit'),
        );
        expect(await isMember(ws.tenantId, userId)).toBe(false);
      }
    } finally {
      await overdue(null);
    }
    expect(await ensureMembership(ws.tenantId, userId, c)).toEqual({ added: true });
  });

  it('scimTokensActive: a token that is not revoked, and the key signin.scim', async () => {
    const SCIM = 'signin.scim';
    expect(await scimTokensActive(db, [SCIM])).toBe(false);
    await token(true);
    expect(await scimTokensActive(db, [SCIM])).toBe(false);
    await token(false);
    expect(await scimTokensActive(db, [SCIM])).toBe(true);
    expect(await scimTokensActive(db, [SSO])).toBe(false);
    await dropTokens();
  });

  it('jit is ignored while the directory feed is on, not for a tenant without its key', async () => {
    const c = await connect(ws);
    const userId = await person();
    await token(false);
    await override('features', { 'signin.scim': true });
    try {
      await expect(ensureMembership(ws.tenantId, userId, c)).rejects.toEqual(
        refused('sso_not_member'),
      );
      // A member still goes on.
      const { userId: member } = ws.members.sales;
      expect(await ensureMembership(ws.tenantId, member, c)).toEqual({ added: false });
      // Without `signin.sso` too the connection serves a saved rule alone (J-3): the token counts on.
      await override('features', {});
      await expect(ensureMembership(ws.tenantId, userId, c)).rejects.toEqual(
        refused('sso_not_member'),
      );
      await override('features', { 'signin.sso': true });
      expect(await ensureMembership(ws.tenantId, userId, c)).toEqual({ added: true });
    } finally {
      await override('features', {});
      await dropTokens();
    }
  });
});
