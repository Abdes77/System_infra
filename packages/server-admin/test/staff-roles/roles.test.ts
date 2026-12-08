// The role procedures (T12AS04, docs/design/part-12.md 2.3 and 4.2): `staffRoles.list`, `save` and
// `remove` through the staff API with the real gate and handlers, as a real staff user whose rights
// `editorRights` reads; every refusal writes nothing and leaves no audit row; a success leaves one
// row with the full lists; a saved role is seen by the gate at once; rights are read fresh, never
// from the gate's cache. The last-manager rule and changes racing each other run in a scratch
// platform database (`scratch.ts`), where the managers can be counted.
import { STAFF_PERMISSIONS } from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { lastManagerLeft, lockStaffChanges, STAFF_CHANGE_LOCK_KEY } from '../../src/auth/index.ts';
import { removeStaffRole, saveStaffRole } from '../../src/procedures/staff-roles.ts';
import { clearStaffRoleCache } from '../../src/staff-roles.ts';
import { ADMIN_TEST_HOST, adminTestApp, createStaffUser } from '../../src/testing.ts';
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
  const key = `t12a-${name}-${suffix}`;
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
/** A real staff user of the role, and the fake session the test app carries for them. */
async function editorOf(key: string) {
  const user = await createStaffUser(key);
  staffIds.push(user.staffId);
  return {
    ...user,
    session: { staffId: user.staffId, roleKey: key, secondFactor: true as const },
  };
}

type RoleRow = { key: string; name: string; permissions: string[]; version: number };
const roleRow = async (key: string): Promise<RoleRow | undefined> =>
  (
    await sql<RoleRow>('select key, name, permissions, version from staff.roles where key = $1', [
      key,
    ])
  )[0];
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

