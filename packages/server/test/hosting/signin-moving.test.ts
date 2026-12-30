// What signing in and a change of members answer while the workspace moves (TS6DS10c; design part 30,
// 2.4; Q30.56, Q30.61): `TENANT_MOVING` with nothing half done, or a right answer, never a bare 500. No
// move runs here: every case sets the hosting state of a tenant of this file, as the move tools do.
// The single sign-on and the directory feed go through the stand-in identity provider.
import { getTenantDb, platformApi } from '@erp/db';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setEgressForTests } from '../../src/adapters/egress.ts';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { afterAnswerDone } from '../../src/auth/after-answer.ts';
import {
  type AuthDeps,
  authRouter,
  type ClientAuth,
  createAuth,
  findOrCreateUser,
  isMember,
} from '../../src/auth/index.ts';
import { instanceOf } from '../../src/auth/instance.ts';
import { hostingRefusal } from '../../src/middleware/hosting.ts';
import { forgetNetworkPolicy, networkRefuses } from '../../src/network-policy.ts';
import { type SsoConnection, saveSsoConnection } from '../../src/sso/connections.ts';
import { addMembership, ensureMembership } from '../../src/sso/membership.ts';
import {
  type SeededTenant,
  seedTenant,
  signInAs,
  type TestSession,
  testApp,
} from '../../src/testing.ts';
import { Jar, secondFactorSetup, totpCodes } from '../auth/second-factor-support.ts';
import { cookieOf, post, unique } from '../auth/support.ts';
import { randomNetwork, setNetworkPolicy } from '../network/support.ts';
import { answer, crmWorkspace, ROLE_IDS, type Workspace } from '../procedures/support.ts';
import { seedPlan } from '../request-path/support.ts';
import {
  clientOf,
  type Directory,
  directoryWorkspace,
  GROUP,
  patchOf,
  USER,
} from '../scim/support.ts';
import {
  authorizeOidc,
  authorizeSaml,
  getFrom,
  IDP,
  location,
  noCallbackYet,
  oidcCallbackOf,
  type Provider,
  postAcs,
  postConfirm,
  registerClient,
  rows,
  setCookieOf,
  sql,
  startOidc,
  startProvider,
  startSaml,
  userOf,
  verifyDomain,
} from '../sso/support.ts';

/** The states in which a database serves nothing of the tenant. */
const REFUSED = ['incoming', 'moved', 'restored'] as const;
const PASSWORD = 'correct horse battery staple';

type Owner = Pick<SeededTenant, 'tenantId' | 'host'>;
const touched = new Set<string>();
/** Sets the hosting row of a tenant (null removes it: served as usual), as the move tools do. */
async function setState(w: Pick<Owner, 'tenantId'>, state: string | null): Promise<void> {
  touched.add(w.tenantId);
  await withConn('migrator', 'tenant', (c) =>
    c.query('select hosting.set_state($1::uuid, $2::text, $3::text)', [
      w.tenantId,
      state,
      state === 'moved' ? 'elsewhere' : null,
    ]),
  );
}

const reported: unknown[] = [];
const codes: { email: string; code: string; kind?: string }[] = [];
const box = {
  sendCode: async (m: { email: string; code: string; kind?: string }) => void codes.push(m),
  sendNotice: async () => {},
};
const lastCode = (email: string, kind = 'sign-in') =>
  codes.filter((c) => c.email === email && (c.kind ?? 'sign-in') === kind).at(-1)?.code ?? '';
const newApp = (auth?: ClientAuth) =>
  testApp({ ...(auth ? { auth } : {}), reportError: (error) => void reported.push(error) });
type App = ReturnType<typeof testApp>;

const auth = createAuth(box);
const app = newApp(auth);
/** The app with the shared instance, as the sessions of `signInAs` need no other. */
const plain = newApp();

