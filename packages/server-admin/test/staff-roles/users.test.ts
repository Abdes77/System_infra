// The staff-user procedures (T12AS05, docs/design/part-12.md 2.3, 2.4 and 4.2): `staffUsers.list`,
// `add`, `setRole` and `setDisabled` through the staff API with the real gate and handlers, as a
// real staff user whose rights `editorRights` reads. Every refusal writes nothing and leaves no
// audit row; a success leaves one row naming `staff:<id>`. A new role or a disable ends the
// person's staff sessions, and a disable or the loss of `support.signin` their support access in
// tenants. The last-manager rule and changes racing each other run in a scratch platform database
// (`scratch.ts`), where the managers can be counted. Every user and role here is made by the test.
import { STAFF_PERMISSIONS } from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { seedTenant, testApp } from '@erp/server/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { READ_ONLY_PROCEDURES } from '../../src/audit.ts';
import { STAFF_CHANGE_LOCK_KEY } from '../../src/auth/index.ts';
import { totpCode } from '../../src/auth/totp.ts';
import { removeStaffRole, saveStaffRole } from '../../src/procedures/staff-roles.ts';
import { applyStaffUserChange, changeStaffUser } from '../../src/procedures/staff-users.ts';
import { clearStaffRoleCache } from '../../src/staff-roles.ts';
import { lockStaffChanges } from '../../src/staff-rules.ts';
import {
  adminTestApp,
  createStaffUser,
  type StaffTestUser,
  signInStaff,
  signInWithEmailCode,
  staffApp,
  verifyAuthenticatorCode,
} from '../../src/testing.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
  scratchDatabases,
} from './scratch.ts';

const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

const suffix = Math.random().toString(36).slice(2, 10);
const keys: string[] = [];
const staffIds: string[] = [];
/** A unique role key of this run; every one is removed afterwards. */
const roleKey = (name: string): string => {
  const key = `t12u-${name}-${suffix}`;
  keys.push(key);
  return key;
};
/** A role of a unique key, inserted directly. */
async function insertRole(name: string, permissions: readonly string[]): Promise<string> {
  const key = roleKey(name);
  await sql('insert into staff.roles (key, name, permissions) values ($1, $1, $2::text[])', [
    key,
    [...permissions],
  ]);
  return key;
}
/** A real staff user of the role (kept for cleanup). */
async function userOf(key: string): Promise<StaffTestUser> {
  const user = await createStaffUser(key);
  staffIds.push(user.staffId);
  return user;
}
/** A real staff user of the role, and the fake session the test app carries for them. */
async function editorOf(key: string) {
  const user = await userOf(key);
  return {
    ...user,
    session: { staffId: user.staffId, roleKey: key, secondFactor: true as const },
  };
}
/** A real staff user of the role, signed in through both steps (kept for cleanup). */
async function signedIn(key: string) {
  const user = await signInStaff(key);
  staffIds.push(user.staffId);
  return user;
}

type UserRow = {
  id: string;
  email: string;
  role_key: string | null;
  banned: boolean | null;
  ban_reason: string | null;
  ban_expires: Date | null;
  two_factor_enabled: boolean | null;
};
const userRow = async (staffId: string): Promise<UserRow | undefined> =>
  (
    await sql<UserRow>(
      `select id::text as id, email, role_key, banned, ban_reason, ban_expires, two_factor_enabled
         from staff."user" where id = $1`,
      [staffId],
    )
  )[0];
const usersWithEmail = async (email: string): Promise<number> =>
  Number(
    (
      await sql<{ n: number }>(
        'select count(*)::int as n from staff."user" where lower(email) = lower($1)',
        [email],
      )
    )[0]?.n,
  );
const staffSessions = async (staffId: string): Promise<number> =>
  Number(
    (
      await sql<{ n: number }>('select count(*)::int as n from staff.session where user_id = $1', [
        staffId,
      ])
    )[0]?.n,
  );
type AuditRow = { action: string; target: string | null; detail: Record<string, unknown> };
const auditRows = (staffId: string): Promise<AuditRow[]> =>
  sql<AuditRow>(
    'select action, target, detail from platform.staff_audit where staff_id = $1 order by at, id',
    [staffId],
  );
const issuesOf = (data: unknown) => (data as { data?: { issues?: unknown } }).data?.issues;

afterAll(async () => {
  if (staffIds.length) {
    await sql('delete from staff.two_factor where user_id = any($1::uuid[])', [staffIds]);
    await sql('delete from staff."user" where id = any($1::uuid[])', [staffIds]);
  }
  if (keys.length) await sql('delete from staff.roles where key = any($1::text[])', [keys]);
});

/** The staff API with the real session provider (cookies of `signInStaff`). */
const real = staffApp();
const me = (cookie: string) => real.call('staff.me', undefined, cookie);

