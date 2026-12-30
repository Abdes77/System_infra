// Saved sign-in rules stay in force whatever the plan's feature keys say, and only editing is
// locked (J-3): what stays open then. `signin.policyGet` shows a kept policy, `signin.policyLoosen`
// drops parts of it and can never tighten one, both also in a workspace that is read-only or shut;
// a support session gives a reason, which the workspace reads in its own log.
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { cookieOf, sql } from '../auth/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { handoffTicket } from '../workspace/support.ts';
import { crmWorkspace, type Workspace } from './support.ts';

afterAll(removeSupportStaff);
afterEach(() => vi.unstubAllEnvs());

type Session = Pick<TestSession, 'cookie'>;
interface Body {
  code?: string;
  data?: { reason?: string; issues?: { path: string; code: string }[] };
}

let w: Workspace;
let bare: Workspace;
const app = testApp();

beforeAll(async () => {
  [w, bare] = await Promise.all([crmWorkspace(), crmWorkspace()]);
}, 120_000);

/** Statements on the workspace's own tables, as the migrator inside the tenant. */
async function rows(at: Workspace, text: string, params: unknown[] = []) {
  const [found] = await sql('select database_id from platform.tenants where id = $1::uuid', [
    at.tenantId,
  ]);
  const id = String(found?.database_id ?? 'main');
  return withConn('migrator', id === 'main' ? 'tenant' : `tenant:${id}`, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [at.tenantId]);
    const out = await c.query(text, [at.tenantId, ...params]);
    await c.query('commit');
    return out;
  });
}

const STRICT = {
  methods: ['passkey', 'sso'],
  second: 'required',
  idle: 15,
  remember: null as number | null,
  hours: 8,
  sso: true,
};
/** Stores a policy row; its version is 3. */
async function store(over: Partial<typeof STRICT> = {}): Promise<void> {
  const r = { ...STRICT, ...over };
  await rows(w, 'delete from tenant.signin_policy where tenant_id = $1::uuid');
  await rows(
    w,
    `insert into tenant.signin_policy (tenant_id, methods, second_factor, idle_minutes,
       remember_idle_days, absolute_hours, sso_required, version)
     values ($1::uuid, $2::text[], $3, $4, $5, $6, $7, 3)`,
    [r.methods, r.second, r.idle, r.remember, r.hours, r.sso],
  );
}
const stored = async () =>
  (
    await rows(
      w,
      `select methods, second_factor as second, idle_minutes as idle, remember_idle_days as remember,
              absolute_hours as hours, sso_required as sso, version
         from tenant.signin_policy where tenant_id = $1::uuid`,
    )
  )[0];

const call = async (path: string, input?: unknown, who?: Session, at = w) =>
  (await app.as(who ?? at.members.admin.session, at.host).call(path, input)) as {
    status: number;
    data: Body & Record<string, unknown>;
  };
const loosen = (drop: string[], version = 3, who?: Session, reason?: string) =>
  call('signin.policyLoosen', { version, drop, ...(reason === undefined ? {} : { reason }) }, who);

async function supportSession(): Promise<Session> {
  const token = await handoffTicket('support', w.members.admin.userId, w.tenantId);
  const res = await app.as(null, w.host).get(`/api/handoff/redeem?token=${token}`);
  expect(res.status).toBe(302);
  return { cookie: cookieOf(res) };
}

describe('signin.policyGet without the key signin.policy', () => {
  it('shows the kept policy, editable false; policySet stays NOT_FOUND', async () => {
    await store();
    const got = await call('signin.policyGet');
    expect(got.status, JSON.stringify(got.data)).toBe(200);
    expect(got.data).toMatchObject({
      policy: { methods: STRICT.methods, secondFactor: 'required', ssoRequired: true },
      isDefault: false,
      version: 3,
      editable: false,
    });
    const set = await call('signin.policySet', { policy: got.data.policy, version: 3 });
    expect(set.status).toBe(404);
  });

  it('is NOT_FOUND with neither the key nor a kept policy, as policyLoosen', async () => {
    expect((await call('signin.policyGet', undefined, undefined, bare)).status).toBe(404);
    const input = { version: 0, drop: ['methods'] };
    expect((await call('signin.policyLoosen', input, undefined, bare)).status).toBe(404);
    await overrideFeatures(bare.tenantId, { 'signin.policy': true });
    const fresh = testApp();
    const got = await fresh
      .as(bare.members.admin.session, bare.host)
      .call<{ editable: boolean }>('signin.policyGet');
    expect(got).toMatchObject({ status: 200, data: { editable: true, isDefault: true } });
    // With the key and nothing kept there is still nothing to loosen.
    const none = await fresh
      .as(bare.members.admin.session, bare.host)
      .call('signin.policyLoosen', input);
    expect(none.status).toBe(404);
  });
});