afterEach(async () => {
  for (const tenantId of touched) await setState({ tenantId }, null);
  touched.clear();
  reported.length = 0;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** A person who has an account. */
async function known(): Promise<string> {
  const email = `${unique('p')}@example.test`;
  await findOrCreateUser(email, auth);
  return email;
}
const wrongFor = (code: string) => (code === '000000' ? '111111' : '000000');

/** A POST of a sign-in route through an app; `from`: the client's address. */
function send(host: string, path: string, body: unknown, from?: string, on: App = app, jar = '') {
  const request = post(host, path, body, jar);
  if (from) request.headers.set('x-forwarded-for', from);
  return on.fetch(request);
}
async function askCode(host: string, email: string, on: App = app): Promise<string> {
  const res = await send(
    host,
    '/email-otp/send-verification-otp',
    { email, type: 'sign-in' },
    undefined,
    on,
  );
  expect(res.status, await res.clone().text()).toBe(200);
  return lastCode(email);
}

/** The refusal of a workspace on the move, whole; its body. */
async function moving(res: Response, what = ''): Promise<string> {
  const text = await res.text();
  expect(res.status, `${what} ${text}`).toBe(503);
  expect(res.headers.get('retry-after'), what).toBe('30');
  expect(res.headers.get('cache-control'), what).toBe('no-store');
  expect(res.headers.getSetCookie(), what).toEqual([]);
  expect(JSON.parse(text), what).toMatchObject({
    json: { code: 'TENANT_MOVING', data: { retryAfterSeconds: 30 } },
  });
  return text;
}

describe('a code, a password and a second factor', () => {
  let policy: SeededTenant;
  let network: SeededTenant;
  /** Has a list, and no key: the list holds all the same. */
  let keyless: SeededTenant;
  const net = randomNetwork();

  beforeAll(async () => {
    const seed = async (features: string[]) =>
      seedTenant({
        subdomain: unique('mv'),
        plan: await seedPlan(['core', ...features]),
        users: [`${unique('owner')}@example.test`],
      });
    policy = await seed(['signin.policy', 'signin.methods']);
    network = await seed(['signin.network']);
    keyless = await seed([]);
    for (const w of [network, keyless]) await setNetworkPolicy(w.tenantId, [net.range]);
  }, 60_000);

  /**
   * A right code, wrong ones (more than one code allows) and an unknown address while `w` is in
   * `state`: one answer, and the library, which alone knows an address, is not asked.
   */
  async function codesRefused(w: Owner, state: string, from?: string): Promise<void> {
    const email = await known();
    const otp = await askCode(w.host, email);
    await setState(w, state);
    forgetNetworkPolicy(w.tenantId);
    const asked = vi.spyOn(auth, 'handler');
    const wrong = { email, otp: wrongFor(otp) };
    const unknown = { email: `${unique('nobody')}@example.test`, otp };
    const told: string[] = [];
    for (const body of [{ email, otp }, wrong, wrong, wrong, wrong, unknown]) {
      told.push(await moving(await send(w.host, '/sign-in/email-otp', body, from), state));
    }
    expect(new Set(told).size).toBe(1);
    expect(asked).not.toHaveBeenCalled();
    expect(reported).toEqual([]);

    await setState(w, 'active');
    const signedIn = await send(w.host, '/sign-in/email-otp', { email, otp }, from);
    expect(signedIn.status, await signedIn.clone().text()).toBe(200);
    expect(signedIn.headers.getSetCookie().length).toBeGreaterThan(0);
  }

  it.each(REFUSED)('%s, signin.policy and the emailed code alone: no code is spent', (state) => {
    vi.stubEnv('SIGNIN_METHODS', '');
    return codesRefused(policy, state);
  });

  it.each(REFUSED)('%s, signin.network and no list in memory: no code is spent', (state) =>
    codesRefused(network, state, net.inside),
  );

  it('a saved list whose key is gone: no code is spent either', () =>
    codesRefused(keyless, 'incoming', net.inside));

  it.each([
    ['', () => network],
    [', without its key', () => keyless],
  ])(
    'a network list whose place in memory ends behind the check%s: no code is spent',
    async (_, of) => {
      const w = of();
      const { host, tenantId } = w;
      const email = await known();
      const otp = await askCode(host, email);
      const headers = new Headers({ 'x-forwarded-for': net.inside });
      const check = { tenantId, request: { headers } };
      // The check of the app finds the list in memory, and then its 30 seconds are over.
      const router = authRouter(auth, async () => {
        expect(await networkRefuses(check)).toBe(false);
        forgetNetworkPolicy(tenantId);
        return null;
      });
      const enter = () => {
        const request = post(host, '/sign-in/email-otp', { email, otp });
        request.headers.set('x-forwarded-for', net.inside);
        return router.fetch(request);
      };
      forgetNetworkPolicy(tenantId);
      expect(await networkRefuses(check)).toBe(false);
      const later = Date.now() + 25_000;
      vi.spyOn(Date, 'now').mockImplementation(() => later);
      await setState(w, 'incoming');
      expect(hostingRefusal(await enter().catch((e: unknown) => e))).not.toBeNull();
      await setState(w, 'active');
      expect((await enter()).status).toBe(200);
    },
  );

  it('an active workspace refuses as before', async () => {
    vi.stubEnv('SIGNIN_METHODS', '');
    for (const [w, from] of [
      [policy, undefined],
      [network, net.inside],
    ] as const) {
      const email = await known();
      const otp = await askCode(w.host, email);
      const wrong = await send(w.host, '/sign-in/email-otp', { email, otp: wrongFor(otp) }, from);
      expect([wrong.status, await wrong.json()]).toEqual([
        400,
        expect.objectContaining({ code: 'INVALID_OTP' }),
      ]);
      expect((await send(w.host, '/sign-in/email-otp', { email, otp }, from)).status).toBe(200);
    }
    const email = await known();
    const otp = await askCode(network.host, email);
    const outside = await send(network.host, '/sign-in/email-otp', { email, otp }, net.outside);
    expect([outside.status, await outside.json()]).toEqual([
      403,
      expect.objectContaining({ code: 'NETWORK_NOT_ALLOWED' }),
    ]);
    expect(
      (await send(network.host, '/sign-in/email-otp', { email, otp }, net.inside)).status,
    ).toBe(200);
    expect(reported).toEqual([]);
  });

  describe('with a password', () => {
    let email = '';
    beforeAll(async () => {
      email = await known();
      vi.stubEnv('SIGNIN_METHODS', 'password');
      await setPassword();
      vi.unstubAllEnvs();
    }, 30_000);

    const askPasswordCode = async () => {
      const before = codes.length;
      const res = await send(policy.host, '/email-otp/request-password-reset', { email });
      expect(res.status).toBe(200);
      await vi.waitFor(() => expect(codes.length).toBeGreaterThan(before));
      return lastCode(email, 'password');
    };
    const set = (otp: string) =>
      send(policy.host, '/email-otp/reset-password', { email, otp, password: PASSWORD });
    async function setPassword() {
      expect((await set(await askPasswordCode())).status).toBe(200);
    }
    const enter = (password = PASSWORD, who = email, on: App = app) =>
      send(policy.host, '/sign-in/email', { email: who, password }, undefined, on);

    it.each(REFUSED)('%s: one answer, and no wrong password is counted', async (state) => {
      vi.stubEnv('SIGNIN_METHODS', 'password');
      await setState(policy, state);
      const told = [
        await moving(await enter()),
        await moving(await enter(PASSWORD, `${unique('nobody')}@example.test`)),
      ];
      // One more than an address may get wrong in an hour.
      for (let i = 0; i < 11; i += 1) told.push(await moving(await enter('not the password')));
      expect(new Set(told).size).toBe(1);
      expect(reported).toEqual([]);
      await setState(policy, 'active');
      expect((await enter()).status).toBe(200);
      expect((await enter('not the password')).status).toBe(401);
    });

    it('the code that sets a password still sets it afterwards', async () => {
      vi.stubEnv('SIGNIN_METHODS', 'password');
      const otp = await askPasswordCode();
      await setState(policy, 'incoming');
      await moving(await set(otp));
      await setState(policy, 'active');
      expect((await set(otp)).status).toBe(200);
    });

    /** An app whose workspace stops being served at the reading `at`: 1 the router, 2 and 3 the hook. */
    function movedBehindTheRouter(at = 2): App {
      let reads = 0;
      const tenantFeatures: AuthDeps['tenantFeatures'] = async () => {
        reads += 1;
        if (reads === at) await setState(policy, 'restored');
        return ['signin.policy', 'signin.methods'];
      };
      return newApp(createAuth({ ...box, tenantFeatures }));
    }

    it('a move that begins behind the router: TENANT_MOVING where nothing changed', async () => {
      vi.stubEnv('SIGNIN_METHODS', 'password');
      await moving(await enter(PASSWORD, email, movedBehindTheRouter()));
      expect(reported).toEqual([]);
    });

    it('and the 500 without "try again" once a code is used up', async () => {
      vi.stubEnv('SIGNIN_METHODS', '');
      vi.spyOn(console, 'error').mockImplementation(() => {});
      // Before the session is made, and once it is: the hook reads the policy again then.
      for (const at of [2, 3]) await spentFor(at);
    });
    async function spentFor(at: number): Promise<void> {
      const person = await known();
      const otp = await askCode(policy.host, person);
      const body = { email: person, otp };
      const on = movedBehindTheRouter(at);
      reported.length = 0;
      const spent = await send(policy.host, '/sign-in/email-otp', body, undefined, on);
      expect([spent.status, spent.headers.get('retry-after')]).toEqual([500, null]);
      expect(spent.headers.getSetCookie()).toEqual([]);
      expect(await spent.text()).not.toContain('TENANT_MOVING');
      expect(reported).toHaveLength(1);
      expect(String(reported[0])).not.toContain(policy.tenantId);
      await setState(policy, 'active');
      expect((await send(policy.host, '/sign-in/email-otp', body)).status).toBe(400);
      const left = await sql(
        `select 1 from auth.session s join auth."user" u on u.id = s.user_id where u.email = $1`,
        [person],
      );
      expect(left).toEqual([]);
    }
  });

  it('with an authenticator: neither a code of it nor a backup code is spent', async () => {
    const s = secondFactorSetup();
    const on = newApp(s.auth);
    const person = await s.enrolledPerson('mv-2fa');
    const jar = new Jar();
    const at = async (path: string, body: unknown) =>
      jar.take(await send(policy.host, path, body, undefined, on, jar.header()));
    const first = { email: person.email, type: 'sign-in' };
    expect((await at('/email-otp/send-verification-otp', first)).status).toBe(200);
    const otp = s.lastCode(person.email);
    const challenge = await at('/sign-in/email-otp', { email: person.email, otp });
    expect(await challenge.json()).toMatchObject({ twoFactorRedirect: true });

    const backup = { code: person.backupCodes[0] };
    const { right, wrong } = await totpCodes(person.secret);
    for (const state of REFUSED) {
      await setState(policy, state);
      const told = [
        await moving(await at('/two-factor/verify-totp', { code: right })),
        await moving(await at('/two-factor/verify-totp', { code: wrong })),
        await moving(await at('/two-factor/verify-backup-code', backup)),
      ];
      expect(new Set(told).size).toBe(1);
    }
    expect(reported).toEqual([]);
    await setState(policy, 'active');
    const signedIn = await at('/two-factor/verify-backup-code', backup);
    expect(signedIn.status, await signedIn.clone().text()).toBe(200);
  });

  it('read_only: a code and a hand-off sign in, and the session reads', async () => {
    vi.stubEnv('SIGNIN_METHODS', '');
    const email = `${unique('own')}@example.test`;
    const w = await seedTenant({
      subdomain: unique('ro'),
      plan: await seedPlan(['core', 'signin.policy', 'notifications.inbox']),
      users: [email],
    });
    const otp = await askCode(w.host, email);
    await setState(w, 'read_only');
    const byCode = await send(w.host, '/sign-in/email-otp', { email, otp });
    expect(byCode.status, await byCode.clone().text()).toBe(200);
    const { token } = await platformApi('client').signin_handoff_create(
      w.users[email] as string,
      w.tenantId,
      { methods: ['email-code'], authenticatedAt: new Date(), remember: false },
    );
    const byHandoff = await getFrom(app, w.host, `/api/handoff/redeem?token=${token}`);
    expect(byHandoff.status, await byHandoff.clone().text()).toBe(302);
    for (const res of [byCode, byHandoff]) {
      const session = { cookie: cookieOf(res) };
      const read = await answer(app.as(session, w.host).call('notifications.list', {}));
      expect(read.status, JSON.stringify(read.data)).toBe(200);
    }
    expect(reported).toEqual([]);
  });
});

/** The people of a workspace, their invitations and roles, and how much its log and outbox hold. */
async function people(w: Owner) {
  const members = await sql(
    'select id::text, user_id::text, role from auth.member where organization_id = $1::uuid order by id',
    [w.tenantId],
  );
  const invitations = await sql(
    `select id::text, email, status, role from auth.invitation
      where organization_id = $1::uuid order by id`,
    [w.tenantId],
  );
  const sessions = await sql(
    'select id::text from auth.session where tenant_id = $1::uuid order by id',
    [w.tenantId],
  );
  const [kept] = await rows(
    w,
    `select (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid) as audit,
            (select count(*)::int from tenant.audit_log_v2 where tenant_id = $1::uuid) as audit_v2,
            (select count(*)::int from tenant.outbox where tenant_id = $1::uuid) as outbox,
            (select count(*)::int from tenant.outbox_v2 where tenant_id = $1::uuid) as outbox_v2,
            (select count(*)::int from tenant.sso_identities where tenant_id = $1::uuid) as links,
            (select coalesce(sum(attempts), 0)::int from tenant.sso_link_codes
              where tenant_id = $1::uuid) as attempts,
            (select count(*)::int from tenant.sso_replay where tenant_id = $1::uuid) as spent,
            (select coalesce(jsonb_agg(jsonb_build_array(user_id, role_id) order by user_id, role_id),
                             '[]') from tenant.user_roles where tenant_id = $1::uuid) as roles,
            (select coalesce(jsonb_agg(jsonb_build_array(id, active, deleted_at) order by id), '[]')
               from tenant.directory_users where tenant_id = $1::uuid) as directory,
            (select count(*)::int from tenant.directory_groups where tenant_id = $1::uuid) as groups`,
  );
  return { members, invitations, sessions, ...kept };
}
/** The actions the log has for an object. */
const recorded = async (w: Owner, objectId: string) =>
  (
    await rows<{ action: string }>(
      w,
      `select action from (
         select tenant_id, action, object_id from tenant.audit_log
         union all select tenant_id, action, object_id from tenant.audit_log_v2) l
        where tenant_id = $1::uuid and object_id = $2`,
      [objectId],
    )
  ).map((r) => r.action);
const memberIdOf = async (w: Owner, userId: string) =>
  (
    await sql<{ id: string }>(
      'select id::text from auth.member where organization_id = $1::uuid and user_id = $2::uuid',
      [w.tenantId, userId],
    )
  )[0]?.id;

describe('a change of members', () => {
  let w: Workspace;
  let invited: { id: string; session: TestSession };
  let open: string;

  const call = (path: string, input: unknown) =>
    plain.fetch(
      new Request(`https://${w.host}/api/rpc/${path.replace('.', '/')}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: `https://${w.host}`,
          cookie: w.members.admin.session.cookie,
        },
        body: JSON.stringify({ json: input }),
      }),
    );
  const invite = async (email = `${unique('inv')}@example.test`) => {
    const res = await call('members.invite', { email, roleIds: [ROLE_IDS.viewer] });
    expect(res.status, await res.clone().text()).toBe(200);
    const { json } = (await res.json()) as { json: { id: string } };
    return { id: json.id, email };
  };
  beforeAll(async () => {
    w = await crmWorkspace();
    const { id, email } = await invite();
    invited = { id, session: await signInAs(email, w.host) };
    open = (await invite()).id;
  }, 60_000);

  const accept = (invitationId = invited.id, cookie = invited.session.cookie) =>
    send(w.host, '/organization/accept-invitation', { invitationId }, undefined, plain, cookie);
  const leave = () => {
    const endpoint = createAuth().api.leaveOrganization;
    if (!endpoint) throw new Error('no leaveOrganization');
    const headers = new Headers({ cookie: w.members.viewer.session.cookie, host: w.host });
    return endpoint({ headers, body: { organizationId: w.tenantId } });
  };

  it('read_only: every one answers TENANT_MOVING and leaves no row changed', async () => {
    const changes: [string, () => Promise<Response>][] = [
      ['accept', () => accept()],
      [
        'invite',
        () => call('members.invite', { email: `${unique('x')}@example.test`, roleIds: [] }),
      ],
      ['revoke', () => call('members.revokeInvitation', { invitationId: open })],
      ['remove', () => call('members.remove', { userId: w.members.limited.userId })],
      [
        'setRoles',
        () =>
          call('members.setRoles', { userId: w.members.sales.userId, roleIds: [ROLE_IDS.viewer] }),
      ],
    ];
    const before = await people(w);
    await setState(w, 'read_only');
    for (const [what, change] of changes) {
      await moving(await change(), what);
      expect(await people(w), what).toEqual(before);
    }
    expect(hostingRefusal(await leave().catch((e: unknown) => e))).not.toBeNull();
    expect(await people(w)).toEqual(before);
    expect(reported).toEqual([]);
  });

  it.each(REFUSED)('%s: an invitation is not accepted and nobody leaves', async (state) => {
    const before = await people(w);
    await setState(w, state);
    await moving(await accept());
    expect(hostingRefusal(await leave().catch((e: unknown) => e))).not.toBeNull();
    await setState(w, 'active');
    expect(await people(w)).toEqual(before);
    expect(reported).toEqual([]);
  });

  it('without a session the library answers, whatever the state', async () => {
    await setState(w, 'read_only');
    expect((await accept(invited.id, '')).status).toBe(401);
    // An id that names nothing is told as always.
    expect((await accept(crypto.randomUUID())).status).toBe(400);
  });

  it('a move that begins during an acceptance: TENANT_MOVING, or a reported 500 once it changed something', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { id, email } = await invite();
    const { cookie, userId } = await signInAs(email, w.host);
    let begins: 'before' | 'after' = 'before';
    const during = createAuth({
      ...box,
      // Asked by the library behind our own question, before it changes a row.
      seatLimit: async () => {
        if (begins === 'before') await setState(w, 'read_only');
        return 1000;
      },
    });
    const on = newApp(during);
    const enter = () =>
      send(w.host, '/organization/accept-invitation', { invitationId: id }, undefined, on, cookie);

    const before = await people(w);
    await moving(await enter());
    expect(await people(w)).toEqual(before);
    expect(reported).toEqual([]);

    await setState(w, 'active');
    begins = 'after';
    const { adapter } = await instanceOf(during).$context;
    // The library's first change: the invitation is accepted.
    const change = adapter.incrementOne.bind(adapter);
    vi.spyOn(adapter, 'incrementOne').mockImplementation(async (input) => {
      const made = await change(input);
      if (input.model === 'invitation') await setState(w, 'read_only');
      return made;
    });
    const late = await enter();
    expect([late.status, late.headers.get('retry-after')]).toEqual([500, null]);
    expect(await late.text()).not.toContain('TENANT_MOVING');
    expect(await isMember(w.tenantId, userId)).toBe(true);
    expect(reported).toHaveLength(1);
  });

  it('active again, each is made once and has its row in the log', async () => {
    await setState(w, 'active');
    const joined = await accept();
    expect(joined.status, await joined.clone().text()).toBe(200);
    expect(await recorded(w, invited.id)).toEqual(
      expect.arrayContaining(['invitation.create', 'invitation.accept']),
    );
    const member = await memberIdOf(w, invited.session.userId);
    expect(await recorded(w, String(member))).toEqual(['member.add']);

    expect((await call('members.revokeInvitation', { invitationId: open })).status).toBe(200);
    expect(await recorded(w, open)).toEqual(
      expect.arrayContaining(['invitation.create', 'invitation.cancel']),
    );

    const leaving = String(await memberIdOf(w, w.members.viewer.userId));
    await leave();
    expect(await isMember(w.tenantId, w.members.viewer.userId)).toBe(false);
    expect(await recorded(w, leaving)).toContain('member.remove');
  });
});