/** Signs a staff user in again through both steps; the status of `staff.me` with the cookie, or of the step that failed. */
async function signInAgain(user: StaffTestUser): Promise<number> {
  const first = await signInWithEmailCode(user.email);
  if (first.res.status !== 200 || first.body.twoFactorRedirect !== true) return first.res.status;
  const second = await verifyAuthenticatorCode(totpCode(user.totpSecret as string), first.cookie);
  if (second.res.status !== 200) return second.res.status;
  return (await me(second.cookie)).status;
}

describe('staffUsers through the staff API', () => {
  let editor: Awaited<ReturnType<typeof editorOf>>;
  let app: ReturnType<typeof adminTestApp>;
  /** A role that reads tenants and nothing else. */
  let reader: string;

  beforeAll(async () => {
    // Every permission by its row, without being `owner`.
    editor = await editorOf(await insertRole('editor', STAFF_PERMISSIONS));
    app = adminTestApp({ session: editor.session });
    reader = await insertRole('reader', ['tenants.read']);
  });
  beforeEach(() => clearStaffRoleCache());

  it('is read-only for list and audited for the four writes', () => {
    expect(READ_ONLY_PROCEDURES.has('staffUsers.list')).toBe(true);
    for (const p of ['add', 'setRole', 'setDisabled', 'openEnrolment'].map(
      (n) => `staffUsers.${n}`,
    )) {
      expect(READ_ONLY_PROCEDURES.has(p), p).toBe(false);
    }
  });

  it('lists every staff user with role, state and authenticator, and leaves no audit row', async () => {
    const res = await app.call('staffUsers.list', undefined);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const users = (res.data as { users: Record<string, unknown>[] }).users;
    const mine = users.find((u) => u.staffId === editor.staffId);
    expect(mine).toEqual({
      staffId: editor.staffId,
      name: editor.roleKey,
      email: editor.email,
      roleKey: editor.roleKey,
      disabled: false,
      twoFactor: true,
      createdAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
      enrolUntil: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
    });
    expect(await auditRows(editor.staffId)).toEqual([]);
  });

  it('adds a user without an authenticator, audited, and refuses the same address again', async () => {
    const local = `new.${newId().slice(-10)}`;
    const before = (await auditRows(editor.staffId)).length;
    const res = await app.call('staffUsers.add', {
      email: `  ${local.toUpperCase()}@Staff.Test `,
      name: ' New Person ',
      roleKey: reader,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { staffId } = res.data as { staffId: string };
    staffIds.push(staffId);
    expect(await userRow(staffId)).toMatchObject({
      email: `${local}@staff.test`,
      role_key: reader,
      two_factor_enabled: false,
      banned: false,
    });
    const [twoFactor] = await sql<{ n: number }>(
      'select count(*)::int as n from staff.two_factor where user_id = $1',
      [staffId],
    );
    expect(twoFactor?.n).toBe(0);
    const listed = (await app.call('staffUsers.list', undefined)).data as {
      users: { staffId: string; twoFactor: boolean; name: string; disabled: boolean }[];
    };
    expect(listed.users.find((u) => u.staffId === staffId)).toMatchObject({
      name: 'New Person',
      twoFactor: false,
      disabled: false,
    });

    const again = await app.call('staffUsers.add', {
      email: `${local}@STAFF.test`,
      name: 'Twin',
      roleKey: reader,
    });
    expect(again.status).toBe(422);
    expect(issuesOf(again.data)).toEqual([{ path: 'email', code: 'email_taken' }]);
    expect(await usersWithEmail(`${local}@staff.test`)).toBe(1);

    const rows = (await auditRows(editor.staffId)).slice(before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'staffUsers.add',
      target: `staff:${staffId}`,
      detail: { role: reader },
    });
  });

  it('refuses each malformed or forbidden change with nothing written and no audit row', async () => {
    const strong = await insertRole('strong', ['staff.manage', 'tenants.read', 'tenants.write']);
    const lesser = await editorOf(await insertRole('lesser', ['staff.manage', 'tenants.read']));
    const lesserApp = adminTestApp({ session: lesser.session });
    const weakTarget = await userOf(reader);
    const strongTarget = await userOf(strong);
    const fresh = `fresh.${newId().slice(-10)}@staff.test`;
    const ghostRole = roleKey('ghost');

    const editorAudit = (await auditRows(editor.staffId)).length;
    const snapshot = async () => [
      await userRow(editor.staffId),
      await userRow(lesser.staffId),
      await userRow(weakTarget.staffId),
      await userRow(strongTarget.staffId),
      await usersWithEmail(fresh),
    ];
    const before = await snapshot();

    type Case = [ReturnType<typeof adminTestApp>, string, unknown, number, unknown];
    const cases: Case[] = [
      [
        app,
        'staffUsers.add',
        { email: 'x', name: '  ', roleKey: reader },
        422,
        [
          { path: 'email', code: 'invalid_email' },
          { path: 'name', code: 'required' },
        ],
      ],
      [
        app,
        'staffUsers.setRole',
        { staffId: 'x', roleKey: reader },
        422,
        [{ path: 'staffId', code: 'invalid_id' }],
      ],
      [
        app,
        'staffUsers.setDisabled',
        { staffId: 'x', disabled: true },
        422,
        [{ path: 'staffId', code: 'invalid_id' }],
      ],
      [
        app,
        'staffUsers.setRole',
        { staffId: editor.staffId, roleKey: reader },
        422,
        [{ path: 'staffId', code: 'own_account' }],
      ],
      [
        app,
        'staffUsers.setDisabled',
        { staffId: editor.staffId.toUpperCase(), disabled: true },
        422,
        [{ path: 'staffId', code: 'own_account' }],
      ],
      [
        app,
        'staffUsers.add',
        { email: fresh, name: 'N', roleKey: ghostRole },
        422,
        [{ path: 'roleKey', code: 'unknown_role' }],
      ],
      [
        app,
        'staffUsers.setRole',
        { staffId: weakTarget.staffId, roleKey: ghostRole },
        422,
        [{ path: 'roleKey', code: 'unknown_role' }],
      ],
      [app, 'staffUsers.setRole', { staffId: newId(), roleKey: reader }, 404, undefined],
      [app, 'staffUsers.setDisabled', { staffId: newId(), disabled: true }, 404, undefined],
      [
        app,
        'staffUsers.add',
        { email: editor.email.toUpperCase(), name: 'Twin', roleKey: reader },
        422,
        [{ path: 'email', code: 'email_taken' }],
      ],
      // The lesser manager: cannot give a role it does not cover, nor demote, disable or enable a
      // stronger person.
      [
        lesserApp,
        'staffUsers.add',
        { email: fresh, name: 'N', roleKey: strong },
        422,
        [{ path: 'roleKey', code: 'exceeds_own_rights' }],
      ],
      [
        lesserApp,
        'staffUsers.setRole',
        { staffId: weakTarget.staffId, roleKey: strong },
        422,
        [{ path: 'roleKey', code: 'exceeds_own_rights' }],
      ],
      [
        lesserApp,
        'staffUsers.setRole',
        { staffId: strongTarget.staffId, roleKey: reader },
        422,
        [{ path: 'staffId', code: 'exceeds_own_rights' }],
      ],
      [
        lesserApp,
        'staffUsers.setDisabled',
        { staffId: strongTarget.staffId, disabled: true },
        422,
        [{ path: 'staffId', code: 'exceeds_own_rights' }],
      ],
      [
        lesserApp,
        'staffUsers.setDisabled',
        { staffId: strongTarget.staffId, disabled: false },
        422,
        [{ path: 'staffId', code: 'exceeds_own_rights' }],
      ],
    ];
    for (const [who, procedure, input, status, issues] of cases) {
      const res = await who.call(procedure, input);
      const label = `${procedure} ${JSON.stringify(input)}`;
      expect(res.status, `${label}: ${JSON.stringify(res.data)}`).toBe(status);
      if (issues) expect(issuesOf(res.data), label).toEqual(issues);
    }
    expect(await snapshot()).toEqual(before);
    expect((await auditRows(editor.staffId)).length).toBe(editorAudit);
    expect(await auditRows(lesser.staffId)).toEqual([]);

    // A session whose role holds staff.manage but whose staff user does not exist: FORBIDDEN.
    const ghost = adminTestApp({
      session: { staffId: newId(), roleKey: editor.roleKey, secondFactor: true },
    });
    const refused = await ghost.call('staffUsers.setDisabled', {
      staffId: weakTarget.staffId,
      disabled: true,
    });
    expect(refused.status).toBe(403);
    expect(await userRow(weakTarget.staffId)).toEqual(before[2]);
  });

  it('cleans or refuses an address, a name and a role key the database cannot store as sent', async () => {
    const target = await userOf(reader);
    const tail = newId().slice(-10);
    const fresh = (local: string) => `${local}.${tail}@staff.test`;
    const before = (await auditRows(editor.staffId)).length;

    // A NUL character (a text column refuses it) and half a surrogate pair (the driver would
    // store another character for it) in the name: stored like a role's name, without the first
    // and with U+FFFD for the second.
    const added = await app.call('staffUsers.add', {
      email: fresh('odd'),
      name: ' Od\u0000d \ud83d! ',
      roleKey: reader,
    });
    expect(added.status, JSON.stringify(added.data)).toBe(200);
    const { staffId } = added.data as { staffId: string };
    staffIds.push(staffId);
    const [stored] = await sql<{ name: string; email: string }>(
      'select name, email from staff."user" where id = $1',
      [staffId],
    );
    expect(stored).toEqual({ name: 'Odd �!', email: fresh('odd') });

    // Refused with the code of the field, never an error of the database after the lock.
    const refusals: [string, unknown, unknown][] = [
      [
        'staffUsers.add',
        { email: fresh('nul\u0000'), name: 'N', roleKey: reader },
        [{ path: 'email', code: 'invalid_email' }],
      ],
      [
        'staffUsers.add',
        { email: fresh('bell\u0007'), name: 'N', roleKey: reader },
        [{ path: 'email', code: 'invalid_email' }],
      ],
      [
        'staffUsers.add',
        { email: fresh('c1\u0085'), name: 'N', roleKey: reader },
        [{ path: 'email', code: 'invalid_email' }],
      ],
      [
        'staffUsers.add',
        { email: fresh('half\ud83d'), name: 'N', roleKey: reader },
        [{ path: 'email', code: 'invalid_email' }],
      ],
      [
        'staffUsers.add',
        { email: fresh('noname'), name: ' \u0000 ', roleKey: reader },
        [{ path: 'name', code: 'required' }],
      ],
      [
        'staffUsers.add',
        { email: fresh('nulrole'), name: 'N', roleKey: `${reader}\u0000` },
        [{ path: 'roleKey', code: 'unknown_role' }],
      ],
      [
        'staffUsers.add',
        { email: fresh('halfrole'), name: 'N', roleKey: `${reader}\ud83d` },
        [{ path: 'roleKey', code: 'unknown_role' }],
      ],
      [
        'staffUsers.setRole',
        { staffId: target.staffId, roleKey: `${reader}\u0000` },
        [{ path: 'roleKey', code: 'unknown_role' }],
      ],
      // The own account is still refused first.
      [
        'staffUsers.setRole',
        { staffId: editor.staffId, roleKey: '\u0000' },
        [{ path: 'staffId', code: 'own_account' }],
      ],
    ];
    for (const [procedure, input, issues] of refusals) {
      const res = await app.call(procedure, input);
      const label = `${procedure} ${JSON.stringify(input)}`;
      expect(res.status, `${label}: ${JSON.stringify(res.data)}`).toBe(422);
      expect(issuesOf(res.data), label).toEqual(issues);
    }
    const [left] = await sql<{ n: number }>(
      'select count(*)::int as n from staff."user" where email like $1',
      [`%.${tail}@staff.test`],
    );
    expect(left?.n).toBe(1);
    expect(await userRow(target.staffId)).toMatchObject({ role_key: reader });

    // One audit row, of the one success; its input summary is the input as sent, made storable.
    const rows = (await auditRows(editor.staffId)).slice(before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'staffUsers.add',
      target: `staff:${staffId}`,
      detail: { role: reader, input: { name: ' Od�d �! ', email: fresh('odd') } },
    });
  });

  it('refuses malformed input without waiting for the lock of staff changes', async () => {
    const release = deferred<void>();
    const held = deferred<void>();
    const holder = authDb('admin').transaction(async (tx) => {
      await lockStaffChanges(tx);
      held.resolve();
      await release.promise;
    });
    try {
      await held.promise;
      // The placeholder input of the coverage and isolation tests, and each code of step 1.
      const calls = [
        app.call('staffUsers.add', { email: 'x', name: 'x', roleKey: 'x' }),
        app.call('staffUsers.add', { email: 'x\u0000@staff.test', name: ' \u0000', roleKey: 'x' }),
        app.call('staffUsers.setRole', { staffId: 'x', roleKey: 'x' }),
        app.call('staffUsers.setDisabled', { staffId: 'x', disabled: true }),
      ];
      for (const call of calls) {
        expect(await answeredWithin(call, 5_000)).toBe(true);
        expect((await call).status).toBe(422);
      }
      expect(issuesOf((await calls[0])?.data)).toEqual([{ path: 'email', code: 'invalid_email' }]);
      expect(issuesOf((await calls[1])?.data)).toEqual([
        { path: 'email', code: 'invalid_email' },
        { path: 'name', code: 'required' },
      ]);
      expect(issuesOf((await calls[2])?.data)).toEqual([{ path: 'staffId', code: 'invalid_id' }]);
      expect(issuesOf((await calls[3])?.data)).toEqual([{ path: 'staffId', code: 'invalid_id' }]);
    } finally {
      release.resolve();
      await holder.catch(() => {});
    }
  }, 30_000);

  it('a new role ends the person’s staff sessions: 401 on the next call; audited', async () => {
    const target = await signedIn(await insertRole('moved', ['tenants.read']));
    expect((await me(target.cookie)).status).toBe(200);
    const before = (await auditRows(editor.staffId)).length;

    const res = await app.call('staffUsers.setRole', { staffId: target.staffId, roleKey: reader });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ staffId: target.staffId, roleKey: reader });
    expect((await me(target.cookie)).status).toBe(401);
    expect(await staffSessions(target.staffId)).toBe(0);
    expect(await userRow(target.staffId)).toMatchObject({ role_key: reader });

    const rows = (await auditRows(editor.staffId)).slice(before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'staffUsers.setRole',
      target: `staff:${target.staffId}`,
      detail: { fromRole: target.roleKey, toRole: reader },
    });
  });

  describe('disable and enable', () => {
    it('a disabled user is 401 at once and cannot sign in, ever; enabled again they can', async () => {
      const target = await signedIn(await insertRole('off', ['tenants.read']));
      expect((await me(target.cookie)).status).toBe(200);
      const before = (await auditRows(editor.staffId)).length;

      const off = await app.call('staffUsers.setDisabled', {
        staffId: target.staffId,
        disabled: true,
      });
      expect(off.status, JSON.stringify(off.data)).toBe(200);
      expect(off.data).toEqual({ staffId: target.staffId, disabled: true });
      expect((await me(target.cookie)).status).toBe(401);
      const row = await userRow(target.staffId);
      expect(row).toMatchObject({ banned: true, ban_expires: null });
      expect(row?.ban_reason).toContain(editor.staffId);

      expect(await signInAgain(target)).not.toBe(200);
      // A ban with an end that has passed is lifted by the sign-in library at the next sign-in;
      // this one has no end (`ban_expires` null), so no time lifts it. (The clock is not faked: a
      // faked clock would make the library clear every staff session's verification rows.)
      const lapsed = await userOf(target.roleKey);
      await sql(
        `update staff."user" set banned = true, ban_expires = now() - interval '1 minute'
          where id = $1`,
        [lapsed.staffId],
      );
      expect(await signInAgain(lapsed)).toBe(200);
      expect(await signInAgain(target)).not.toBe(200);
      expect(await staffSessions(target.staffId)).toBe(0);

      const on = await app.call('staffUsers.setDisabled', {
        staffId: target.staffId,
        disabled: false,
      });
      expect(on.status, JSON.stringify(on.data)).toBe(200);
      expect(await userRow(target.staffId)).toMatchObject({
        banned: false,
        ban_reason: null,
        ban_expires: null,
      });
      expect(await signInAgain(target)).toBe(200);

      const rows = (await auditRows(editor.staffId)).slice(before);
      expect(rows.map((r) => [r.action, r.target, r.detail.role, r.detail.disabled])).toEqual([
        ['staffUsers.setDisabled', `staff:${target.staffId}`, target.roleKey, true],
        ['staffUsers.setDisabled', `staff:${target.staffId}`, target.roleKey, false],
      ]);
    }, 30_000);

    it('a disable between the two steps of a sign-in: the authenticator code opens no session', async () => {
      const target = await userOf(await insertRole('half', ['tenants.read']));
      const first = await signInWithEmailCode(target.email);
      expect(first.res.status).toBe(200);
      expect(first.body.twoFactorRedirect).toBe(true);

      const off = await app.call('staffUsers.setDisabled', {
        staffId: target.staffId,
        disabled: true,
      });
      expect(off.status, JSON.stringify(off.data)).toBe(200);

      const second = await verifyAuthenticatorCode(
        totpCode(target.totpSecret as string),
        first.cookie,
      );
      expect(second.res.status).not.toBe(200);
      expect(await staffSessions(target.staffId)).toBe(0);
      expect((await me(second.cookie)).status).toBe(401);
      expect((await me(first.cookie)).status).toBe(401);
    }, 30_000);
  });

  describe('support access', () => {
    const memberEmail = `member.${newId().slice(-10)}@example.test`;
    let tenant: Awaited<ReturnType<typeof seedTenant>>;
    let signin: string;
    const client = testApp();

    beforeAll(async () => {
      tenant = await seedTenant({
        subdomain: `t12u${newId().slice(-10)}`,
        plan: 'standard',
        users: [memberEmail],
      });
      signin = await insertRole('signin', ['support.signin', 'tenants.read']);
    });

    /** A support link of the staff member into the tenant, as `support.start` gives it. */
    async function supportLink(staff: { cookie: string; staffId: string }): Promise<string> {
      const res = await real.call(
        'support.start',
        {
          tenantId: tenant.tenantId,
          userId: tenant.users[memberEmail],
          reason: 'Ticket',
          staffId: staff.staffId,
        },
        staff.cookie,
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const token = new URL((res.data as { url: string }).url).searchParams.get('token');
      return token as string;
    }
    const redeem = (token: string) =>
      client.as(null, tenant.host).get(`/api/handoff/redeem?token=${token}`);
    /** A staff member of `key` with an open support session and an unused hand-off. */
    async function supporter(key: string) {
      const staff = await signedIn(key);
      const used = await redeem(await supportLink(staff));
      expect(used.status).toBe(302);
      const tenantCookie = used.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
      const unused = await supportLink(staff);
      expect(await tenantMe(tenantCookie)).toBe(200);
      return { staff, tenantCookie, unused };
    }
    const tenantMe = async (cookie: string) =>
      (await client.as({ cookie }, tenant.host).call('me.get')).status;
    const ended = async (s: Awaited<ReturnType<typeof supporter>>) => {
      expect(await tenantMe(s.tenantCookie)).toBe(401);
      expect((await redeem(s.unused)).status).toBe(404);
    };

    it('a disable ends the open support session and the unused hand-off', async () => {
      const s = await supporter(signin);
      const res = await app.call('staffUsers.setDisabled', {
        staffId: s.staff.staffId,
        disabled: true,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      await ended(s);
    }, 30_000);

    it('a new role without support.signin ends it; one with it keeps it', async () => {
      const kept = await supporter(signin);
      const keeper = await insertRole('keeper', ['support.signin', 'usage.read']);
      const res = await app.call('staffUsers.setRole', {
        staffId: kept.staff.staffId,
        roleKey: keeper,
      });
      expect(res.status).toBe(200);
      expect(await tenantMe(kept.tenantCookie)).toBe(200);

      const s = await supporter(signin);
      const moved = await app.call('staffUsers.setRole', {
        staffId: s.staff.staffId,
        roleKey: reader,
      });
      expect(moved.status).toBe(200);
      await ended(s);
    }, 60_000);

    it('a role that loses support.signin ends the support access of every holder', async () => {
      const shared = await insertRole('shared', ['support.signin', 'tenants.read']);
      const a = await supporter(shared);
      const b = await supporter(shared);
      const other = await supporter(signin);
      const res = await app.call('staffRoles.save', {
        key: shared,
        name: 'Shared',
        permissions: ['tenants.read'],
        version: 1,
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      await ended(a);
      await ended(b);
      expect(await tenantMe(other.tenantCookie)).toBe(200);
    }, 60_000);
  });

  it("judges the editor by fresh rights, not the gate's cached ones", async () => {
    const stale = await editorOf(await insertRole('stale', STAFF_PERMISSIONS));
    const staleApp = adminTestApp({ session: stale.session });
    const cached = await staleApp.call('staff.me');
    expect((cached.data as { permissions: string[] }).permissions).toContain('tenants.write');
    const writer = await insertRole('writer', ['tenants.read', 'tenants.write']);
    const target = await userOf(reader);

    // Shrink the editor's own role behind the cache's back.
    await sql(
      `update staff.roles set permissions = array_remove(permissions, 'tenants.write') where key = $1`,
      [stale.roleKey],
    );
    const still = await staleApp.call('staff.me');
    expect((still.data as { permissions: string[] }).permissions).toContain('tenants.write');

    const res = await staleApp.call('staffUsers.setRole', {
      staffId: target.staffId,
      roleKey: writer,
    });
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'roleKey', code: 'exceeds_own_rights' }]);
    expect(await userRow(target.staffId)).toMatchObject({ role_key: reader });
    expect(await auditRows(stale.staffId)).toEqual([]);
  });

  it('takes the lock of staff changes before it decides', async () => {
    const target = await userOf(reader);
    const release = deferred<void>();
    const held = deferred<void>();
    const holder = authDb('admin').transaction(async (tx) => {
      await lockStaffChanges(tx);
      held.resolve();
      await release.promise;
    });
    try {
      await held.promise;
      const call = app.call('staffUsers.setDisabled', { staffId: target.staffId, disabled: true });
      await waitUntilWaiting((text, params) => sql(text, params));
      expect(await userRow(target.staffId)).toMatchObject({ banned: false });
      release.resolve();
      await holder;
      expect((await call).status).toBe(200);
      expect(await userRow(target.staffId)).toMatchObject({ banned: true });
    } finally {
      release.resolve();
      await holder.catch(() => {});
    }
  }, 30_000);
});