describe('signin.policyLoosen', () => {
  it('drops each part alone and leaves the others', async () => {
    const kept = {
      methods: STRICT.methods,
      second: 'required',
      idle: 15,
      remember: null,
      hours: 8,
      sso: true,
      version: 4,
    };
    const cases: [string, object][] = [
      ['secondFactor', { second: 'optional' }],
      ['ssoRequired', { sso: false }],
      ['methods', { methods: [...STRICT.methods, 'email-code'] }],
      ['limits', { idle: 720, remember: 30, hours: 2160 }],
    ];
    for (const [part, changed] of cases) {
      await store();
      const done = await loosen([part]);
      expect(done, part).toMatchObject({ status: 200, data: { version: 4 } });
      expect(await stored(), part).toEqual({ ...kept, ...changed });
    }
    await store();
    expect((await loosen(cases.map(([part]) => part))).status).toBe(200);
    expect(await stored()).toEqual(Object.assign({}, kept, ...cases.map(([, c]) => c)));
  });

  it('never tightens: a looser value stays, and what changes nothing writes nothing', async () => {
    await store({ methods: ['email-code'], second: 'optional', idle: 43200, sso: false });
    expect((await loosen(['limits'])).status).toBe(200);
    expect(await stored()).toMatchObject({ idle: 43200, remember: 30, hours: 2160, version: 4 });
    const again = await loosen(['limits', 'secondFactor', 'methods', 'ssoRequired'], 4);
    expect(again).toMatchObject({ status: 200, data: { version: 4 } });
    expect(await stored()).toMatchObject({ methods: ['email-code'], version: 4 });
  });

  it('ends no session, and the workspace reads who dropped what', async () => {
    await store();
    const before = await sql('select id from auth.session where tenant_id = $1::uuid', [
      w.tenantId,
    ]);
    expect((await loosen(['secondFactor'])).status).toBe(200);
    expect(
      await sql('select id from auth.session where tenant_id = $1::uuid', [w.tenantId]),
    ).toEqual(before);
    const [row] = await rows(
      w,
      `select actor_user_id::text as who, actor_staff_id as staff, detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'signin.policy_set' order by at desc, id desc limit 1`,
    );
    expect(row).toMatchObject({
      who: w.members.admin.userId,
      staff: null,
      detail: {
        loosened: ['secondFactor'],
        old: { secondFactor: 'required' },
        new: { secondFactor: 'optional' },
      },
    });
  });

  it('refuses a stale version, a member without the grant, an old sign-in and an unknown part', async () => {
    // Signed in before the policy is stored, which accepts no emailed code.
    await rows(w, 'delete from tenant.signin_policy where tenant_id = $1::uuid');
    const old = await signInAs(w.members.viewer.email, w.host);
    await store();
    expect(await loosen(['methods'], 2)).toMatchObject({ status: 409, data: { code: 'CONFLICT' } });
    expect((await loosen(['methods'], 3, w.members.sales.session)).status).toBe(403);
    expect((await loosen([])).status).toBe(400);
    expect((await loosen(['breakGlass'])).status).toBe(400);
    await sql(
      `update auth.session set user_id = $2::uuid, authenticated_at = now() - interval '16 minutes'
        where user_id = $1::uuid
          and authenticated_at = (select max(authenticated_at) from auth.session
                                   where user_id = $1::uuid)`,
      [w.members.viewer.userId, w.members.admin.userId],
    );
    expect(await loosen(['methods'], 3, old)).toMatchObject({
      status: 403,
      data: { code: 'SIGNIN_REQUIRED', data: { reason: 'fresh' } },
    });
    expect(await stored()).toMatchObject({ version: 3 });
  });

  it('a support session needs a reason, and the workspace reads it beside the staff member', async () => {
    await store();
    const support = await supportSession();
    for (const reason of [undefined, '', '   ']) {
      expect(await loosen(['secondFactor'], 3, support, reason)).toMatchObject({
        status: 422,
        data: { data: { issues: [{ path: 'reason', code: 'required' }] } },
      });
    }
    expect(await loosen(['secondFactor'], 3, support, 'x'.repeat(501))).toMatchObject({
      status: 422,
      data: { data: { issues: [{ path: 'reason', code: 'too_long' }] } },
    });
    expect(await stored()).toMatchObject({ version: 3 });
    expect((await loosen(['secondFactor'], 3, support, ' Phone lost ')).status).toBe(200);
    const [row] = await rows(
      w,
      `select actor_staff_id::text as staff, detail from tenant.audit_log
        where tenant_id = $1::uuid and action = 'signin.policy_set' order by at desc, id desc limit 1`,
    );
    expect(row).toMatchObject({
      staff: expect.any(String),
      detail: { reason: 'Phone lost', loosened: ['secondFactor'] },
    });
  });

  it('is the way back into a workspace whose kept rule nobody can meet here', async () => {
    // No key is held and no passkey is deployed: the rule stays what it is, the emailed code is out.
    await store({ methods: ['passkey'], sso: false });
    const { email } = w.members.viewer;
    await expect(signInAs(email, w.host)).rejects.toThrow('answered 403');
    const support = await supportSession();
    expect((await loosen(['methods'], 3, support, 'Passkeys are off')).status).toBe(200);
    // Still required: a sign-in with the code alone is one for enrolling a second factor only.
    const pending = await signInAs(email, w.host);
    expect(await call('me.get', undefined, pending)).toMatchObject({
      status: 403,
      data: { code: 'SIGNIN_REQUIRED', data: { reason: 'second-factor' } },
    });
    expect((await loosen(['secondFactor'], 4, support, 'No authenticator')).status).toBe(200);
    expect((await call('me.get', undefined, await signInAs(email, w.host))).status).toBe(200);
  });

  it('answers in a read-only and in a shut workspace, as policyGet does', async () => {
    const overdue = (days: number | null) =>
      sql(
        `insert into platform.tenant_billing (tenant_id, past_due_since, updated_at)
         values ($1::uuid, now() - make_interval(days => $2::int), now())
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
        [w.tenantId, days],
      );
    try {
      for (const days of [15, 31]) {
        await store();
        await overdue(days);
        const late = testApp().as(w.members.admin.session, w.host);
        expect((await late.call('members.list')).status).toBe(days === 15 ? 200 : 402);
        expect((await late.call('signin.policyGet')).status, String(days)).toBe(200);
        const done = await late.call('signin.policyLoosen', { version: 3, drop: ['methods'] });
        expect(done.status, String(days)).toBe(200);
      }
    } finally {
      await overdue(null);
    }
  });
});