describe('single sign-on', () => {
  const DOMAIN = `${unique('mvsso')}.test`;
  const actor = { userId: null, staffId: null, requestId: 'signin-moving-test' };
  let provider: Provider;
  let w: Workspace;
  let oidc: SsoConnection;
  let saml: SsoConnection;
  const address = () => `${unique('p')}@${DOMAIN}`;

  beforeAll(async () => {
    provider = await startProvider();
    setEgressForTests(provider.egress);
    // No default roles, so nothing is written to the tenant before the membership.
    w = await crmWorkspace(await seedPlan(['core', 'signin.sso']));
    await verifyDomain(w, DOMAIN);
    const client = { clientId: 'client-1', clientSecret: 'the-client-secret' };
    await registerClient(provider, client, [noCallbackYet(w.host)]);
    const idp = await provider.askJson('POST', `${IDP}/control/saml-idp`, { name: 'acme' });
    const db = getTenantDb(w.tenantId);
    const common = { status: 'active' as const, defaultRoleIds: [] };
    const roles = (ids: readonly string[]) => [...ids];
    oidc = await saveSsoConnection(
      db,
      actor,
      {
        ...common,
        protocol: 'oidc',
        name: 'OIDC',
        oidc: { issuer: `${IDP}/oidc/acme`, ...client },
      },
      roles,
    );
    await registerClient(provider, client, [oidcCallbackOf(w.host, oidc)]);
    saml = await saveSsoConnection(
      db,
      actor,
      {
        ...common,
        protocol: 'saml',
        name: 'SAML',
        saml: {
          entityId: idp.entityId ?? '',
          ssoUrl: idp.ssoUrl ?? '',
          certificates: [idp.certificate ?? ''],
        },
      },
      roles,
    );
  }, 90_000);
  afterAll(async () => {
    setEgressForTests(null);
    await provider?.close();
  });

  /** A sign-on begun at the workspace and answered by the provider; what brings the answer back. */
  async function byOidc(email: string): Promise<() => Promise<Response>> {
    const { url, cookie } = await startOidc(plain, w, oidc);
    const next = { provider: 'oidc:acme', sub: unique('sub'), email, emailVerified: true };
    expect((await provider.ask('POST', `${IDP}/control/next`, next)).status).toBe(200);
    const path = await authorizeOidc(provider, url);
    return async () => getFrom(plain, w.host, path, { cookie });
  }
  async function bySaml(email: string): Promise<() => Promise<Response>> {
    const { url, cookie } = await startSaml(plain, w, saml);
    const form = await authorizeSaml(provider, { nameId: email }, url, w);
    return async () => postAcs(plain, w, form, cookie);
  }
  const WAYS = [
    ['OpenID Connect', byOidc],
    ['SAML', bySaml],
  ] as const;
  const STATES = ['read_only', 'incoming'];

  it.each(WAYS)(
    '%s: nobody is made or let in, and the same answer signs in afterwards',
    async (_name, way) => {
      const email = address();
      const finish = await way(email);
      const before = await people(w);
      for (const state of STATES) {
        await setState(w, state);
        await moving(await finish(), state);
        await setState(w, 'active');
        expect(await people(w), state).toEqual(before);
        expect(await userOf(email), state).toBeUndefined();
      }
      expect(reported).toEqual([]);
      const signedIn = await finish();
      expect(location(signedIn)).toBe('/');
      expect(setCookieOf(signedIn, 'session_token')).toHaveLength(1);
      const member = await memberIdOf(w, String((await userOf(email))?.id));
      expect(await recorded(w, String(member))).toEqual(['member.add']);
    },
  );

  it('a link code: no try is counted, and it signs in afterwards', async () => {
    const email = address();
    await findOrCreateUser(email);
    const begun = await (await byOidc(email))();
    const page = new URL(location(begun), `https://${w.host}`);
    expect(page.pathname).toBe('/sso-confirm');
    await afterAnswerDone();
    const code = /\b\d{6}\b/.exec((await readFakeInbox(email)).at(-1)?.subject ?? '')?.[0];
    const link = { id: page.searchParams.get('id'), code };
    const before = await people(w);
    for (const state of STATES) {
      await setState(w, state);
      await moving(await postConfirm(plain, w, link), state);
      await moving(await postConfirm(plain, w, { ...link, code: wrongFor(String(code)) }), state);
      await setState(w, 'active');
      expect(await people(w), state).toEqual(before);
    }
    expect((await postConfirm(plain, w, link)).status).toBe(200);
  });

  it('a person whose link is there and who is no member yet: no membership without its row', async () => {
    const userId = await findOrCreateUser(address());
    const join = () => ensureMembership(w.tenantId, userId, oidc);
    const add = () => addMembership(w.tenantId, userId);
    for (const state of STATES) {
      await setState(w, state);
      for (const change of [join, add]) {
        expect(hostingRefusal(await change().catch((e: unknown) => e)), state).not.toBeNull();
      }
      expect(await isMember(w.tenantId, userId), state).toBe(false);
    }
    await setState(w, 'active');
    expect(await join()).toEqual({ added: true });
    expect(await recorded(w, String(await memberIdOf(w, userId)))).toEqual(['member.add']);
  });
});

