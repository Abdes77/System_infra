// `moves.*` of the staff API (TS6DS11a; docs/design/part-30.md 4.4 and 5.4, case 10): the list and its
// paging, each rule of a schedule as its issue, a new window, both kinds of cancel with the runner as it
// is, the audit rows, and that a refusal writes nothing on the platform. Then the locks: two tenants
// scheduled to one target, and a cancel, a reschedule and a deletion of one tenant at the same moment,
// held at the row they all need until each of them waits.
// The databases are this file's own: the cases change the registry, and a move in a working state in the
// shared ones makes the owner tools of other test files refuse. After each case every answer of it is
// searched for a database URL and a sealed value.
import {
  AUDIT_LOG_SOURCE,
  authDb,
  getTenantDb,
  type MoveProblemCode,
  type MoveState,
  type SqlRunner,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil, withConn } from '@erp/db/testing';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import { type MoveRun, runMove } from '../../db/src/copy/index.ts';
import type { MoveRow } from '../../db/src/copy/rows.ts';
import { platformRunner } from '../../db/src/move-guard.ts';
import { endTenantPools } from '../../db/src/tenant-db.ts';
import {
  addMove,
  addRows,
  FAST,
  inRegions,
  moveOf,
  newRow,
  plantReady,
  scratchMulti,
  seeWorker,
  setMove,
} from '../../db/test/copy/kit.ts';
import { createMultiTenant } from '../../db/test/multi.ts';
import { deleteTenant } from '../src/lifecycle/delete.ts';
import { clearStaffRoleCache, tableRolePermissions } from '../src/staff-roles.ts';
import { setStaffTenantAccessForTests } from '../src/tenant-access.ts';
import { type AdminCallResult, adminTestApp } from '../src/testing.ts';

const multi = scratchMulti('staffmoves');
const HOUR = 60 * 60_000;
const STAFF_ID = newId();
const PROCEDURES = ['moves.list', 'moves.schedule', 'moves.reschedule', 'moves.cancel'] as const;
type Procedure = (typeof PROCEDURES)[number];

const appOf = (roleKey: string, staffId: string) =>
  adminTestApp({
    session: { staffId, roleKey, secondFactor: true },
    rolePermissions: tableRolePermissions(),
  });
const owner = appOf('owner', STAFF_ID);
const support = appOf('support', newId());

/** Every answer of the running case. */
let answers: string[] = [];
const asked = new Set<Procedure>();
async function call(
  procedure: Procedure,
  input: unknown,
  app: typeof owner = owner,
): Promise<AdminCallResult> {
  const answer = await app.call(procedure, input);
  asked.add(procedure);
  answers.push(JSON.stringify(answer));
  return answer;
}

beforeAll(() => {
  for (const [name, value] of Object.entries(multi.env)) vi.stubEnv(name, value as string);
});
beforeEach(() => {
  clearStaffRoleCache();
  answers = [];
});
afterEach(() => {
  setStaffTenantAccessForTests(null);
  for (const answer of answers) {
    expect(answer).not.toMatch(/postgres(ql)?:\/\//);
    expect(answer).not.toMatch(/\bv1\.[a-z0-9]/);
    expect(answer).not.toContain('hidden');
  }
});
afterAll(async () => {
  await endTenantPools();
  vi.unstubAllEnvs();
});

const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params), multi.env);
const tenantIn = async (id: 'main' | 'b' = 'main'): Promise<string> =>
  (await createMultiTenant(multi.env, id)).tenantId;
const inHours = (hours: number): string => new Date(Date.now() + hours * HOUR).toISOString();
const move = (id: string): Promise<MoveRow> => moveOf(multi.env, id);

/** Registers a database that nothing connects to, for the running test. */
function register(columns: Record<string, string> = {}): string {
  const id = `d${newId().replaceAll('-', '').slice(-12)}`;
  const all = { kind: `'shared'`, state: `'active'`, region: 'region', ...columns };
  onTestFinished(() => {
    multi.platform.psql(
      `delete from platform.tenant_moves where to_database_id = '${id}';
       delete from platform.databases where id = '${id}'`,
    );
  });
  multi.platform.psql(
    `insert into platform.databases (id, ${Object.keys(all).join(', ')})
     select '${id}', ${Object.values(all).join(', ')} from platform.databases where id = 'main'`,
  );
  return id;
}

