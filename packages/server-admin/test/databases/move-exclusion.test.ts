// A move of a tenant between databases beside its restore and its deletion (TS6DS11b, Q30.57;
// docs/design/part-30.md 2.21 and 2.27, part-38.md 2.10), with the runner of a move, the restore engine
// and the deletion as they are: no two of them work on a tenant at once, a deletion makes the wait for a
// move end and leaves no row in either database, and no restore reaches back across a move. The databases
// are this file's own, a platform database, `main` and `b`: a move in a working state in the shared ones
// makes the owner tools of other test files refuse. A restore point lies minutes back, so the moves of
// the restored tenants run on a clock that does too.
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, pollUntil, restoreProcessEnv, withConn } from '@erp/db/testing';
import { rebuildPointers } from '@erp/jobs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type MoveDeps, type MoveRun, runMove } from '../../../db/src/copy/index.ts';
import { endTenantPools } from '../../../db/src/tenant-db.ts';
import {
  clientRoles,
  clientWrite,
  FAST,
  hostedAt,
  moveOf,
  scratchMulti,
  setMove,
} from '../../../db/test/copy/kit.ts';
import { rowCounts, tenantTables } from '../../../db/test/lifecycle/support.ts';
import { createMultiTenant } from '../../../db/test/multi.ts';
import { createDeleteRunner, DELETE_MOVE_WAIT_MS } from '../../src/lifecycle/delete.ts';
import { MOVE_SETTLE_MS } from '../../src/lifecycle/move-settle.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { runOperationInline } from '../../src/lifecycle/tick.ts';
import {
  advanceRun,
  cancelRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import type { RestoreSource } from '../../src/restore/source.ts';
import { lockTenant } from '../../src/tenant-lock.ts';
import { adminTestApp } from '../../src/testing.ts';
import { operationRow, platformCount, setStatus, stubStores } from '../lifecycle/delete-support.ts';
import {
  backdateTenant,
  type RestoreKit,
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from '../restore/support.ts';
import { onTenant, stagePages, stateDiff, tenantState } from '../restore/swap-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});

/** Called once, right before the transaction of a restore's swap begins. */
const swap = vi.hoisted(() => ({ before: null as (() => Promise<unknown>) | null }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const commitChange: typeof real.commitChange = async (db, change) => {
    const { before } = swap;
    if (before && change.action === 'tenant.restore.applied') {
      swap.before = null;
      await before();
    }
    return real.commitChange(db, change);
  };
  return { ...real, commitChange };
});

const multi = scratchMulti('exclusion');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const HOOK_MS = 240_000;
/** The states of an open move until its switch, and those after it. */
const UNSWITCHED = [
  'scheduled',
  'copying',
  'ready',
  'read_only',
  'verifying',
  'switching',
] as const;
const SWITCHED = ['switched', 'cleaning'] as const;

let kit: RestoreKit;
let staff: RestoreStaff;
let app: ReturnType<typeof adminTestApp>;

const sql = <T extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<T>(text, params));
const ago = (minutes: number): Date => new Date(Date.now() - minutes * MINUTE);

beforeAll(async () => {
  for (const [name, value] of Object.entries(multi.env)) vi.stubEnv(name, value as string);
  stubStores();
  // A worker that both databases see for as long as the file runs.
  for (const target of ['tenant', 'tenant:b'] as const) {
    await withConn('migrator', target, (c) =>
      c.query(
        `insert into jobs.workers (id, kind, queues, started_at, seen_at)
         values ($1::uuid, 'worker', '{}', now(), now() + interval '1 day')`,
        [newId()],
      ),
    );
  }
  kit = restoreKit('admin-move-exclusion');
  staff = await restoreStaffOwner();
  app = adminTestApp({ session: { staffId: staff.staffId, roleKey: 'owner', secondFactor: true } });
}, HOOK_MS);

afterEach(() => {
  swap.before = null;
});

afterAll(async () => {
  await kit?.cleanUp();
  await endTenantPools();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
}, HOOK_MS);

// ---------- moves ----------

/** The row of a move of which nobody had to be told; `window`: an SQL interval from now. */
async function planMove(
  tenantId: string,
  { back = false, window = '0' }: { back?: boolean; window?: string } = {},
): Promise<string> {
  const id = newId();
  const [from, to] = back ? ['b', 'main'] : ['main', 'b'];
  await sql(
    `insert into platform.tenant_moves
       (id, tenant_id, from_database_id, to_database_id, window_at, notice_hours, reason)
     values ($1::uuid, $2::uuid, $3, $4, now() + $5::interval, 0, 'a test')`,
    [id, tenantId, from, to, window],
  );
  return id;
}
/** The row of a move that no runner has seen, in any state. */
async function plantMove(
  tenantId: string,
  state: string,
  switchedAt: Date | null = null,
): Promise<string> {
  const id = await planMove(tenantId, { window: '3 days' });
  await sql(
    `update platform.tenant_moves set state = $2, switched_at = $3::timestamptz where id = $1::uuid`,
    [id, state, switchedAt?.toISOString() ?? null],
  );
  return id;
}

const lines: string[] = [];
/** The move as far as it goes by itself, `minutes` ago. */
const drive = (id: string, minutes = 0, deps: MoveDeps = {}): Promise<MoveRun> =>
  runMove(id, {
    env: multi.env,
    throttle: FAST,
    rebuildPointers,
    clock: () => Date.now() - minutes * MINUTE,
    log: (line) => lines.push(line),
    ...deps,
  });
/** Turn by turn until the move is in `state`, which it keeps. */
async function driveTo(id: string, state: 'copying' | 'ready'): Promise<void> {
  for (let turns = 0; turns < 10; turns++) {
    const run = await drive(id, 0, { wait: false });
    expect(run).toMatchObject({ error: null, refusals: [] });
    if (run.state === state) return;
  }
  throw new Error(`the move did not become ${state}`);
}
/** The tenant is switched `minutes` ago; its old copy stays for `keepDays`. */
async function switched(
  tenantId: string,
  minutes: number,
  { back = false, keepDays = 7 }: { back?: boolean; keepDays?: number } = {},
): Promise<string> {
  const id = await planMove(tenantId, { back });
  const run = await drive(id, minutes, { now: true, keepDays });
  expect(run, lines.slice(-5).join('\n')).toMatchObject({ state: 'switched', error: null });
  return id;
}
/** The same, and the old copy is gone: the move is `done`. */
async function moved(tenantId: string, minutes: number, back = false): Promise<string> {
  const id = await switched(tenantId, minutes, { back, keepDays: 0 });
  expect(await drive(id, minutes)).toMatchObject({ state: 'done' });
  return id;
}

/** Starts the calls one after the other while the tenant's row is held, so that they go in this order. */
async function atOnce<T>(tenantId: string, calls: readonly (() => Promise<T>)[]): Promise<T[]> {
  const waiting = () =>
    Number(
      multi.platform.psql(
        `select count(*) from pg_stat_activity
          where datname = current_database() and wait_event_type = 'Lock'`,
      ),
    );
  let started: Promise<T>[] = [];
  await withConn('migrator', 'platform', async (gate: SqlRunner) => {
    await gate.query('begin');
    try {
      await gate.query('select 1 from platform.tenants where id = $1::uuid for update', [tenantId]);
      for (const [n, start] of calls.entries()) {
        started = [...started, start()];
        await pollUntil(async () => waiting() > n);
      }
    } finally {
      await gate.query('commit');
    }
  });
  return Promise.all(started);
}

/** A tenant in `main` that a restore may take back; removed with the case. */
async function plainTenant(): Promise<string> {
  const { tenantId } = await createMultiTenant(multi.env, 'main');
  await backdateTenant(tenantId, HOUR);
  return tenantId;
}

const schedule = async (tenantId: string): Promise<string> => {
  const windowAt = new Date(Date.now() + 49 * HOUR).toISOString();
  const res = await app.call('moves.schedule', { tenantId, to: 'b', windowAt, reason: 'a test' });
  if (res.status === 200) return 'made';
  const { data } = res.data as { data?: { issues?: { code: string }[] } };
  return data?.issues?.map(({ code }) => code).join(', ') ?? `status ${res.status}`;
};

// ---------- a restore beside a move ----------

/** No copy of a database is made: the runs of these cases are rows only. */
const noCopy = {
  window: async () => new Date(0),
  close: async () => {},
} as unknown as RestoreSource;

/** A finished dry run of the tenant, as its row. */
async function plantPreview(tenantId: string): Promise<string> {
  const id = newId();
  await sql(
    `insert into platform.tenant_restore_runs
       (id, tenant_id, at, dry_run, reason, requested_by, via, state, report, finished_at)
     values ($1::uuid, $2::uuid, $3::timestamptz, true, 'a test', $4::uuid, 'api', 'done',
             $5::text::jsonb, now())`,
    [
      id,
      tenantId,
      ago(10).toISOString(),
      staff.staffId,
      JSON.stringify({ access: { review: [] }, deleted: { total: 0, ids: [], complete: true } }),
    ],
  );
  return id;
}
/** Asks for a dry or a real run; `made`, and it is cancelled again, or the code of the refusal. */
async function askRestore(
  tenantId: string,
  kind: 'dry' | 'real',
  { keep = false, preview }: { keep?: boolean; preview?: string } = {},
): Promise<string> {
  const [tenant] = await sql<{ subdomain: string }>(
    'select subdomain from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  const input =
    kind === 'dry'
      ? { tenantId, at: ago(10).toISOString(), reason: 'a test' }
      : {
          previewRunId: preview ?? (await plantPreview(tenantId)),
          confirmSubdomain: tenant?.subdomain as string,
        };
  try {
    const { runId } = await requestRun(input, staff.actor(), { source: noCopy });
    if (!keep) await cancelRun(runId, staff.actor(), { source: noCopy });
    return 'made';
  } catch (error) {
    return String((error as { code?: unknown }).code);
  }
}
const openRuns = (tenantId: string) =>
  platformCount(
    `platform.tenant_restore_runs
      where tenant_id = $1::uuid and state not in ('done', 'failed', 'cancelled')`,
    tenantId,
  );

describe('a restore beside a move', () => {
  it.each([...UNSWITCHED, ...SWITCHED])('is not started while one is %s', async (state) => {
    const tenantId = await plainTenant();
    const id = await plantMove(tenantId, state);
    expect(await askRestore(tenantId, 'dry')).toBe('move_open');
    expect(await askRestore(tenantId, 'real')).toBe('move_open');
    expect(await openRuns(tenantId)).toBe(0);
    await setMove(multi.env, id, `state = 'aborted'`);
    expect(await askRestore(tenantId, 'dry')).toBe('made');
    expect(await askRestore(tenantId, 'real')).toBe('made');
  });

  it('is not started in the 2 minutes after a switch either', async () => {
    const tenantId = await plainTenant();
    const id = await plantMove(tenantId, 'done', new Date(Date.now() - MOVE_SETTLE_MS + MINUTE));
    expect(await askRestore(tenantId, 'dry')).toBe('move_open');
    expect(await askRestore(tenantId, 'real')).toBe('move_open');
    await setMove(multi.env, id, `switched_at = now() - interval '${MOVE_SETTLE_MS} milliseconds'`);
    expect(await askRestore(tenantId, 'dry')).toBe('made');
    expect(await askRestore(tenantId, 'real')).toBe('made');
  });

  it('that was started before keeps a move from being scheduled, and one that is from starting', async () => {
    const tenantId = await plainTenant();
    expect(await askRestore(tenantId, 'dry', { keep: true })).toBe('made');
    expect(await schedule(tenantId)).toBe('operation_open');
    const id = await planMove(tenantId);
    expect(await drive(id)).toMatchObject({ state: 'failed', error: 'operation_open' });
    expect((await hostedAt(multi.env, tenantId))[1]).toBeNull();
  });

  // A deadlock (40P01) would be a code of its own, or a status 500 of the schedule.
  it.each([
    ['schedule', 'dry', ['made', 'move_open']],
    ['dry', 'schedule', ['made', 'operation_open']],
    ['schedule', 'real', ['made', 'move_open']],
    ['real', 'schedule', ['made', 'operation_open']],
  ] as const)('%s and %s at the same moment: the first wins', async (first, second, expected) => {
    const tenantId = await plainTenant();
    // Before the moment: its row asks for the tenant's too.
    const preview = await plantPreview(tenantId);
    const start = (what: 'schedule' | 'dry' | 'real') => () =>
      what === 'schedule'
        ? schedule(tenantId)
        : askRestore(tenantId, what, { keep: true, preview });
    expect(await atOnce(tenantId, [start(first), start(second)])).toEqual(expected);
    const moves = await platformCount('platform.tenant_moves where tenant_id = $1', tenantId);
    expect([moves, await openRuns(tenantId)]).toEqual(first === 'schedule' ? [1, 0] : [0, 1]);
  });
});

// ---------- a restore to before a move ----------

describe('a restore to before a move', () => {
  /** x: to `b`. y: to `b` and back. z: to `b`, and no row says so. w: moved in its swap. v: never moved. */
  const worlds = {} as Record<'x' | 'y' | 'z' | 'w' | 'v', { t: RestoreTestTenant; role: string }>;
  /** Every one lived in `main`; then x, y and z in `b`. */
  let first: Date;
  let second: Date;

  beforeAll(async () => {
    for (const name of ['x', 'y', 'z', 'w', 'v'] as const) {
      const t = await seedRestoreTenant(name);
      await backdateTenant(t.tenantId, HOUR);
      // As every tenant made since the split of the records: the database's default says its layout. A
      // row of its own would be refused as `changed_since:storage_state`, for the snapshot has none.
      await onTenant(t.tenantId, (q) =>
        q('delete from tenant.storage_state where tenant_id = $1::uuid', [t.tenantId]),
      );
      worlds[name] = { t, role: await clientWrite(multi.env, t.tenantId) };
    }
    const { x, y, z } = worlds;
    first = ago(40);
    await kit.capture(first);
    for (const { t } of [x, y, z]) await moved(t.tenantId, 30);
    second = ago(25);
    await kit.capture(second);
    await moved(y.t.tenantId, 20, true);
    await sql('delete from platform.tenant_moves where tenant_id = $1::uuid', [z.t.tenantId]);
  }, HOOK_MS);

  /** The run as far as it goes in one call: to its end, or to `needs_command`. */
  async function advance(runId: string): Promise<RestoreRun> {
    await advanceRun(runId, { leaseOwner: newId(), source: kit.source, budgetMs: MINUTE });
    return (await loadRestoreRun(runId)) as RestoreRun;
  }
  const dryRun = async (t: RestoreTestTenant, at: Date): Promise<RestoreRun> => {
    const { runId } = await requestRun(
      { tenantId: t.tenantId, at: new Date(at.getTime() + MINUTE).toISOString(), reason: 'a test' },
      staff.actor(),
      { source: kit.source },
    );
    return advance(runId);
  };
  const realRun = async (t: RestoreTestTenant, previewRunId: string): Promise<string> => {
    const confirmed = {
      restoreRemovedAccess: true,
      confirmAccessChanges: true,
      confirmDeleted: true,
    };
    const { runId } = await requestRun(
      { previewRunId, confirmSubdomain: t.subdomain, ...confirmed },
      staff.actor(),
      { source: kit.source },
    );
    return runId;
  };
  /** `refuse` ends its run with `code`, and no row of the tenant is changed or staged by it. */
  async function expectRefused(
    { t, role }: { t: RestoreTestTenant; role: string },
    code: string,
    refuse: () => Promise<RestoreRun>,
  ): Promise<void> {
    // The pages of a run that has staged already go with its end.
    const rows = async () =>
      new Map(
        [...(await tenantState(t.tenantId))].filter(([k]) => !k.startsWith('restore_stage|')),
      );
    const before = await rows();
    expect(await refuse()).toMatchObject({ state: 'failed', errorCode: code, swappedAt: null });
    const { removed, changed, added } = stateDiff(before, await rows());
    expect({ removed, changed }).toEqual({ removed: [], changed: [] });
    // What the request and the end of the run write.
    const tables = new Set(added.map(([key]) => key.split('|')[0]));
    for (const table of tables) expect(table).toMatch(/^(audit_log|outbox|change_log)/);
    expect(await stagePages(t.tenantId)).toBe(0);
    expect(await clientRoles(multi.env, t.tenantId)).toEqual([role]);
  }

  it.each([
    ['one to another database', 'x', () => first],
    ['one there and back, to before both', 'y', () => first],
    ['one there and back, to between them', 'y', () => second],
    ['one whose row is gone', 'z', () => first],
  ] as const)('is refused already as a dry run: %s', async (_, name, at) => {
    const world = worlds[name];
    await expectRefused(world, 'moved_since', async () => {
      const run = await dryRun(world.t, at());
      expect(run.report.refusals).toEqual(['moved_since']);
      return run;
    });
  });

  describe('to after the move', () => {
    let preview: RestoreRun;
    beforeAll(async () => {
      const { t, role } = worlds.x;
      const later = await clientWrite(multi.env, t.tenantId);
      expect((await clientRoles(multi.env, t.tenantId)).sort()).toEqual([role, later].sort());
      preview = await dryRun(t, second);
    }, HOOK_MS);

    it('is made, and has the rows of that moment', async () => {
      const { t, role } = worlds.x;
      expect(preview).toMatchObject({ state: 'done', errorCode: null });
      const real = await advance(await realRun(t, preview.id));
      expect(real).toMatchObject({ state: 'done', errorCode: null });
      expect(await clientRoles(multi.env, t.tenantId)).toEqual([role]);
    });
  });

  it('is refused in the check of a real run as well, whose dry run was made before the move', async () => {
    const { t } = worlds.z;
    const preview = await plantPreview(t.tenantId);
    await sql('update platform.tenant_restore_runs set at = $2::timestamptz where id = $1::uuid', [
      preview,
      new Date(first.getTime() + MINUTE).toISOString(),
    ]);
    const runId = await realRun(t, preview);
    await expectRefused(worlds.z, 'moved_since', () => advance(runId));
  });

  describe('that has staged its rows', () => {
    let previews: { w: string; v: string };
    beforeAll(async () => {
      const [w, v] = [await dryRun(worlds.w.t, first), await dryRun(worlds.v.t, first)];
      expect([w.state, v.state]).toEqual(['done', 'done']);
      previews = { w: w.id, v: v.id };
    }, HOOK_MS);

    it.each([
      ['a move that is done', 'done', 'moved_since'],
      ['a move that is open', 'copying', 'move_open'],
    ] as const)('is refused in the transaction of the swap by %s', async (_, state, code) => {
      const { t } = worlds.v;
      const runId = await realRun(t, previews.v);
      let id = '';
      // After every look that comes before that transaction.
      swap.before = async () => {
        expect(await stagePages(t.tenantId, runId)).toBeGreaterThan(0);
        id = await plantMove(t.tenantId, state, state === 'done' ? ago(5) : null);
      };
      await expectRefused(worlds.v, code, () => advance(runId));
      expect(id).not.toBe('');
      await sql('delete from platform.tenant_moves where id = $1::uuid', [id]);
    });

    it('and is made when nothing of the kind came', async () => {
      const { t, role } = worlds.v;
      const run = await advance(await realRun(t, previews.v));
      expect(run).toMatchObject({ state: 'done', errorCode: null, swappedAt: expect.any(Date) });
      expect(await clientRoles(multi.env, t.tenantId)).toEqual([role]);
    });

    describe('and whose tenant was moved since', () => {
      let runId = '';
      beforeAll(async () => {
        const { t } = worlds.w;
        runId = await realRun(t, previews.w);
        // As the end of the swap by the limit of its transaction: the command is to resume it.
        swap.before = async () => {
          throw Object.assign(new Error('the limit'), { code: '57014' });
        };
        expect((await advance(runId)).state).toBe('needs_command');
        expect(await stagePages(t.tenantId, runId)).toBeGreaterThan(0);
        // No move starts beside an open run nor beside its pages, so both are hidden from it.
        const setRun = (state: string) =>
          sql('update platform.tenant_restore_runs set state = $2 where id = $1::uuid', [
            runId,
            state,
          ]);
        await setRun('done');
        await onTenant(t.tenantId, (q) =>
          q('delete from tenant.restore_stage where tenant_id = $1::uuid', [t.tenantId]),
        );
        await moved(t.tenantId, 5);
        await setRun('needs_command');
      }, HOOK_MS);

      it('is refused when the command resumes it, and the rows in the new database stay', async () => {
        await expectRefused(worlds.w, 'moved_since', () => advance(runId));
      });
    });
  });
});

// ---------- a deletion beside a move ----------

describe('a deletion beside a move', () => {
  let tables: string[];
  /** Tenants whose move has come this far, made ahead so that the time of a case is its own. */
  const far = new Map<string, { tenantId: string; id: string }>();
  beforeAll(async () => {
    tables = (await tenantTables('tenant')).map(({ name }) => name);
    for (const state of ['copying', 'ready'] as const) {
      for (const n of [1, 2]) {
        const tenantId = await tenantWithRows();
        const id = await planMove(tenantId, { window: '3 days' });
        await driveTo(id, state);
        far.set(`${state} ${n}`, { tenantId, id });
      }
    }
    const tenantId = await tenantWithRows();
    far.set('switched', { tenantId, id: await switched(tenantId, 5) });
  }, HOOK_MS);
  const made = (name: string): { tenantId: string; id: string } => {
    const found = far.get(name);
    if (!found) throw new Error(`no tenant ${name}`);
    return found;
  };

  /** A tenant of `main` with a row, and what is left of it in `main` and in `b`. */
  async function tenantWithRows(): Promise<string> {
    const tenantId = await plainTenant();
    await clientWrite(multi.env, tenantId);
    return tenantId;
  }
  const rowsIn = async (tenantId: string): Promise<[number, number]> => {
    const count = async (target: 'tenant' | 'tenant:b') =>
      Object.values(await rowCounts(target, tenantId, tables)).reduce((sum, n) => sum + n, 0);
    return [await count('tenant'), await count('tenant:b')];
  };
  const runner = createDeleteRunner({ onlyTables: ['user_roles'], cancelSubscriptions: false });
  /** The deletion in one go, `later` ms from now. */
  const run = (operationId: string, later = 0) =>
    runOperationInline(operationId, MINUTE, {
      now: new Date(Date.now() + later),
      clock: () => 0,
      seams: { runners: { delete: runner } },
    });
  async function expectGone(tenantId: string): Promise<void> {
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await rowsIn(tenantId)).toEqual([0, 0]);
  }

  it('of a tenant with a scheduled move: the move is aborted and the tenant deleted', async () => {
    const tenantId = await tenantWithRows();
    const id = await planMove(tenantId, { window: '3 days' });
    await setStatus(tenantId, 'closed');
    const op = await createOperation(tenantId, 'delete');
    expect(await run(op.id)).toBe('done');
    await expectGone(tenantId);
    expect(await sql('select 1 from platform.tenant_moves where id = $1::uuid', [id])).toEqual([]);
  });

  it('of a tenant that was switched: only after the old copy is gone, which it asks for', async () => {
    const { tenantId, id } = made('switched');
    await setStatus(tenantId, 'closed');
    const op = await createOperation(tenantId, 'delete');
    expect(await run(op.id)).toBe('queued');
    expect((await operationRow(op.id))?.progress).toMatchObject({
      phase: 'check',
      waiting: 'move_open',
    });
    const [old, live] = await rowsIn(tenantId);
    expect(old).toBeGreaterThan(0);
    expect(live).toBeGreaterThan(0);
    // Not in seven days: the next run of the move is the cleaning.
    expect(await drive(id)).toMatchObject({ state: 'done' });
    expect(await rowsIn(tenantId)).toEqual([0, live]);
    expect(await run(op.id, DELETE_MOVE_WAIT_MS + MINUTE)).toBe('done');
    await expectGone(tenantId);
  });

  it.each([
    ['copying 1', true],
    ['ready 1', true],
    ['copying 2', false],
    ['ready 2', false],
  ] as const)(
    'a move that is %s, its tenant closed, ends by itself (with a deletion: %s)',
    async (name, withDeletion) => {
      const { tenantId, id } = made(name);
      await setStatus(tenantId, 'closed');
      const op = withDeletion ? await createOperation(tenantId, 'delete') : null;
      const ended = await drive(id);
      expect(ended).toMatchObject({ state: 'aborted', error: 'tenant_closed', next: null });
      expect((await rowsIn(tenantId))[1]).toBe(0);
      expect((await hostedAt(multi.env, tenantId))[1]).toBeNull();
      if (op === null) return;
      expect(await run(op.id)).toBe('done');
      await expectGone(tenantId);
    },
  );

  it('that waits for a move that is copying is what gives it up when it comes first', async () => {
    const tenantId = await tenantWithRows();
    const id = await planMove(tenantId, { window: '3 days' });
    await driveTo(id, 'copying');
    await setStatus(tenantId, 'closed');
    const op = await createOperation(tenantId, 'delete');
    expect(await run(op.id)).toBe('queued');
    expect((await moveOf(multi.env, id)).cursor).toMatchObject({ abort_requested: true });
    expect(await drive(id)).toMatchObject({ state: 'aborted', error: null });
    expect(await run(op.id, DELETE_MOVE_WAIT_MS + MINUTE)).toBe('done');
    await expectGone(tenantId);
  });

  /** Closes the tenant as staff do, and deletes it; the answer of `tenants.delete`. */
  async function closeAndDelete(tenantId: string): Promise<string> {
    const subdomain = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await lockTenant(c, tenantId);
      const [row] = await c.query<{ subdomain: string }>(
        `update platform.tenants set status = 'closed', closed_at = now()
          where id = $1::uuid returning subdomain`,
        [tenantId],
      );
      await c.query('commit');
      return row?.subdomain as string;
    });
    const res = await app.call('tenants.delete', { tenantId, confirmSubdomain: subdomain });
    if (res.status === 200) return 'made';
    return String((res.data as { data?: { reason?: unknown } }).data?.reason ?? res.status);
  }

  it.each([
    ['schedule', 'delete', ['made', 'move_open'], [1, 0]],
    ['delete', 'schedule', ['made', 'tenant_not_active'], [0, 1]],
  ] as const)(
    '%s and %s at the same moment: the first wins',
    async (first, _second, expected, [moves, deletions]) => {
      const tenantId = await tenantWithRows();
      const starts = [() => schedule(tenantId), () => closeAndDelete(tenantId)];
      if (first === 'delete') starts.reverse();
      const answers = await atOnce(tenantId, starts);
      expect(answers[0]).toBe(expected[0]);
      // Beside the closing the schedule may see the deletion too.
      expect(answers[1]?.split(', ')[0]).toBe(expected[1]);
      expect(await platformCount('platform.tenant_moves where tenant_id = $1', tenantId)).toBe(
        moves,
      );
      expect(await platformCount('platform.tenant_operations where tenant_id = $1', tenantId)).toBe(
        deletions,
      );
    },
  );
});