describe('the directory feed', () => {
  const directory = clientOf(plain);
  let w: Directory;
  beforeAll(async () => {
    w = await directoryWorkspace();
  }, 60_000);

  it.each(['read_only', 'incoming'])(
    '%s: a new person, a removed one and a group: nothing half made, and done afterwards',
    async (state) => {
      // Its use is noted at most once a minute: from here on the gate itself writes nothing.
      const leaver = await directory.person(w);
      const other = await directory.person(w);
      const make = (active: boolean) => {
        const userName = `${unique('u')}@${w.domain}`;
        return { userName, body: { schemas: [USER], userName, active } };
      };
      const joiner = make(true);
      const inactive = make(false);
      const off = patchOf({ op: 'replace', path: 'active', value: false });
      const group = { schemas: [GROUP], displayName: unique('G'), members: [{ value: other.id }] };
      const requests = [
        ['POST', '/Users', joiner.body, 201],
        ['POST', '/Users', inactive.body, 201],
        ['PATCH', `/Users/${leaver.id}`, off, 200],
        ['DELETE', `/Users/${other.id}`, undefined, 204],
        ['POST', '/Groups', group, 201],
      ] as const;
      const before = await people(w);
      await setState(w, state);
      for (const [method, path, body] of requests) {
        const what = `${method} ${path}`;
        await moving(await directory.send(w, method, path, body), what);
      }
      await setState(w, 'active');
      expect(await people(w)).toEqual(before);
      for (const { userName } of [joiner, inactive]) expect(await userOf(userName)).toBeUndefined();
      expect(reported).toEqual([]);

      const memberId = String(await memberIdOf(w, leaver.userId));
      for (const [method, path, body, status] of requests) {
        if (path === `/Users/${other.id}`) continue;
        const res = await directory.send(w, method, path, body);
        expect(res.status, `${method} ${path} ${await res.clone().text()}`).toBe(status);
      }
      expect(await recorded(w, memberId)).toEqual(['member.add', 'member.remove']);
      const joined = await memberIdOf(w, String((await userOf(joiner.userName))?.id));
      expect(await recorded(w, String(joined))).toEqual(['member.add']);
    },
  );
});