describe('staffRoles through the staff API', () => {
  let editor: Awaited<ReturnType<typeof editorOf>>;
  let app: ReturnType<typeof adminTestApp>;

  beforeAll(async () => {
    // Every permission by its row, without being `owner`.
    editor = await editorOf(await insertRole('editor', STAFF_PERMISSIONS));
    app = adminTestApp({ session: editor.session });
  });
  beforeEach(() => clearStaffRoleCache());

  it('lists every role with its user count, and owner with every permission', async () => {
    const res = await app.call('staffRoles.list', {});
    expect(res.status).toBe(200);
    const data = res.data as {
      roles: { key: string; permissions: string[]; userCount: number; version: number }[];
      permissions: string[];
    };
    expect(data.permissions).toEqual([...STAFF_PERMISSIONS]);
    const byKey = new Map(data.roles.map((r) => [r.key, r]));
    expect(byKey.get('owner')?.permissions).toEqual([...STAFF_PERMISSIONS]);
    expect(byKey.get('support')?.permissions).toContain('tenants.read');
    expect(byKey.get(editor.roleKey)).toMatchObject({ userCount: 1, version: 1 });
    // A read: no audit row.
    expect(await auditRows(editor.staffId)).toEqual([]);
  });

  it('creates, updates with the right version, refuses a stale one, and removes', async () => {
    const key = roleKey('crud');
    const before = (await auditRows(editor.staffId)).length;

    const created = await app.call('staffRoles.save', {
      key,
      name: ' Sales lead ',
      description: 'Reads tenants',
      permissions: ['usage.read', 'tenants.read', 'usage.read'],
    });
    expect(created.status, JSON.stringify(created.data)).toBe(200);
    expect(created.data).toEqual({
      key,
      name: 'Sales lead',
      description: 'Reads tenants',
      permissions: ['tenants.read', 'usage.read'],
      version: 1,
      userCount: 0,
    });
    expect(await roleRow(key)).toMatchObject({
      version: 1,
      permissions: ['tenants.read', 'usage.read'],
    });
    const [updatedBy] = await sql<{ updated_by: string }>(
      'select updated_by::text as updated_by from staff.roles where key = $1',
      [key],
    );
    expect(updatedBy?.updated_by).toBe(editor.staffId);

    const updated = await app.call('staffRoles.save', {
      key,
      name: 'Sales lead',
      permissions: ['tenants.read'],
      version: 1,
    });
    expect(updated.status, JSON.stringify(updated.data)).toBe(200);
    expect(updated.data).toMatchObject({
      version: 2,
      permissions: ['tenants.read'],
      description: 'Reads tenants',
    });

    const stale = await app.call('staffRoles.save', {
      key,
      name: 'Other',
      permissions: ['usage.read'],
      version: 1,
    });
    expect(stale.status).toBe(409);
    expect(stale.data).toMatchObject({ code: 'CONFLICT' });
    expect(await roleRow(key)).toMatchObject({ name: 'Sales lead', version: 2 });

    const removed = await app.call('staffRoles.remove', { key });
    expect(removed.status).toBe(200);
    expect(removed.data).toEqual({ key });
    expect(await roleRow(key)).toBeUndefined();

    const rows = (await auditRows(editor.staffId)).slice(before);
    expect(rows.map((r) => r.action)).toEqual([
      'staffRoles.save',
      'staffRoles.save',
      'staffRoles.remove',
    ]);
    expect(rows.map((r) => r.target)).toEqual([`key:${key}`, `key:${key}`, `key:${key}`]);
    expect(rows[0]?.detail).toMatchObject({
      before: null,
      after: { permissions: ['tenants.read', 'usage.read'] },
    });
    expect(rows[1]?.detail).toMatchObject({
      before: { name: 'Sales lead', permissions: ['tenants.read', 'usage.read'] },
      after: { permissions: ['tenants.read'] },
    });
    expect(rows[2]?.detail).toMatchObject({
      before: { name: 'Sales lead', permissions: ['tenants.read'] },
      after: null,
    });
  });

  it('keeps the full lists in the audit row when more than 20 names were sent', async () => {
    const key = roleKey('wide');
    const sent = [...STAFF_PERMISSIONS, ...STAFF_PERMISSIONS.slice(0, 10)];
    expect(sent.length).toBeGreaterThan(20);
    const before = (await auditRows(editor.staffId)).length;
    const res = await app.call('staffRoles.save', { key, name: 'Wide', permissions: sent });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const [row] = (await auditRows(editor.staffId)).slice(before);
    // The input summary cuts the list; `after` holds it whole, each name once.
    expect(row?.detail.input).toMatchObject({ permissions: `[${sent.length} items]` });
    expect(row?.detail.after).toEqual({ permissions: [...STAFF_PERMISSIONS] });

    const shrink = await app.call('staffRoles.save', {
      key,
      name: 'Wide',
      permissions: [...STAFF_PERMISSIONS.slice(0, 2), ...STAFF_PERMISSIONS.slice(0, 2)],
      version: 1,
    });
    expect(shrink.status).toBe(200);
    const [second] = (await auditRows(editor.staffId)).slice(before + 1);
    expect(second?.detail.before).toEqual({ name: 'Wide', permissions: [...STAFF_PERMISSIONS] });
    expect(second?.detail.after).toEqual({ permissions: STAFF_PERMISSIONS.slice(0, 2) });
  });

  it('refuses each malformed or forbidden change with nothing written and no audit row', async () => {
    const held = await insertRole('held', ['tenants.read', 'tenants.write']);
    const lesserRole = await insertRole('lesser', ['staff.manage', 'tenants.read', 'usage.read']);
    const lesser = await editorOf(lesserRole);
    const banned = await editorOf(await insertRole('banned', ['usage.read']));
    await sql('update staff."user" set banned = true where id = $1', [banned.staffId]);
    const lesserApp = adminTestApp({ session: lesser.session });
    const fresh = roleKey('never');

    const editorAudit = (await auditRows(editor.staffId)).length;
    const ownerBefore = await roleRow('owner');
    const cases: [ReturnType<typeof adminTestApp>, string, unknown, number, unknown][] = [
      [
        app,
        'staffRoles.save',
        { key: 'Bad Key', name: 'x', permissions: [] },
        422,
        [{ path: 'key', code: 'invalid_key' }],
      ],
      [
        app,
        'staffRoles.save',
        { key: fresh, name: '  ', permissions: [] },
        422,
        [{ path: 'name', code: 'required' }],
      ],
      [
        app,
        'staffRoles.save',
        { key: fresh, name: 'N', permissions: ['tenants.delete'] },
        422,
        [{ path: 'permissions', code: 'unknown_permission' }],
      ],
      [app, 'staffRoles.remove', { key: 'x' }, 422, [{ path: 'key', code: 'invalid_key' }]],
      [
        app,
        'staffRoles.save',
        { key: 'owner', name: 'Owner', permissions: [] },
        422,
        [{ path: 'key', code: 'owner_fixed' }],
      ],
      [
        app,
        'staffRoles.save',
        { key: 'owner', name: 'Owner', permissions: [], version: ownerBefore?.version },
        422,
        [{ path: 'key', code: 'owner_fixed' }],
      ],
      [app, 'staffRoles.remove', { key: 'owner' }, 422, [{ path: 'key', code: 'owner_fixed' }]],
      [
        app,
        'staffRoles.save',
        { key: held, name: 'Again', permissions: [] },
        422,
        [{ path: 'key', code: 'key_taken' }],
      ],
      [
        app,
        'staffRoles.save',
        { key: roleKey('ghost'), name: 'Ghost', permissions: [], version: 1 },
        404,
        undefined,
      ],
      [app, 'staffRoles.remove', { key: roleKey('ghost2') }, 404, undefined],
      [app, 'staffRoles.remove', { key: banned.roleKey }, 422, [{ path: 'key', code: 'in_use' }]],
      // The lesser manager: cannot give what it lacks, nor strip or remove a stronger role.
      [
        lesserApp,
        'staffRoles.save',
        { key: fresh, name: 'N', permissions: ['tenants.write'] },
        422,
        [{ path: 'permissions', code: 'exceeds_own_rights' }],
      ],
      [
        lesserApp,
        'staffRoles.save',
        { key: held, name: 'held', permissions: ['tenants.read'], version: 1 },
        422,
        [{ path: 'permissions', code: 'exceeds_own_rights' }],
      ],
      [
        lesserApp,
        'staffRoles.remove',
        { key: held },
        422,
        [{ path: 'key', code: 'exceeds_own_rights' }],
      ],
    ];
    for (const [who, procedure, input, status, issues] of cases) {
      const res = await who.call(procedure, input);
      const label = `${procedure} ${JSON.stringify(input)}`;
      expect(res.status, `${label}: ${JSON.stringify(res.data)}`).toBe(status);
      if (issues) expect(issuesOf(res.data), label).toEqual(issues);
    }
    expect(await roleRow(fresh)).toBeUndefined();
    expect(await roleRow('owner')).toEqual(ownerBefore);
    expect(await roleRow(held)).toMatchObject({ name: held, version: 1 });
    expect(await roleRow(banned.roleKey)).toBeDefined();
    expect((await auditRows(editor.staffId)).length).toBe(editorAudit);
    expect(await auditRows(lesser.staffId)).toEqual([]);

    // A session whose role holds staff.manage but whose staff user does not exist: FORBIDDEN.
    const ghostApp = adminTestApp({
      session: { staffId: newId(), roleKey: editor.roleKey, secondFactor: true },
    });
    const ghost = await ghostApp.call('staffRoles.save', {
      key: fresh,
      name: 'N',
      permissions: [],
    });
    expect(ghost.status).toBe(403);
    expect(await roleRow(fresh)).toBeUndefined();
  });

  it('shows a saved role to the gate at once', async () => {
    const key = roleKey('seen');
    const holder = adminTestApp({
      session: { staffId: newId(), roleKey: key, secondFactor: true },
    });
    // No row yet: the key holds nothing, and the gate caches that.
    expect((await holder.call('tenants.list', {})).status).toBe(403);
    const res = await app.call('staffRoles.save', {
      key,
      name: 'Seen',
      permissions: ['tenants.read'],
    });
    expect(res.status).toBe(200);
    expect((await holder.call('tenants.list', {})).status).toBe(200);
    // And a removal at once too.
    expect((await app.call('staffRoles.remove', { key })).status).toBe(200);
    expect((await holder.call('tenants.list', {})).status).toBe(403);
  });

  it("judges the editor by fresh rights, not the gate's cached ones", async () => {
    const stale = await editorOf(await insertRole('stale', STAFF_PERMISSIONS));
    const staleApp = adminTestApp({ session: stale.session });
    const me = await staleApp.call('staff.me');
    expect((me.data as { permissions: string[] }).permissions).toContain('tenants.write');

    // Shrink the editor's own role behind the cache's back.
    await sql(
      `update staff.roles set permissions = array_remove(permissions, 'tenants.write') where key = $1`,
      [stale.roleKey],
    );
    const cached = await staleApp.call('staff.me');
    expect((cached.data as { permissions: string[] }).permissions).toContain('tenants.write');

    const key = roleKey('escalate');
    const res = await staleApp.call('staffRoles.save', {
      key,
      name: 'Escalate',
      permissions: ['tenants.write'],
    });
    expect(res.status).toBe(422);
    expect(issuesOf(res.data)).toEqual([{ path: 'permissions', code: 'exceeds_own_rights' }]);
    expect(await roleRow(key)).toBeUndefined();
    expect(await auditRows(stale.staffId)).toEqual([]);
  });

  it('takes the lock of staff changes before it decides', async () => {
    const key = roleKey('locked');
    const release = deferred<void>();
    const held = deferred<void>();
    const holder = authDb('admin').transaction(async (tx) => {
      await lockStaffChanges(tx);
      held.resolve();
      await release.promise;
    });
    try {
      await held.promise;
      const save = app.call('staffRoles.save', { key, name: 'Locked', permissions: [] });
      await waitUntilWaiting((text, params) => sql(text, params));
      // The waiter seen could be another test's: this request itself has not answered either.
      expect(await answeredWithin(save, 300)).toBe(false);
      expect(await roleRow(key)).toBeUndefined();
      release.resolve();
      await holder;
      expect((await save).status).toBe(200);
      expect(await roleRow(key)).toMatchObject({ version: 1 });
    } finally {
      release.resolve();
      await holder.catch(() => {});
    }
  }, 30_000);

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
        app.call('staffRoles.save', { key: 'x', name: 'x', permissions: ['x'] }),
        app.call('staffRoles.save', { key: roleKey('unlocked'), name: ' ', permissions: [] }),
        app.call('staffRoles.remove', { key: 'x' }),
      ];
      for (const call of calls) {
        expect(await answeredWithin(call, 5_000)).toBe(true);
        expect((await call).status).toBe(422);
      }
      expect(issuesOf((await calls[0])?.data)).toEqual([
        { path: 'key', code: 'invalid_key' },
        { path: 'permissions', code: 'unknown_permission' },
      ]);
      expect(issuesOf((await calls[1])?.data)).toEqual([{ path: 'name', code: 'required' }]);
      expect(issuesOf((await calls[2])?.data)).toEqual([{ path: 'key', code: 'invalid_key' }]);
    } finally {
      release.resolve();
      await holder.catch(() => {});
    }
  }, 30_000);

  it('names the role in the audit row of a change sent as a form', async () => {
    const key = roleKey('form');
    const before = (await auditRows(editor.staffId)).length;
    const form = new FormData();
    form.set('data', JSON.stringify({ json: { key, name: 'Form', permissions: ['usage.read'] } }));
    const res = await app.fetch(
      new Request(`https://${ADMIN_TEST_HOST}/api/rpc/staffRoles/save`, {
        method: 'POST',
        body: form,
      }),
    );
    expect(res.status).toBe(200);
    expect(await roleRow(key)).toMatchObject({ name: 'Form', permissions: ['usage.read'] });
    const rows = (await auditRows(editor.staffId)).slice(before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'staffRoles.save',
      target: `key:${key}`,
      detail: {
        input: { key, name: 'Form', permissions: ['usage.read'] },
        before: null,
        after: { permissions: ['usage.read'] },
      },
    });
  });

  it('saves and audits a name and description the database cannot store as sent', async () => {
    const key = roleKey('odd');
    const before = (await auditRows(editor.staffId)).length;
    // A NUL character (a text column and jsonb refuse it), half a surrogate pair (jsonb refuses
    // it), and a description whose audit summary is cut in the middle of a pair.
    const description = `${'x'.repeat(199)}\u{1F600} tail\u0000`;
    const created = await app.call('staffRoles.save', {
      key,
      name: ' Od\u0000d \ud83d!',
      description,
      permissions: ['usage.read'],
    });
    expect(created.status, JSON.stringify(created.data)).toBe(200);
    const stored = { name: 'Odd \uFFFD!', description: `${'x'.repeat(199)}\u{1F600} tail` };
    expect(created.data).toMatchObject(stored);
    const [row] = await sql<{ name: string; description: string }>(
      'select name, description from staff.roles where key = $1',
      [key],
    );
    expect(row).toEqual(stored);

    // A name of nothing but such characters is no name.
    const empty = await app.call('staffRoles.save', {
      key,
      name: ' \u0000 ',
      permissions: [],
      version: 1,
    });
    expect(empty.status).toBe(422);
    expect(issuesOf(empty.data)).toEqual([{ path: 'name', code: 'required' }]);

    const rows = (await auditRows(editor.staffId)).slice(before);
    expect(rows.map((r) => [r.action, r.target])).toEqual([['staffRoles.save', `key:${key}`]]);
    expect(rows[0]?.detail).toMatchObject({
      before: null,
      after: { permissions: ['usage.read'] },
      input: { name: ' Od\uFFFDd \uFFFD!', description: `${'x'.repeat(199)}\uFFFD…` },
    });
  });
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
    scratch = createScratchPlatform('roles');
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => {
    scratch?.drop();
    expect(scratchDatabases('roles')).toEqual([]);
  }, SCRATCH_TIMEOUT_MS);

  beforeEach(async () => {
    await query('delete from staff.two_factor', []);
    await query('delete from staff."user"', []);
    await query(`delete from staff.roles where key not in ('owner', 'support')`, []);
  });

  async function staffUser(roleKey: string | null, banned = false): Promise<string> {
    const id = newId();
    await query(
      `insert into staff."user" (id, name, email, role_key, banned) values ($1, $2, $3, $4, $5)`,
      [id, `User ${id.slice(-6)}`, `${id}@staff.test`, roleKey, banned],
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
  const rowOf = async (key: string) =>
    (
      await query<{ permissions: string[]; version: number }>(
        'select permissions, version from staff.roles where key = $1',
        [key],
      )
    )[0];

  /** Assigns a role to a user as the staff-user change will: refused when the role is gone. */
  async function assign(tx: SqlRunner, staffId: string, roleKey: string): Promise<string | null> {
    const found = await tx.query('select 1 from staff.roles where key = $1', [roleKey]);
    if (found.length === 0) return 'unknown_role';
    await tx.query('update staff."user" set role_key = $2 where id = $1', [staffId, roleKey]);
    return null;
  }
  /** Disables a user as the staff-user change will: refused when no manager would be left. */
  async function disable(tx: SqlRunner, staffId: string): Promise<string | null> {
    if (await lastManagerLeft(tx, { kind: 'disable', staffId })) return 'last_manager';
    await tx.query('update staff."user" set banned = true where id = $1', [staffId]);
    return null;
  }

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

  it('refuses taking staff.manage from the role of the last manager (last_manager)', async () => {
    await staffUser('owner', true);
    await role('lead', ['staff.manage', 'tenants.read']);
    const lead = await staffUser('lead');
    const strip = { key: 'lead', name: 'Lead', permissions: ['tenants.read'], version: 1 };
    const refused = await db().admin.transaction((tx) => saveStaffRole(tx, lead, strip));
    expect(refused).toEqual({
      ok: false,
      error: 'VALIDATION',
      issues: [{ path: 'permissions', code: 'last_manager' }],
    });
    expect(await rowOf('lead')).toEqual({
      permissions: ['staff.manage', 'tenants.read'],
      version: 1,
    });

    // With a second active manager the same change is allowed.
    await staffUser('owner');
    const done = await db().admin.transaction((tx) => saveStaffRole(tx, lead, strip));
    expect(done).toMatchObject({ ok: true, value: { version: 2, permissions: ['tenants.read'] } });
    expect(await rowOf('lead')).toEqual({ permissions: ['tenants.read'], version: 2 });
  });

  it('removing a role while it is being assigned: one clean refusal either way', async () => {
    const owner = await staffUser('owner');
    const user = await staffUser('support');
    await role('temp', ['usage.read']);

    // The assignment first: the removal waits, then finds the role in use.
    const [assigned, removed] = await race(
      (tx) => assign(tx, user, 'temp'),
      (tx) => removeStaffRole(tx, owner, { key: 'temp' }),
    );
    expect(assigned).toBeNull();
    expect(removed).toEqual({
      ok: false,
      error: 'VALIDATION',
      issues: [{ path: 'key', code: 'in_use' }],
    });
    expect(await rowOf('temp')).toBeDefined();

    // The removal first: the assignment waits, then finds the role gone.
    await query(`update staff."user" set role_key = 'support' where id = $1`, [user]);
    const [gone, late] = await race(
      (tx) => removeStaffRole(tx, owner, { key: 'temp' }),
      async (tx) => {
        await lockStaffChanges(tx);
        return assign(tx, user, 'temp');
      },
    );
    expect(gone).toMatchObject({ ok: true, value: { key: 'temp' } });
    expect(late).toBe('unknown_role');
    expect(await rowOf('temp')).toBeUndefined();
  }, 30_000);

  it("two managers taking staff.manage from each other's role: the second is no manager any more", async () => {
    await role('lead-a', ['staff.manage', 'tenants.read']);
    await role('lead-b', ['staff.manage', 'tenants.read']);
    const a = await staffUser('lead-a');
    const b = await staffUser('lead-b');
    const strip = (key: string) => ({ key, name: key, permissions: ['tenants.read'], version: 1 });

    // Both passed the gate as managers. The first commits; the second waited for the lock and is
    // judged by the rights it has then, so one manager is left.
    const [first, second] = await race(
      (tx) => saveStaffRole(tx, a, strip('lead-b')),
      (tx) => saveStaffRole(tx, b, strip('lead-a')),
    );
    expect(first).toMatchObject({ ok: true, value: { key: 'lead-b', version: 2 } });
    expect(second).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(await rowOf('lead-b')).toEqual({ permissions: ['tenants.read'], version: 2 });
    expect(await rowOf('lead-a')).toEqual({
      permissions: ['staff.manage', 'tenants.read'],
      version: 1,
    });

    // The same for a removal by the one who lost the right while waiting.
    await role('spare', ['tenants.read']);
    await query(
      `update staff.roles set permissions = '{staff.manage,tenants.read}' where key = 'lead-b'`,
      [],
    );
    const [stripped, removed] = await race(
      (tx) => saveStaffRole(tx, a, { ...strip('lead-b'), version: 2 }),
      (tx) => removeStaffRole(tx, b, { key: 'spare' }),
    );
    expect(stripped).toMatchObject({ ok: true });
    expect(removed).toEqual({ ok: false, error: 'FORBIDDEN' });
    expect(await rowOf('spare')).toBeDefined();
  }, 30_000);

  it('stripping staff.manage while the other manager is disabled: one clean refusal either way', async () => {
    await role('lead', ['staff.manage', 'tenants.read']);
    const strip = { key: 'lead', name: 'Lead', permissions: ['tenants.read'] };

    // The disable first: the strip waits, then would leave no manager.
    let other = await staffUser('owner');
    let lead = await staffUser('lead');
    const [disabled, stripped] = await race(
      (tx) => disable(tx, other),
      (tx) => saveStaffRole(tx, lead, { ...strip, version: 1 }),
    );
    expect(disabled).toBeNull();
    expect(stripped).toEqual({
      ok: false,
      error: 'VALIDATION',
      issues: [{ path: 'permissions', code: 'last_manager' }],
    });
    expect(await rowOf('lead')).toEqual({
      permissions: ['staff.manage', 'tenants.read'],
      version: 1,
    });

    // The strip first: the disable waits, then would leave no manager.
    await query('delete from staff."user"', []);
    other = await staffUser('owner');
    lead = await staffUser('lead');
    const [stripFirst, disableLate] = await race(
      (tx) => saveStaffRole(tx, lead, { ...strip, version: 1 }),
      async (tx) => {
        await lockStaffChanges(tx);
        return disable(tx, other);
      },
    );
    expect(stripFirst).toMatchObject({ ok: true, value: { version: 2 } });
    expect(disableLate).toBe('last_manager');
    expect(await rowOf('lead')).toEqual({ permissions: ['tenants.read'], version: 2 });
  }, 30_000);
});