/** A promise with its resolve function. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** True when `promise` settled within `ms`. */
function answeredWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), ms);
  });
  const done = promise.then(
    () => true,
    () => true,
  );
  return Promise.race([done, late]).finally(() => clearTimeout(timer));
}

type Query = <R extends Record<string, unknown>>(text: string, params: unknown[]) => Promise<R[]>;

/** Polls `pg_locks` until a backend (`pid`, or any) waits for the lock of staff changes. */
async function waitUntilWaiting(query: Query, pid?: number, limitMs = 15_000): Promise<void> {
  const until = Date.now() + limitMs;
  for (;;) {
    const rows = await query<{ n: number }>(
      `select count(*)::int as n from pg_locks
        where ($1::int is null or pid = $1::int) and locktype = 'advisory' and not granted
          and ((classid::bigint << 32) | objid::bigint) = $2::bigint`,
      [pid ?? null, STAFF_CHANGE_LOCK_KEY.toString()],
    );
    if ((rows[0]?.n ?? 0) > 0) return;
    if (Date.now() > until) throw new Error('no backend was seen waiting for the lock');
    await new Promise((r) => setTimeout(r, 25));
  }
}

// ---------- the scratch platform database ----------

let scratch: ScratchPlatform | undefined;
const db = (): ScratchPlatform => {
  if (!scratch) throw new Error('no scratch database');
  return scratch;
};
const query: Query = (text, params) => db().admin.query(text, params);