/** Until the case ends, `main` and `b` are in `na`, and this process is the deployment of `na`. */
function inNorthAmerica(): void {
  inRegions(multi, { main: 'na', b: 'na' });
  onTestFinished(() => void vi.stubEnv('APP_REGION', ''));
  vi.stubEnv('APP_REGION', 'na');
}

const valid = (tenantId: string, more: Record<string, unknown> = {}) => ({
  tenantId,
  to: 'b',
  windowAt: inHours(49),
  reason: 'closer to its people',
  ...more,
});
async function scheduled(tenantId: string, more: Record<string, unknown> = {}): Promise<string> {
  const res = await call('moves.schedule', valid(tenantId, more));
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { id: string }).id;
}

/** Everything these procedures may write on the platform. */
const written = (): string =>
  multi.platform.psql(
    `select (select coalesce(string_agg(m::text, E'\\n' order by m.id), '')
               from platform.tenant_moves m), (select count(*) from platform.staff_audit)`,
  );
/** A call that is refused, and writes nothing on the platform; answers the `data` of the refusal. */
async function refused(procedure: Procedure, input: unknown, status: number): Promise<unknown> {
  const before = written();
  const res = await call(procedure, input);
  expect(res.status, JSON.stringify(res.data)).toBe(status);
  expect(written()).toBe(before);
  return (res.data as { data?: unknown }).data;
}
const issuesOf = async (procedure: Procedure, input: unknown) =>
  ((await refused(procedure, input, 422)) as { issues: { path: string; code: string }[] }).issues;

const auditOf = (tenantId: string) =>
  sql<{ action: string; staff: string; detail: Record<string, unknown> }>(
    `select action, staff_id::text as staff, detail - 'input' - 'requestId' as detail
       from platform.staff_audit where target = $1 order by at, id`,
    [`tenant:${tenantId}`],
  );

/** The `staff_access.*` rows of the tenant's own log. */
const looksInto = (tenantId: string): Promise<string[]> =>
  getTenantDb(tenantId, 'admin').read(async (tx) => {
    const rows = await tx.query<{ action: string }>(
      `select action from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.action like 'staff\\_access.%' order by a.at, a.id`,
      [tenantId],
    );
    return rows.map(({ action }) => action);
  });

/** One turn of the runner, without a pause. */
const turn = (id: string): Promise<MoveRun> =>
  runMove(id, { env: multi.env, wait: false, throttle: FAST, log: () => {} });

// ---------- the list ----------

