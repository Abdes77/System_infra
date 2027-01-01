// `databases.list` and `databases.update` of the staff API (TS6BS13, Q30.30; docs/design/part-30.md
// 2.13 and 4.2): what a row of the registry shows, the status of its schema against the other
// rows, every refusal with nothing changed and no audit row, one audit row per update, who may
// call them, and that no answer holds a database URL or a sealed value.
//
// The rows stand in the shared test platform database: ids and a region of this file's own and
// `accepts_new` false, so no tenant of another test is placed there. The list also answers the
// rows of other tests; only this file's own are looked at. No other file writes
// `platform.database_versions` there, so this file's row `ref` is the one with the most files.
import { randomBytes } from 'node:crypto';
import type { DatabaseEntry } from '@erp/api-contract-admin';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commandEnv, loadDbEnv } from '../../db/src/env.ts';
import { connect } from '../../db/src/migrate.ts';
import { setDatabase } from '../../db/src/registry-write.ts';
import { credentialAad, sealSecret } from '../../db/src/seal.ts';
import { changesSomething, type StaffAuditEntry } from '../src/audit.ts';
import { adminTestApp, type StaffTestSession, signInStaff, staffApp } from '../src/testing.ts';

const run = `sdb${randomBytes(4).toString('hex')}`;
const REGION = `${run}-region`;
const id = (name: string): string => `${run}${name}`;
const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

const staff = staffApp();
let owner: StaffTestSession;
/** Every answer this file got, as text. */
const answers: string[] = [];
const heard = <T extends { data: unknown }>(res: T): T => {
  answers.push(JSON.stringify(res.data) ?? '');
  return res;
};
const call = async (path: string, input?: unknown) =>
  heard(await staff.call(path, input, owner.cookie));
const update = (name: string, change: Record<string, unknown>) =>
  call('databases.update', { id: id(name), ...change });

async function listed(): Promise<DatabaseEntry[]> {
  const res = await call('databases.list');
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { rows: DatabaseEntry[] }).rows.filter((r) => r.id.startsWith(run));
}
const entry = async (name: string) => (await listed()).find((r) => r.id === id(name));