describe('in a platform database of their own', () => {
  beforeAll(() => {
    scratch = createScratchPlatform('users');
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => {
    scratch?.drop();
    expect(scratchDatabases('users')).toEqual([]);
  }, SCRATCH_TIMEOUT_MS);

  beforeEach(async () => {
    await query('delete from staff.two_factor', []);
    await query('delete from staff."user"', []);
    await query(`delete from staff.roles where key not in ('owner', 'support')`, []);
  });

  async function staffUser(key: string | null, banned = false): Promise<string> {
    const id = newId();
    await query(
      `insert into staff."user" (id, name, email, role_key, banned) values ($1, $2, $3, $4, $5)`,
      [id, `User ${id.slice(-6)}`, `${id}@staff.test`, key, banned],
    );
    return id;
  }
  async function role(key: string, permissions: string[]): Promise<string> {
    await query('insert into staff.roles (key, name, permissions) values ($1, $1, $2::text[])', [
      key,
      permissions,
    ]);
    return key;
  }
  const userOfScratch = async (id: string) =>
    (
      await query<{ role_key: string | null; banned: boolean | null }>(
        'select role_key, banned from staff."user" where id = $1',
        [id],
      )
    )[0];
  const roleOf = async (key: string) =>
    (
      await query<{ permissions: string[]; version: number }>(
        'select permissions, version from staff.roles where key = $1',
        [key],
      )
    )[0];
  const inTx = <T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> => db().admin.transaction(fn);

  /**
   * Runs `first` in a transaction that takes the lock and stays open, then `second` in another that
   * is seen waiting for the lock before the first commits. Returns both results.
   */
  async function race<A, B>(
    first: (tx: SqlRunner) => Promise<A>,
    second: (tx: SqlRunner) => Promise<B>,
  ): Promise<[A, B]> {
    const applied = deferred<void>();
    const release = deferred<void>();
    const t1 = db().admin.transaction(async (tx) => {
      await lockStaffChanges(tx);
      const out = await first(tx);
      applied.resolve();
      await release.promise;
      return out;
    });
    try {
      await Promise.race([
        applied.promise,
        t1.then(() => {
          throw new Error('T1 ended before it was released');
        }),
      ]);
      const pid = deferred<number>();
      const t2 = db().admin.transaction(async (tx) => {
        const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
        pid.resolve(Number(row?.pid));
        return second(tx);
      });
      t2.catch(() => {});
      await waitUntilWaiting(query, await pid.promise);
      release.resolve();
      return [await t1, await t2];
    } finally {
      release.resolve();
      await t1.catch(() => {});
    }
  }

  it('refuses a new role or a disable that leaves no active manager (last_manager)', async () => {
    await staffUser('owner', true);
    await role('lead', ['staff.manage', 'tenants.read']);
    const lead = await staffUser('lead');
    // An editor is itself an active manager who is never the person changed, so through
    // `changeStaffUser` the rule can only hold; the step after the lock is given an editor whose
    // rights were read elsewhere (none of its own row) to reach it.
    const outsider = { staffId: newId(), rights: [...STAFF_PERMISSIONS] };
    const demote = await inTx(async (tx) => {
      await lockStaffChanges(tx);
      return applyStaffUserChange(tx, outsider, {
        kind: 'setRole',
        staffId: lead,
        roleKey: 'support',
      });
    });
    expect(demote).toEqual({
      ok: false,
      error: 'VALIDATION',
      issues: [{ path: 'roleKey', code: 'last_manager' }],
    });
    const disable = await inTx(async (tx) => {
      await lockStaffChanges(tx);
      return applyStaffUserChange(tx, outsider, {
        kind: 'setDisabled',
        staffId: lead,
        disabled: true,
      });
    });
    expect(disable).toEqual({
      ok: false,
      error: 'VALIDATION',
      issues: [{ path: 'disabled', code: 'last_manager' }],
    });
    expect(await userOfScratch(lead)).toEqual({ role_key: 'lead', banned: false });

    // Through `changeStaffUser`, with a second manager (who covers both roles) as the editor, both
    // are allowed.
    const second = await staffUser('owner');
    const demoted = await inTx((tx) =>
      changeStaffUser(tx, second, { kind: 'setRole', staffId: lead, roleKey: 'support' }),
    );
    expect(demoted).toMatchObject({ ok: true, staffId: lead });
    const back = await inTx((tx) =>
      changeStaffUser(tx, second, { kind: 'setRole', staffId: lead, roleKey: 'lead' }),
    );
    expect(back).toMatchObject({ ok: true });
    const disabled = await inTx((tx) =>
      changeStaffUser(tx, second, { kind: 'setDisabled', staffId: lead, disabled: true }),
    );
    expect(disabled).toMatchObject({ ok: true, detail: { role: 'lead', disabled: true } });
    // The one manager left cannot be demoted by the disabled one: no rights.
    const late = await inTx((tx) =>
      changeStaffUser(tx, lead, { kind: 'setRole', staffId: second, roleKey: 'support' }),
    );
    expect(late).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(await userOfScratch(second)).toEqual({ role_key: 'owner', banned: false });
  });

  it('two managers demoting each other: one wins, the other is refused cleanly', async () => {
    const a = await staffUser('owner');
    const b = await staffUser('owner');
    const [first, secondResult] = await race(
      (tx) => changeStaffUser(tx, a, { kind: 'setRole', staffId: b, roleKey: 'support' }),
      (tx) => changeStaffUser(tx, b, { kind: 'setRole', staffId: a, roleKey: 'support' }),
    );
    expect(first).toMatchObject({ ok: true, staffId: b });
    expect(secondResult).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(await userOfScratch(a)).toEqual({ role_key: 'owner', banned: false });
    expect(await userOfScratch(b)).toEqual({ role_key: 'support', banned: false });
  }, 30_000);

  it('adding a user with a role while the role is removed: one clean refusal either way', async () => {
    const owner = await staffUser('owner');
    await role('temp', ['usage.read']);
    const add = (email: string) => (tx: SqlRunner) =>
      changeStaffUser(tx, owner, { kind: 'add', email, name: 'Temp', roleKey: 'temp' });

    // The add first: the removal waits, then finds the role in use.
    const [added, removed] = await race(add('first@staff.test'), (tx) =>
      removeStaffRole(tx, owner, { key: 'temp' }),
    );
    expect(added).toMatchObject({ ok: true, detail: { role: 'temp' } });
    expect(removed).toEqual({
      ok: false,
      error: 'VALIDATION',
      issues: [{ path: 'key', code: 'in_use' }],
    });
    expect(await roleOf('temp')).toBeDefined();

    // The removal first: the add waits, then finds the role gone.
    await query(`delete from staff."user" where role_key = 'temp'`, []);
    const [gone, late] = await race(
      (tx) => removeStaffRole(tx, owner, { key: 'temp' }),
      add('second@staff.test'),
    );
    expect(gone).toMatchObject({ ok: true, value: { key: 'temp' } });
    expect(late).toEqual({
      ok: false,
      error: 'VALIDATION',
      issues: [{ path: 'roleKey', code: 'unknown_role' }],
    });
    const [left] = await query<{ n: number }>(
      `select count(*)::int as n from staff."user" where email = 'second@staff.test'`,
      [],
    );
    expect(left?.n).toBe(0);
  }, 30_000);

  it('disabling a manager while staff.manage is stripped: one clean refusal either way', async () => {
    await role('lead', ['staff.manage', 'tenants.read']);
    // A peer role with the same rights: each manager covers the other.
    await role('peer', ['staff.manage', 'tenants.read']);
    const strip = { key: 'lead', name: 'Lead', permissions: ['tenants.read'], version: 1 };

    // The disable first: the strip waits, then would leave no manager.
    let other = await staffUser('peer');
    let lead = await staffUser('lead');
    const [disabled, stripped] = await race(
      (tx) => changeStaffUser(tx, lead, { kind: 'setDisabled', staffId: other, disabled: true }),
      (tx) => saveStaffRole(tx, lead, strip),
    );
    expect(disabled).toMatchObject({ ok: true, staffId: other });
    expect(stripped).toEqual({
      ok: false,
      error: 'VALIDATION',
      issues: [{ path: 'permissions', code: 'last_manager' }],
    });
    expect(await roleOf('lead')).toEqual({
      permissions: ['staff.manage', 'tenants.read'],
      version: 1,
    });

    // The strip first: the disable waits, then its editor no longer manages anyone.
    await query('delete from staff."user"', []);
    other = await staffUser('peer');
    lead = await staffUser('lead');
    const [stripFirst, disableLate] = await race(
      (tx) => saveStaffRole(tx, other, strip),
      (tx) => changeStaffUser(tx, lead, { kind: 'setDisabled', staffId: other, disabled: true }),
    );
    expect(stripFirst).toMatchObject({ ok: true, value: { version: 2 } });
    expect(disableLate).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(await userOfScratch(other)).toEqual({ role_key: 'peer', banned: false });
  }, 30_000);
});