type Listed = { id: string; state: string } & Record<string, unknown>;
type Page = { rows: Listed[]; nextCursor: string | null };
async function list(input: Record<string, unknown>): Promise<Page> {
  const res = await call('moves.list', input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Page;
}

describe('moves.list', () => {
  it('answers what the table of the design names, and no reason, cursor or staff member', async () => {
    const tenantId = await tenantIn();
    const id = await addMove(multi.env, tenantId, 'switched');
    await setMove(
      multi.env,
      id,
      `reason = 'postgres://hidden', window_at = '2027-01-31T21:00:00Z', expected_minutes = 4,
       created_at = '2027-01-01T10:00:00.123456Z', error = 'queue_not_rebuilt',
       cursor = '{"copy": {"from": "hidden", "url": "v1.k1.hidden"}}',
       stats = '{"tables": 90, "tablesDone": 12, "rowsCopied": 5000000000, "note": "hidden"}',
       read_only_started_at = '2027-01-31T21:00:00Z', read_only_ended_at = '2027-01-31T21:01:35Z'`,
    );
    const [tenant] = await sql<{ name: string }>(
      'select name from platform.tenants where id = $1::uuid',
      [tenantId],
    );
    expect(await list({ tenantId })).toEqual({
      rows: [
        {
          id,
          tenantId,
          tenantName: tenant?.name,
          from: 'main',
          to: 'b',
          state: 'switched',
          windowAt: '2027-01-31T21:00:00.000Z',
          expectedMinutes: 4,
          progress: { tables: 90, tablesDone: 12, rowsCopied: 5_000_000_000 },
          readOnlySeconds: 95,
          error: 'queue_not_rebuilt',
          createdAt: '2027-01-01T10:00:00.123Z',
        },
      ],
      nextCursor: null,
    });
  });

  it('answers zeros and nulls for a move nothing was done for, and in its window no seconds', async () => {
    const tenantId = await tenantIn();
    const id = await scheduled(tenantId);
    const nothing = {
      expectedMinutes: null,
      progress: { tables: 0, tablesDone: 0, rowsCopied: 0 },
      readOnlySeconds: null,
      error: null,
    };
    expect((await list({ tenantId })).rows).toEqual([expect.objectContaining(nothing)]);
    await setMove(multi.env, id, `state = 'read_only', read_only_started_at = now()`);
    expect((await list({ tenantId })).rows[0]).toMatchObject({ readOnlySeconds: null });
  });

  it('pages newest first, by the id within one moment, and filters by tenant and state', async () => {
    const tenantId = await tenantIn();
    const states: MoveState[] = ['done', 'aborted', 'failed', 'done', 'scheduled'];
    const made: string[] = [];
    for (const [n, state] of states.entries()) {
      const id = await addMove(multi.env, tenantId, state);
      made.push(id);
      // The second and the third in the same moment, the fourth a microsecond later.
      const at = ['10:00:00', '10:00:01', '10:00:01', '10:00:01.000001', '10:00:02'][n];
      await setMove(multi.env, id, `created_at = '2027-01-01T${at}Z'`);
    }
    const [first, second, third, fourth, fifth] = made as [string, string, string, string, string];
    const ordered = [fifth, fourth, ...[second, third].sort().reverse(), first];
    const seen: string[] = [];
    let cursor: string | null = null;
    const sizes: number[] = [];
    do {
      const page: Page = await list({ tenantId, limit: 2, ...(cursor ? { cursor } : {}) });
      seen.push(...page.rows.map(({ id }) => id));
      sizes.push(page.rows.length);
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(seen).toEqual(ordered);
    expect(sizes).toEqual([2, 2, 1]);
    const done = await list({ tenantId, state: 'done' });
    expect(done.rows.map(({ id }) => id)).toEqual([fourth, first]);
    const other = await addMove(multi.env, await tenantIn());
    const all = (await list({ limit: 100 })).rows.map(({ id }) => id);
    expect(all).toEqual(expect.arrayContaining([...made, other]));
  });

  it('refuses a wrong id, cursor, state and limit', async () => {
    expect(await issuesOf('moves.list', { tenantId: 'x', cursor: 'x' })).toEqual([
      { path: 'tenantId', code: 'invalid_id' },
      { path: 'cursor', code: 'invalid_cursor' },
    ]);
    for (const input of [{ state: 'nowhere' }, { limit: 0 }, { limit: 101 }]) {
      await refused('moves.list', input, 400);
    }
  });
});

// ---------- the schedule ----------

describe('moves.schedule', () => {
  it('writes the move with the staff member, and its audit row', async () => {
    const tenantId = await tenantIn();
    const windowAt = inHours(5);
    const reason = `closer to its people ${'and so on '.repeat(30)}`.trim();
    const id = await scheduled(tenantId.toUpperCase(), {
      windowAt,
      noticeHours: 4,
      reason: ` ${reason} `,
    });
    expect(await move(id)).toMatchObject({
      tenantId,
      fromDatabaseId: 'main',
      toDatabaseId: 'b',
      state: 'scheduled',
      windowAt: new Date(windowAt),
      noticeHours: 4,
      expectedMinutes: null,
    });
    expect(
      await sql(
        `select reason, requested_by_staff_id::text as staff from platform.tenant_moves
          where id = $1::uuid`,
        [id],
      ),
    ).toEqual([{ reason, staff: STAFF_ID }]);
    expect(await auditOf(tenantId)).toEqual([
      {
        action: 'moves.schedule',
        staff: STAFF_ID,
        detail: { moveId: id, from: 'main', to: 'b', windowAt, noticeHours: 4, reason },
      },
    ]);
    // Within one region nobody looks into the tenant.
    expect(await looksInto(tenantId)).toEqual([]);
  });

  it('announces 48 hours ahead when nobody says otherwise', async () => {
    const id = await scheduled(await tenantIn());
    expect(await move(id)).toMatchObject({ noticeHours: 48 });
  });

  it('writes neither the move nor its audit row when one of them cannot be written', async () => {
    const tenantId = await tenantIn();
    const before = written();
    const failing = adminTestApp({
      session: { staffId: STAFF_ID, roleKey: 'owner', secondFactor: true },
      rolePermissions: tableRolePermissions(),
      audit: () => Promise.reject(new Error('no audit row (test)')),
    });
    expect((await call('moves.schedule', valid(tenantId), failing)).status).toBe(500);
    expect(written()).toBe(before);
  });

  it('refuses each wrong field', async () => {
    const tenantId = await tenantIn();
    expect(await issuesOf('moves.schedule', valid('x', { reason: ' a ' }))).toEqual([
      { path: 'tenantId', code: 'invalid_id' },
      { path: 'reason', code: 'length' },
    ]);
    for (const reason of ['r'.repeat(501), '\u{1F600}\u{1F600}']) {
      expect(await issuesOf('moves.schedule', valid(tenantId, { reason }))).toEqual([
        { path: 'reason', code: 'length' },
      ]);
    }
    for (const [path, value] of [
      ['noticeHours', -1],
      ['noticeHours', 721],
      ['noticeHours', 1.5],
      ['windowAt', 'tomorrow'],
      ['windowAt', '2027-02-30T10:00:00Z'],
      ['windowAt', '0000-01-01T00:00:00Z'],
      ['to', 'postgres://x'],
      ['to', ''],
    ] as const) {
      const { issues } = (await refused(
        'moves.schedule',
        valid(tenantId, { [path]: value }),
        400,
      )) as { issues: { path: string[] }[] };
      for (const issue of issues) expect(issue.path, `${path} ${value}`).toEqual([path]);
    }
  });

  const only = async (
    code: MoveProblemCode,
    path: string,
    tenantId: string,
    more: Record<string, unknown> = {},
  ) => expect(await issuesOf('moves.schedule', valid(tenantId, more))).toEqual([{ path, code }]);

  it('answers each rule about the target', async () => {
    const tenantId = await tenantIn();
    await only('same_database', 'to', tenantId, { to: 'main' });
    await only('target_not_active', 'to', tenantId, { to: 'nowhere' });
    const closing = register({ state: `'draining'` });
    await only('target_not_active', 'to', tenantId, { to: closing });
    await only('target_full', 'to', tenantId, { to: register({ accepts_new: 'false' }) });
    const small = register({ max_tenants: '1' });
    await scheduled(await tenantIn(), { to: small });
    await only('target_full', 'to', tenantId, { to: small });
    const single = register({ kind: `'dedicated'` });
    await scheduled(await tenantIn(), { to: single });
    await only('target_not_empty', 'to', tenantId, { to: single });
  });

  it('answers each rule about the tenant and the window, all that apply at once', async () => {
    const tenantId = await tenantIn();
    await only('too_soon', 'windowAt', tenantId, { windowAt: inHours(47) });
    await only('too_soon', 'windowAt', tenantId, { windowAt: inHours(-1), noticeHours: 0 });
    await only('tenant_not_active', 'tenantId', newId());
    await scheduled(tenantId);
    await only('open_move', 'tenantId', tenantId);
    expect(
      await issuesOf('moves.schedule', valid(tenantId, { to: 'nowhere', windowAt: inHours(1) })),
    ).toEqual([
      { path: 'to', code: 'target_not_active' },
      { path: 'windowAt', code: 'too_soon' },
      { path: 'tenantId', code: 'open_move' },
    ]);
  });

  it('cross_region to another deployment, with or without files: nobody looks into the tenant', async () => {
    const tenantId = await tenantIn();
    // A look would write its row first and fail here.
    setStaffTenantAccessForTests({ write: () => Promise.reject(new Error('no look (test)')) });
    for (const region of ['na', 'ca']) {
      const abroad = register({ region: `'${region}'` });
      await only('cross_region', 'to', tenantId, { to: abroad });
    }
    setStaffTenantAccessForTests(null);
    expect(await looksInto(tenantId)).toEqual([]);
  });

  it('looks for files only for another region, notes the look first, and refuses with files', async () => {
    inNorthAmerica();
    const abroad = register({ region: `'ca'` });
    const without = await tenantIn();
    await scheduled(without, { to: abroad });
    expect(await looksInto(without)).toEqual(['staff_access.move']);

    const tenantId = await tenantIn();
    await withConn(
      'migrator',
      'tenant',
      (lane) =>
        addRows({ databaseId: 'main', lanes: [lane] }, 'tenant.files', [
          newRow('tenant.files', tenantId),
        ]),
      multi.env,
    );
    // No row in its log, no look.
    setStaffTenantAccessForTests({ write: () => Promise.reject(new Error('no row (test)')) });
    await refused('moves.schedule', valid(tenantId, { to: abroad }), 500);
    setStaffTenantAccessForTests(null);
    expect(await looksInto(tenantId)).toEqual([]);

    await only('cross_region', 'to', tenantId, { to: abroad });
    expect(await looksInto(tenantId)).toEqual(['staff_access.move']);
    await scheduled(tenantId);
    expect(await looksInto(tenantId)).toHaveLength(1);
  });

  it('a tenant in the window of its own move: open_move for another region too, and no look', async () => {
    inNorthAmerica();
    const abroad = register({ region: `'ca'` });
    const tenantId = await tenantIn();
    await addMove(multi.env, tenantId, 'read_only');
    multi.main.psql(`select hosting.set_state('${tenantId}', 'read_only', null)`);
    await only('open_move', 'tenantId', tenantId, { to: abroad });
    expect(await looksInto(tenantId)).toEqual([]);
  });

  it('a tenant with files whose open move ends while the schedule waits is not scheduled unseen', async () => {
    inNorthAmerica();
    const abroad = register({ region: `'ca'` });
    const tenantId = await tenantIn();
    await withConn(
      'migrator',
      'tenant',
      (lane) =>
        addRows({ databaseId: 'main', lanes: [lane] }, 'tenant.files', [
          newRow('tenant.files', tenantId),
        ]),
      multi.env,
    );
    const open = await addMove(multi.env, tenantId, 'ready');
    // Holds the tenant's row: the schedule has not looked for files, and waits in its transaction.
    const holder = platformRunner(multi.platform.connect());
    await holder.query('begin');
    await holder.query('select 1 from platform.tenants where id = $1::uuid for update', [tenantId]);
    // Not `only`: the case itself changes a move meanwhile, which that helper takes for the call's.
    const audited = () => sql('select count(*)::int as n from platform.staff_audit');
    const before = await audited();
    const scheduled = call('moves.schedule', valid(tenantId, { to: abroad }));
    scheduled.catch(() => {});
    try {
      await pollUntil(async () => {
        const [row] = await sql<{ waits: boolean }>(
          `select exists (select from pg_stat_activity
                           where datname = current_database() and wait_event_type = 'Lock'
                             and query like '%platform.tenants%') as waits`,
        );
        return row?.waits;
      });
      await setMove(multi.env, open, `state = 'aborted'`);
    } finally {
      await holder.query('commit');
    }
    const res = await scheduled;
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(res.data).toMatchObject({
      data: { issues: [{ path: 'tenantId', code: 'open_move' }] },
    });
    expect(await audited()).toEqual(before);
    expect(await looksInto(tenantId)).toEqual([]);
    const moves = () =>
      sql('select state from platform.tenant_moves where tenant_id = $1::uuid', [tenantId]);
    expect(await moves()).toEqual([{ state: 'aborted' }]);
    // Asked again, the look is made, and the files count.
    await only('cross_region', 'to', tenantId, { to: abroad });
    expect(await looksInto(tenantId)).toHaveLength(1);
    expect(await moves()).toHaveLength(1);
  });

  it('beside a deletion: a conflict for another region, else operation_open', async () => {
    inNorthAmerica();
    const abroad = register({ region: `'ca'` });
    const tenantId = await tenantIn();
    const operation = (state: string, cursor: object) =>
      multi.platform.psql(
        `delete from platform.tenant_operations where tenant_id = '${tenantId}';
         insert into platform.tenant_operations (id, tenant_id, kind, state, cursor, lease_until)
         values ('${newId()}', '${tenantId}', 'delete', '${state}', '${JSON.stringify(cursor)}',
                 case when '${state}' = 'running' then now() + interval '1 day' end)`,
      );
    const host = (state: string) =>
      multi.main.psql(`select hosting.set_state('${tenantId}', '${state}', null)`);

    operation('running', {});
    expect(await refused('moves.schedule', valid(tenantId, { to: abroad }), 409)).toEqual({
      reason: 'deletion_running',
    });
    await only('operation_open', 'tenantId', tenantId);

    operation('failed', { phase: 'purge', removalStartedAt: '2026-01-01T00:00:00.000Z' });
    host('read_only');
    expect(await refused('moves.schedule', valid(tenantId, { to: abroad }), 409)).toEqual({
      reason: 'deletion_begun',
    });
    await only('operation_open', 'tenantId', tenantId);
    host('active');
    expect(await looksInto(tenantId)).toEqual([]);
  });
});

// ---------- a new window ----------

describe('moves.reschedule', () => {
  it.each(['scheduled', 'copying', 'ready'] as const)(
    'gives a %s move a new window',
    async (at) => {
      const tenantId = await tenantIn();
      const id = await scheduled(tenantId);
      const before = await move(id);
      await setMove(
        multi.env,
        id,
        `state = '${at}', notice_sent_at = now(), error = 'window_missed'`,
      );
      const windowAt = inHours(80);
      const res = await call('moves.reschedule', { id: id.toUpperCase(), windowAt });
      expect(res).toEqual({ status: 200, data: { ok: true } });
      expect(await move(id)).toMatchObject({
        state: at,
        windowAt: new Date(windowAt),
        noticeSentAt: null,
        error: null,
      });
      const [, row] = await auditOf(tenantId);
      expect(row).toEqual({
        action: 'moves.reschedule',
        staff: STAFF_ID,
        detail: {
          moveId: id,
          from: 'main',
          to: 'b',
          windowAt,
          previousWindowAt: before.windowAt.toISOString(),
          noticeHours: 48,
          reason: 'closer to its people',
        },
      });
    },
  );

  it('counts until the moment the window opens: the runner that found it due goes by the new time', async () => {
    const { moveId: id, tenantId } = await plantReady(multi.env);
    const windowAt = inHours(80);
    let answer: AdminCallResult | undefined;
    const run = await runMove(
      id,
      {
        env: multi.env,
        wait: false,
        throttle: FAST,
        log: () => {},
        rebuildPointers: async () => {},
      },
      {
        // The runner has read the row, found its window due and made its checks.
        async at(point) {
          if (point === 'state read_only') {
            answer ??= await call('moves.reschedule', { id, windowAt });
          }
        },
      },
    );
    expect(answer).toEqual({ status: 200, data: { ok: true } });
    expect(run).toMatchObject({ state: 'ready', error: null, ended: null });
    expect(await move(id)).toMatchObject({
      state: 'ready',
      windowAt: new Date(windowAt),
      readOnlyStartedAt: null,
      switchedAt: null,
    });
    expect((await auditOf(tenantId)).map(({ action }) => action)).toEqual(['moves.reschedule']);
  });

  it('refuses a window that is too soon, a wrong state and an unknown move', async () => {
    const tenantId = await tenantIn();
    const id = await scheduled(tenantId);
    expect(await issuesOf('moves.reschedule', { id, windowAt: inHours(47) })).toEqual([
      { path: 'windowAt', code: 'too_soon' },
    ]);
    await refused('moves.reschedule', { id, windowAt: '0000-01-01T00:00:00Z' }, 400);
    expect(await issuesOf('moves.reschedule', { id: 'x', windowAt: inHours(80) })).toEqual([
      { path: 'id', code: 'invalid_id' },
    ]);
    await refused('moves.reschedule', { id: newId(), windowAt: inHours(80) }, 404);
    for (const state of ['read_only', 'switched', 'done', 'aborted', 'failed']) {
      await setMove(multi.env, id, `state = '${state}'`);
      expect(await refused('moves.reschedule', { id, windowAt: inHours(80) }, 409)).toEqual({
        reason: 'not_reschedulable',
        fields: [state],
      });
    }
  });
});

// ---------- the cancel ----------

describe('moves.cancel', () => {
  it('ends a scheduled move at once, and the runner has nothing to do', async () => {
    const tenantId = await tenantIn();
    const id = await scheduled(tenantId);
    expect(await call('moves.cancel', { id })).toEqual({ status: 200, data: { ok: true } });
    const ended = await move(id);
    expect(ended).toMatchObject({ state: 'aborted', error: null });
    expect((await turn(id)).state).toBe('aborted');
    expect(await auditOf(tenantId)).toEqual([
      expect.objectContaining({ action: 'moves.schedule' }),
      {
        action: 'moves.cancel',
        staff: STAFF_ID,
        detail: {
          moveId: id,
          from: 'main',
          to: 'b',
          windowAt: ended.windowAt.toISOString(),
          noticeHours: 48,
          reason: 'closer to its people',
          state: 'scheduled',
        },
      },
    ]);
    // The tenant may be moved after all.
    await scheduled(tenantId);
  });

  it.each(['copying', 'ready'] as const)('asks the runner to end a %s move', async (at) => {
    const { moveId: id, tenantId } = await plantReady(multi.env, at);
    const { copy } = (await move(id)).cursor;
    expect(await call('moves.cancel', { id })).toEqual({ status: 200, data: { ok: true } });
    // The copy's own part of the cursor stays: the runner reads it.
    expect(await move(id)).toMatchObject({ state: at, cursor: { copy, abort_requested: true } });
    expect(await refused('moves.cancel', { id }, 409)).toEqual({
      reason: 'not_cancellable',
      fields: ['abort_requested'],
    });
    expect(await refused('moves.reschedule', { id, windowAt: inHours(80) }, 409)).toEqual({
      reason: 'not_reschedulable',
      fields: ['abort_requested'],
    });
    expect((await turn(id)).state).toBe('aborted');
    expect(await move(id)).toMatchObject({ state: 'aborted', error: null });
    expect((await auditOf(tenantId)).map(({ action, detail }) => [action, detail.state])).toEqual([
      ['moves.cancel', at],
    ]);
  });

  it('ends a move that the runner itself began to copy', async () => {
    const tenantId = await tenantIn();
    await seeWorker(multi.env, 'tenant:b');
    const id = await scheduled(tenantId);
    expect((await turn(id)).state).toBe('copying');
    expect((await call('moves.cancel', { id })).status).toBe(200);
    expect((await turn(id)).state).toBe('aborted');
  });

  it('touches no move past ready, and answers its state', async () => {
    const id = await addMove(multi.env, await tenantIn());
    const past: MoveState[] = ['read_only', 'verifying', 'switching', 'switched', 'cleaning'];
    for (const state of [...past, 'done', 'aborted', 'failed'] as const) {
      await setMove(multi.env, id, `state = '${state}'`);
      expect(await refused('moves.cancel', { id }, 409)).toEqual({
        reason: 'not_cancellable',
        fields: [state],
      });
    }
    expect(await issuesOf('moves.cancel', { id: 'x' })).toEqual([
      { path: 'id', code: 'invalid_id' },
    ]);
    await refused('moves.cancel', { id: newId() }, 404);
  });
});

// ---------- at the same moment ----------

/**
 * Starts `calls` in their order while `row` of the platform is locked, each once the one before it
 * waits, and lets them go together.
 */
async function atOnce<T>(row: string, calls: readonly (() => Promise<T>)[]): Promise<T[]> {
  const waiting = () =>
    Number(
      multi.platform.psql(
        `select count(*) from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`,
      ),
    );
  let started: Promise<T>[] = [];
  await withConn(
    'migrator',
    'platform',
    async (gate: SqlRunner) => {
      await gate.query('begin');
      try {
        await gate.query(`select 1 from platform.${row} for update`);
        for (const [n, start] of calls.entries()) {
          started = [...started, start()];
          await pollUntil(async () => waiting() > n);
        }
      } finally {
        await gate.query('commit');
      }
    },
    multi.env,
  );
  return Promise.all(started);
}

describe('two at the same moment', () => {
  it.each([
    ['dedicated', { kind: `'dedicated'` }, 'target_not_empty'],
    ['nearly full', { max_tenants: '1' }, 'target_full'],
  ] as const)(
    'of two tenants scheduled to one %s target the second is refused',
    async (_name, columns, code) => {
      const to = register(columns);
      const [one, two] = [await tenantIn(), await tenantIn()];
      const both = await atOnce(`databases where id = '${to}'`, [
        () => call('moves.schedule', valid(one, { to })),
        () => call('moves.schedule', valid(two, { to })),
      ]);
      expect(both).toEqual([
        { status: 200, data: { id: expect.any(String) } },
        {
          status: 422,
          data: expect.objectContaining({ data: { issues: [{ path: 'to', code }] } }),
        },
      ]);
      expect(await auditOf(two)).toEqual([]);
    },
  );

  it('of two cancels one is told that the move has ended, and one audit row is written', async () => {
    const tenantId = await tenantIn();
    const id = await scheduled(tenantId);
    const both = await atOnce(`tenants where id = '${tenantId}'`, [
      () => call('moves.cancel', { id }),
      () => call('moves.cancel', { id }),
    ]);
    expect(both.map(({ status }) => status)).toEqual([200, 409]);
    expect((await auditOf(tenantId)).map(({ action }) => action)).toEqual([
      'moves.schedule',
      'moves.cancel',
    ]);
  });

  // A deadlock (40P01) would be a 500 of a call, or a throw of the deletion.
  it.each([
    [['cancel', 'reschedule', 'delete'], { cancel: 200, reschedule: 409 }],
    [['reschedule', 'cancel', 'delete'], { cancel: 200, reschedule: 200 }],
    [['cancel', 'delete', 'reschedule'], { cancel: 200, reschedule: 404 }],
    [['delete', 'cancel', 'reschedule'], { cancel: 404, reschedule: 404 }],
  ] as const)('%j of one tenant go one after the other', async (order, expected) => {
    const tenantId = await tenantIn();
    const id = await scheduled(tenantId);
    const status = async (answer: Promise<AdminCallResult>) => (await answer).status;
    const starts = {
      cancel: () => status(call('moves.cancel', { id })),
      reschedule: () => status(call('moves.reschedule', { id, windowAt: inHours(80) })),
      delete: () =>
        deleteTenant(tenantId, undefined, { cancelSubscriptions: false }).then(() => 200),
    };
    const answers = await atOnce(
      `tenants where id = '${tenantId}'`,
      order.map((name) => starts[name]),
    );
    expect(Object.fromEntries(order.map((name, n) => [name, answers[n]]))).toEqual({
      ...expected,
      delete: 200,
    });
    expect(
      await authDb('admin').query('select 1 from platform.tenant_moves where id = $1::uuid', [id]),
    ).toEqual([]);
    // One row for each change that was made, though the tenant is gone.
    const changes = (await auditOf(tenantId)).map(({ action }) => action);
    expect(changes.sort()).toEqual(
      [
        'moves.schedule',
        ...(expected.cancel === 200 ? ['moves.cancel'] : []),
        ...((expected.reschedule as number) === 200 ? ['moves.reschedule'] : []),
      ].sort(),
    );
  });
});

// ---------- who may ----------

it('support is refused all four, and nothing is written', async () => {
  const tenantId = await tenantIn();
  const id = await scheduled(tenantId);
  const before = written();
  for (const [procedure, input] of [
    ['moves.list', {}],
    ['moves.schedule', valid(await tenantIn())],
    ['moves.reschedule', { id, windowAt: inHours(80) }],
    ['moves.cancel', { id }],
  ] as const) {
    const res = await call(procedure, input, support);
    expect(res.status, procedure).toBe(403);
    expect(res.data, procedure).toMatchObject({ code: 'FORBIDDEN' });
  }
  expect(written()).toBe(before);
});

it('every procedure answered in this file, so the search of the answers covers each', () => {
  expect([...asked].sort()).toEqual([...PROCEDURES].sort());
});