async function addDatabase(name: string, columns: Record<string, unknown> = {}): Promise<void> {
  const all = { id: id(name), region: REGION, accepts_new: false, ...columns };
  const keys = Object.keys(all);
  await sql(
    `insert into platform.databases (${keys.join(', ')})
     values (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
    Object.values(all),
  );
}
const MOST = 1_000_000;
const addVersion = (name: string, applied: number, sha: string, at = '2026-12-01T00:00:00Z') =>
  sql(
    `insert into platform.database_versions (database_id, applied, latest, files_sha256, migrated_at)
     values ($1, $2, $3, $4, $5::timestamptz)`,
    [id(name), applied, `${name}_latest.sql`, sha, at],
  );

/** What a passed gate of `pnpm db:databases` leaves for staff. */
const addCheck = (name: string) =>
  sql('insert into platform.database_checks (database_id) values ($1)', [id(name)]);

/** `pnpm db:databases set --state <state>`: the operator's own way, not SQL past it. */
async function park(name: string, state: 'draining' | 'disabled'): Promise<void> {
  const owned = connect(loadDbEnv('migrator', commandEnv(undefined)).platformUrl);
  try {
    await setDatabase(owned, { id: id(name), state });
  } finally {
    await owned.end({ timeout: 5 });
  }
}

const stored = async (name: string) =>
  (await sql('select * from platform.databases where id = $1', [id(name)]))[0];
const auditOf = (name: string) =>
  sql<{ staff_id: string; action: string; detail: Record<string, unknown> }>(
    'select staff_id, action, detail from platform.staff_audit where target = $1 order by at, id',
    [`database:${id(name)}`],
  );

/** The update is refused with `reason`; the row is what it was and no audit row was written. */
async function refused(name: string, change: Record<string, unknown>, reason: string) {
  const before = await stored(name);
  const audits = (await auditOf(name)).length;
  const res = await update(name, change);
  const label = `${name} ${JSON.stringify(change)}: ${JSON.stringify(res.data)}`;
  expect(res.status, label).toBe(409);
  expect(res.data, label).toMatchObject({ code: 'CONFLICT', data: { reason } });
  expect(await stored(name), label).toEqual(before);
  expect((await auditOf(name)).length, label).toBe(audits);
}
async function accepted(name: string, change: Record<string, unknown>) {
  const res = await update(name, change);
  expect(res.status, `${name}: ${JSON.stringify(res.data)}`).toBe(200);
  expect(res.data).toEqual({ ok: true });
}

beforeAll(async () => {
  owner = await signInStaff('owner');
  await addDatabase('ref', { state: 'draining' });
  await addVersion('ref', MOST, `${run}-most`);
}, 60_000);

afterAll(async () => {
  const like = [`${run}%`];
  await sql(
    `delete from platform.tenant_domains where tenant_id in
       (select id from platform.tenants where database_id like $1)`,
    like,
  );
  await sql('delete from platform.tenants where database_id like $1', like);
  await sql('delete from platform.database_versions where database_id like $1', like);
  await sql('delete from platform.database_checks where database_id like $1', like);
  await sql('delete from platform.database_credentials where database_id like $1', like);
  await sql('delete from platform.databases where id like $1', like);
}, 60_000);

describe('databases.list', () => {
  it('answers each field of a row, and never the reference of its host', async () => {
    await addDatabase('full', {
      kind: 'dedicated',
      host: 'neon',
      state: 'draining',
      max_tenants: 1,
      max_bytes: '5000000000000',
      size_bytes: '6000000000',
      size_measured_at: '2026-12-02T03:04:05Z',
      touched_at: '2026-12-03T04:05:06Z',
      note: 'For one customer',
      provider_ref: { project: `${run}-project` },
    });
    await addVersion('full', MOST, `${run}-most`, '2026-11-30T01:02:03Z');
    expect(await entry('full')).toEqual({
      id: id('full'),
      kind: 'dedicated',
      host: 'neon',
      region: REGION,
      state: 'draining',
      acceptsNew: false,
      maxTenants: 1,
      maxBytes: 5_000_000_000_000,
      tenants: 0,
      sizeBytes: 6_000_000_000,
      sizeMeasuredAt: '2026-12-02T03:04:05.000Z',
      touchedAt: '2026-12-03T04:05:06.000Z',
      schema: {
        status: 'ok',
        applied: MOST,
        latest: 'full_latest.sql',
        migratedAt: '2026-11-30T01:02:03.000Z',
      },
      note: 'For one customer',
    });
    expect(answers.join('\n')).not.toContain(`${run}-project`);
  });

  it('answers null for what was never measured, touched, migrated or noted', async () => {
    await addDatabase('bare', { state: 'disabled' });
    expect(await entry('bare')).toMatchObject({
      kind: 'shared',
      host: 'postgres',
      sizeBytes: null,
      sizeMeasuredAt: null,
      touchedAt: null,
      schema: null,
      note: null,
    });
  });

  it('compares the schema with the row that has the most files: ok, behind, changed', async () => {
    for (const name of ['sok', 'sbehind', 'schanged'])
      await addDatabase(name, { state: 'disabled' });
    await addVersion('sok', MOST, `${run}-most`);
    await addVersion('sbehind', MOST - 1, `${run}-fewer`);
    await addVersion('schanged', MOST, `${run}-other`, '2026-11-01T00:00:00Z');
    const rows = new Map((await listed()).map((r) => [r.id, r.schema?.status]));
    expect(rows.get(id('ref'))).toBe('ok');
    expect(rows.get(id('sok'))).toBe('ok');
    expect(rows.get(id('sbehind'))).toBe('behind');
    expect(rows.get(id('schanged'))).toBe('changed');
  });

  it('takes the newest of two rows with the same number of files as the reference', async () => {
    await addDatabase('newest', { state: 'disabled' });
    await addVersion('newest', MOST, `${run}-newest`, '2026-12-20T00:00:00Z');
    try {
      expect((await entry('newest'))?.schema?.status).toBe('ok');
      expect((await entry('ref'))?.schema?.status).toBe('changed');
    } finally {
      await sql('delete from platform.database_versions where database_id = $1', [id('newest')]);
    }
    expect((await entry('ref'))?.schema?.status).toBe('ok');
  });

  it('answers the rows of every state, by id', async () => {
    const states = ['preparing', 'active', 'draining', 'disabled', 'retired'];
    for (const [i, state] of states.entries()) await addDatabase(`every${5 - i}`, { state });
    const rows = (await listed()).filter((r) => r.id.startsWith(id('every')));
    expect(rows.map((r) => [r.id, r.state])).toEqual(
      states.map((state, i) => [id(`every${5 - i}`), state]).reverse(),
    );
  });

  it('counts the tenants of any status', async () => {
    await addDatabase('counted', { kind: 'dedicated' });
    expect((await entry('counted'))?.tenants).toBe(0);
    await createTestTenant({ database: id('counted'), status: 'closed' });
    expect((await entry('counted'))?.tenants).toBe(1);
  });
});

describe('databases.update', () => {
  it('changes every setting, with one audit row of what they were and are', async () => {
    await addDatabase('all', { note: 'Old', updated_at: '2026-01-01T00:00:00Z' });
    await addVersion('all', MOST, `${run}-most`);
    await addCheck('all');
    const change = {
      acceptsNew: true,
      state: 'draining',
      maxTenants: 2_147_483_647,
      maxBytes: Number.MAX_SAFE_INTEGER,
      note: 'New',
    };
    await accepted('all', change);
    expect(await entry('all')).toMatchObject(change);
    expect((await stored('all'))?.updated_at).not.toEqual(new Date('2026-01-01T00:00:00Z'));
    const audits = await auditOf('all');
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ staff_id: owner.staffId, action: 'databases.update' });
    expect(audits[0]?.detail).toMatchObject({
      before: {
        acceptsNew: false,
        state: 'active',
        maxTenants: 2000,
        maxBytes: 1_099_511_627_776,
        note: 'Old',
      },
      after: change,
    });
  });

  it('names only the fields that changed in the audit row, and leaves the others', async () => {
    await addDatabase('some', { max_tenants: 7, updated_at: '2026-01-01T00:00:00Z' });
    await accepted('some', { maxTenants: 7, note: 'Only this' });
    await accepted('some', { maxTenants: 8 });
    const changedAt = (await stored('some'))?.updated_at;
    await accepted('some', { maxTenants: 8, state: 'active' });
    const audits = await auditOf('some');
    expect(audits.map((a) => [a.detail.before, a.detail.after])).toEqual([
      [{ note: null }, { note: 'Only this' }],
      [{ maxTenants: 7 }, { maxTenants: 8 }],
      [{}, {}],
    ]);
    // A call that changes nothing is audited and leaves the row as it was.
    expect((await stored('some'))?.updated_at).toEqual(changedAt);
    expect(await stored('some')).toMatchObject({ max_tenants: 8, note: 'Only this' });
  });

  it('stores a note the database could not hold as it is with U+FFFD in it', async () => {
    await addDatabase('note');
    await accepted('note', { note: 'a\u0000b\ud800c' });
    expect((await entry('note'))?.note).toBe('a\uFFFDb\uFFFDc');
  });

  it('refuses a note that holds the credentials of a URL, and repeats them nowhere', async () => {
    await addDatabase('noturl', { note: 'Old' });
    const before = await stored('noturl');
    const secret = `${run}pw`;
    for (const note of [
      `postgres://erp_client:${secret}@db.example.test/erp`,
      `see erp_client:${secret}@db.example.test`,
    ]) {
      const res = await update('noturl', { note, maxTenants: 9 });
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(res.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'note', code: 'holds_credentials' }] },
      });
      expect(JSON.stringify(res.data)).not.toContain(secret);
    }
    expect(await stored('noturl')).toEqual(before);
    expect(await auditOf('noturl')).toEqual([]);
    // A mail address is none.
    await accepted('noturl', { note: 'contact: ops@example.test, after 17:00' });
  });

  it('refuses an unknown id and an input without a change', async () => {
    for (const unknown of [id('nowhere'), 'x\u0000', '']) {
      const res = await call('databases.update', { id: unknown, note: 'x' });
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(res.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'id', code: 'unknown_database' }] },
      });
    }
    expect(await auditOf('nowhere')).toEqual([]);
    const before = await stored('ref');
    for (const change of [{}, { state: 'retired' }, { maxTenants: 0 }, { note: 'n'.repeat(501) }]) {
      const res = await update('ref', change);
      expect(res.status, JSON.stringify(change)).toBe(400);
      expect(res.data).toMatchObject({ code: 'BAD_REQUEST' });
    }
    expect(await stored('ref')).toEqual(before);
    expect(await auditOf('ref')).toEqual([]);
  });

  it('refuses to disable a database a tenant row points at (DATABASE_IN_USE)', async () => {
    await addDatabase('used', { kind: 'dedicated' });
    await createTestTenant({ database: id('used'), status: 'closed' });
    await refused('used', { state: 'disabled', note: 'gone' }, 'DATABASE_IN_USE');
    await accepted('used', { state: 'draining' });
    await refused('used', { state: 'disabled' }, 'DATABASE_IN_USE');
  });

  it('disables a database that an open move names, on either side', async () => {
    await addDatabase('left');
    await addDatabase('reached');
    const { tenantId } = await createTestTenant();
    const moveId = newId();
    // It was switched: the tenant lives elsewhere, and its old copy is not cleaned yet.
    await sql(
      `insert into platform.tenant_moves
         (id, tenant_id, from_database_id, to_database_id, state, window_at, reason)
       values ($1::uuid, $2::uuid, $3, $4, 'switched', now(), 'a test')`,
      [moveId, tenantId, id('left'), id('reached')],
    );
    try {
      for (const name of ['left', 'reached']) {
        // Lost, or in somebody else's hands: it leaves the work of every command over all databases.
        await accepted(name, { state: 'disabled', note: 'lost' });
        expect((await entry(name))?.state).toBe('disabled');
      }
      // The operator's command retires it, and only after the move (packages/db/test/copy/target-in-service.test.ts).
      await expect(
        sql(`update platform.databases set state = 'retired' where id = $1`, [id('left')]),
      ).rejects.toThrow('DATABASE_IN_MOVE');
    } finally {
      await sql('delete from platform.tenant_moves where id = $1::uuid', [moveId]);
    }
  });

  it('refuses to open a database that is being prepared (DATABASE_NOT_READY)', async () => {
    await addDatabase('prep', { state: 'preparing' });
    await addVersion('prep', MOST, `${run}-most`);
    for (const change of [
      { state: 'active' },
      { state: 'draining' },
      { acceptsNew: true },
      { acceptsNew: true, state: 'disabled' },
    ]) {
      await refused('prep', change, 'DATABASE_NOT_READY');
    }
    // The other settings are free.
    await accepted('prep', { acceptsNew: false, maxTenants: 3, note: 'Soon' });
    expect(await stored('prep')).toMatchObject({ state: 'preparing', max_tenants: 3 });
  });

  it('gives up a creation that broke off: preparing to disabled', async () => {
    await addDatabase('broke', { state: 'preparing' });
    await accepted('broke', { state: 'disabled' });
    expect((await stored('broke'))?.state).toBe('disabled');
    expect((await auditOf('broke')).map((a) => [a.detail.before, a.detail.after])).toEqual([
      [{ state: 'preparing' }, { state: 'disabled' }],
    ]);
    // It holds no migrated schema, so it does not come back this way.
    await refused('broke', { state: 'active' }, 'DATABASE_BEHIND');
  });

  it('a creation given up is not opened in two steps, also when its schema is ok', async () => {
    // It broke off after the migrations: at the look at its login roles, which staff cannot repeat.
    await addDatabase('twice', { state: 'preparing' });
    await addVersion('twice', MOST, `${run}-most`);
    await accepted('twice', { state: 'disabled' });
    // A later change that is not one of the state does not hide it.
    await accepted('twice', { note: 'Broke off' });
    for (const change of [{ state: 'active' }, { state: 'draining' }, { acceptsNew: true }]) {
      await refused('twice', change, 'DATABASE_NOT_READY');
    }
    // The operator's command has looked at it and opened it: from then on it is like any other.
    await sql(`update platform.databases set state = 'active' where id = $1`, [id('twice')]);
    await addCheck('twice');
    await accepted('twice', { state: 'disabled' });
    await accepted('twice', { state: 'active', acceptsNew: false });
    expect((await stored('twice'))?.state).toBe('active');
  });

  it('a creation the operator gave up is not opened by staff, although its schema is ok', async () => {
    await addDatabase('cli', { state: 'preparing' });
    await addVersion('cli', MOST, `${run}-most`);
    await park('cli', 'disabled');
    for (const change of [{ state: 'active' }, { state: 'draining' }, { acceptsNew: true }]) {
      await refused('cli', change, 'DATABASE_NOT_READY');
    }
    expect((await stored('cli'))?.state).toBe('disabled');
  });

  it('a database in draining that never passed the gate is not opened by staff, and is closed', async () => {
    await addDatabase('drain', { state: 'preparing' });
    await addVersion('drain', MOST, `${run}-most`);
    await expect(park('drain', 'draining')).rejects.toThrow(/_URL is not set$/);
    expect((await stored('drain'))?.state).toBe('preparing');
    // By SQL, past the command.
    await sql(`update platform.databases set state = 'draining' where id = $1`, [id('drain')]);
    await refused('drain', { state: 'active' }, 'DATABASE_NOT_READY');
    await refused('drain', { acceptsNew: true }, 'DATABASE_NOT_READY');
    await accepted('drain', { state: 'disabled' });
  });

  it('staff close a database whatever is known of it: no version, no passed gate, a credential that does not open', async () => {
    await addDatabase('shut', { accepts_new: true });
    await sql(
      `insert into platform.database_credentials (database_id, role, sealed, key_id)
       values ($1, 'client', 'x', 'gone')`,
      [id('shut')],
    );
    await accepted('shut', { acceptsNew: false });
    await accepted('shut', { state: 'draining' });
    await accepted('shut', { state: 'disabled' });
    await addDatabase('shut2', { accepts_new: true });
    await accepted('shut2', { state: 'disabled', acceptsNew: false });
    expect(await stored('shut2')).toMatchObject({ state: 'disabled', accepts_new: false });
  });

  it('refuses new tenants for an active database whose schema is not ok (DATABASE_BEHIND)', async () => {
    await addDatabase('open', { state: 'active' });
    await addCheck('open');
    await refused('open', { acceptsNew: true }, 'DATABASE_BEHIND');
    await addVersion('open', MOST - 1, `${run}-fewer`);
    await refused('open', { acceptsNew: true }, 'DATABASE_BEHIND');
    await sql(
      `update platform.database_versions set applied = $2, files_sha256 = $3 where database_id = $1`,
      [id('open'), MOST, `${run}-most`],
    );
    await accepted('open', { acceptsNew: true });
    // Open already: a call that changes nothing asks for nothing.
    await sql('delete from platform.database_checks where database_id = $1', [id('open')]);
    await accepted('open', { acceptsNew: true });
  });

  it('refuses every change of state of a retired database, also when its removal has begun', async () => {
    await addDatabase('retired', { state: 'retired' });
    await addDatabase('removing', { state: 'retired', provider_ref: { removing: 'true' } });
    for (const name of ['retired', 'removing']) {
      await addVersion(name, MOST, `${run}-most`);
      for (const state of ['active', 'draining', 'disabled']) {
        await refused(name, { state }, 'DATABASE_NOT_READY');
      }
      await refused(name, { acceptsNew: true }, 'DATABASE_NOT_READY');
      await accepted(name, { note: 'Retired in December' });
    }
    expect((await stored('removing'))?.provider_ref).toEqual({ removing: 'true' });
  });

  it('refuses a row with the mark of a removal whatever its state says', async () => {
    await addVersionedMark('mark1', 'disabled');
    await refused('mark1', { state: 'active' }, 'DATABASE_NOT_READY');
    await addVersionedMark('mark2', 'preparing');
    await refused('mark2', { state: 'disabled' }, 'DATABASE_NOT_READY');
  });

  it('never opens a database again that was lost for good in a move, whatever else speaks for it', async () => {
    await addDatabase('lost', { state: 'disabled' });
    await addVersion('lost', MOST, `${run}-most`);
    await addCheck('lost');
    await sql('update platform.databases set lost_at = now() where id = $1', [id('lost')]);
    for (const state of ['active', 'draining']) {
      await refused('lost', { state }, 'DATABASE_NOT_READY');
    }
    await refused('lost', { acceptsNew: true }, 'DATABASE_NOT_READY');
    await accepted('lost', { note: 'Lost in January' });
    expect((await stored('lost'))?.state).toBe('disabled');
  });

  it('judges the row as it is once its lock is free, not as it was before', async () => {
    await addDatabase('race');
    const res = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
        await c.query(
          `update platform.databases set state = 'retired', provider_ref = '{"removing":"true"}'
            where id = $1`,
          [id('race')],
        );
        const answer = update('race', { state: 'draining' });
        await expect
          .poll(
            async () =>
              (
                await sql('select 1 from pg_stat_activity where $1 = any(pg_blocking_pids(pid))', [
                  me?.pid,
                ])
              ).length,
            { timeout: 10_000 },
          )
          .toBe(1);
        await c.query('commit');
        return await answer;
      } catch (e) {
        await c.query('rollback');
        throw e;
      }
    });
    expect(res.status, JSON.stringify(res.data)).toBe(409);
    expect(res.data).toMatchObject({ data: { reason: 'DATABASE_NOT_READY' } });
    expect((await stored('race'))?.state).toBe('retired');
    expect(await auditOf('race')).toEqual([]);
  }, 30_000);

  it('refuses to take a disabled database back while its schema is not ok (DATABASE_BEHIND)', async () => {
    for (const name of ['bnone', 'bfewer', 'bother'])
      await addDatabase(name, { state: 'disabled' });
    await addVersion('bfewer', MOST - 1, `${run}-fewer`);
    await addVersion('bother', MOST, `${run}-other`, '2026-11-01T00:00:00Z');
    for (const name of ['bnone', 'bfewer', 'bother']) {
      await refused(name, { state: 'active' }, 'DATABASE_BEHIND');
      await refused(name, { state: 'draining' }, 'DATABASE_BEHIND');
      await accepted(name, { note: 'Migrate it first' });
    }
    await sql(
      `update platform.database_versions set applied = $2, files_sha256 = $3 where database_id = $1`,
      [id('bfewer'), MOST, `${run}-most`],
    );
    await addCheck('bfewer');
    await accepted('bfewer', { state: 'active' });
    await accepted('bfewer', { state: 'disabled' });
    await accepted('bfewer', { state: 'draining' });
    expect((await stored('bfewer'))?.state).toBe('draining');
  });
});

/** A migrated database whose removal has begun, in a state a removal does not leave it in. */
async function addVersionedMark(name: string, state: string): Promise<void> {
  await addDatabase(name, { state, provider_ref: { removing: 'true' } });
  await addVersion(name, MOST, `${run}-most`);
}

describe('who may call them', () => {
  const LIST = 'databases.list';
  const UPDATE = 'databases.update';
  const written: StaffAuditEntry[] = [];
  /** The answers of a role with these permissions (undefined: those of its seeded row). */
  async function statuses(roleKey: string | null, permissions?: readonly string[]) {
    const app = adminTestApp({
      session: roleKey === null ? null : { staffId: newId(), roleKey, secondFactor: true },
      ...(permissions ? { rolePermissions: () => permissions } : {}),
      audit: async (e) => void written.push(e),
    });
    const list = heard(await app.call(LIST));
    const change = heard(await app.call(UPDATE, { id: id('who'), note: `By ${roleKey}` }));
    return [list.status, change.status];
  }

  it('only the update is audited', () => {
    expect([changesSomething(LIST), changesSomething(UPDATE)]).toEqual([false, true]);
  });

  it('nobody without a session, support or a role without the names; a reader only reads', async () => {
    await addDatabase('who');
    expect(await statuses(null)).toEqual([401, 401]);
    expect(await statuses('support')).toEqual([403, 403]);
    expect(await statuses('custom', ['fleet.read', 'alerts.manage'])).toEqual([403, 403]);
    expect(await statuses('reader', ['databases.read'])).toEqual([200, 403]);
    expect(written).toEqual([]);
    expect((await stored('who'))?.note).toBeNull();
  });

  it('the owner passes both', async () => {
    expect(await statuses('owner')).toEqual([200, 200]);
    expect(written.map((e) => [e.procedure, e.target])).toContainEqual([
      UPDATE,
      `database:${id('who')}`,
    ]);
    expect((await stored('who'))?.note).toBe('By owner');
  });

  it('a support member signed in for real is refused both', async () => {
    const support = await signInStaff('support');
    for (const [path, input] of [
      [LIST, undefined],
      [UPDATE, { id: id('who'), note: 'x' }],
    ] as const) {
      expect(heard(await staff.call(path, input, support.cookie)).status, path).toBe(403);
    }
  });
});

describe('no secret in an answer', () => {
  it('no answer of this file holds a database URL or a sealed value', async () => {
    await addDatabase('sealed', { state: 'preparing' });
    const url = `postgresql://erp_client:${run}-password@db.example.test/erp`;
    const sealed = sealSecret(url, credentialAad(id('sealed'), 'client'), [
      { kid: 'k1', key: randomBytes(32) },
    ]);
    expect(sealed.startsWith('v1.')).toBe(true);
    await sql(
      `insert into platform.database_credentials (database_id, role, sealed, key_id)
       values ($1, 'client', $2, 'k1')`,
      [id('sealed'), sealed],
    );
    expect(await entry('sealed')).toBeDefined();
    await refused('sealed', { state: 'active' }, 'DATABASE_NOT_READY');
    await accepted('sealed', { note: 'Has a credential' });
    await accepted('sealed', { state: 'disabled' });
    await refused('sealed', { state: 'active' }, 'DATABASE_BEHIND');

    expect(answers.length).toBeGreaterThan(40);
    for (const text of answers) {
      for (const secret of ['postgres://', 'postgresql://', 'v1.', `${run}-password`]) {
        expect(text.includes(secret), `${secret} in ${text.slice(0, 200)}`).toBe(false);
      }
    }
  });
});
