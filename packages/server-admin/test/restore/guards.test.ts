// The restore engine (docs/design/part-38.md §2.10 to §2.12, §4.1, §4.2, §4.4; TRST1S05a): every
// refusal of `requestRun`, each guard of the check phase, the lease, a stop after each phase and
// a resume, a failing source, a cancel before the swap, the audit rows of every outcome, and no
// audit detail holding the reason or a URL. One capture for the whole file (tag
// `admin-restore-guards`); every tenant that the snapshot must hold is seeded before it, and every
// change that a guard must see is made after it. Captures and copies are dropped in `afterAll`.
import { getTenantDb, TENANT_TABLES, type TenantTableInfo } from '@erp/db';
import { newId } from '@erp/db/id';
import { listFakeRunCopies } from '@erp/db/snapshot-fake';
import { setRecordStorage } from '@erp/db/storage';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type AdvanceOptions,
  advanceRun,
  cancelRun,
  loadRestoreRun,
  RestoreError,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import {
  REPLAY_REQUIRED,
  registerRestoreGuard,
  registerRestoreReplay,
} from '../../src/restore/replay.ts';
import { type RestoreSource, RestoreSourceError, restoreSource } from '../../src/restore/source.ts';
import {
  BACKDATE_MS,
  backdateTenant,
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const kit = restoreKit('admin-restore-guards');
const HOOK_MS = 120_000;
/** A case that runs a whole dry or real run (a snapshot of copies), under the load of `pnpm verify`. */
const RUN_CASE_MS = 120_000;
/** A case that runs one dry run to its end over the fake source (one snapshot of copies). */
const COPY_CASE_MS = 60_000;
const hex = () => newId().replaceAll('-', '').slice(-10);
/** Every request's reason holds this mark: no audit row, event or log may. */
const MARK = `guards-reason-${hex()}`;
const REASON = `${MARK} restore check`;
/** A bookkeeping schema of this file only: the online-steps guard reads it instead of `meta`. */
const META = `t_rstguards_${hex()}`;
const STEP_BEFORE = `9000_guards_before_${hex()}`;
const STEP_AFTER = `9001_guards_after_${hex()}`;

let staff: RestoreStaff;
/**
 * Seeded before the capture: A (the dry run), L (lease), C (cancel), F (failures), G (guards), P
 * (records being moved to the split table, live and in the snapshot).
 */
let a: RestoreTestTenant;
let l: RestoreTestTenant;
let c: RestoreTestTenant;
let f: RestoreTestTenant;
let g: RestoreTestTenant;
let p: RestoreTestTenant;
/** P's record layout before it was set to `copying`; set back at the end. */
let pLayout: 'legacy' | 'copying' | 'split' = 'split';
/** Seeded after the capture: absent from the snapshot. */
let late: RestoreTestTenant;
let takenAt: Date;
let at: Date;
let previewRunId = '';
const runIds: string[] = [];

async function codeOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'accepted';
  } catch (error) {
    if (error instanceof RestoreError) return `${error.kind}:${error.code}`;
    return `other:${error instanceof Error ? error.name : String(error)}`;
  }
}

async function request(tenant: RestoreTestTenant, source: RestoreSource = kit.source) {
  const { runId } = await requestRun(
    { tenantId: tenant.tenantId, at: at.toISOString(), reason: REASON },
    staff.actor(),
    { source },
  );
  runIds.push(runId);
  return runId;
}

async function runToEnd(runId: string, extra: Partial<AdvanceOptions> = {}): Promise<RestoreRun> {
  const leaseOwner = newId();
  for (let i = 0; i < 20; i++) {
    const r = await advanceRun(runId, { leaseOwner, source: kit.source, ...extra });
    if (r.done) return (await loadRestoreRun(runId)) as RestoreRun;
  }
  throw new Error('the run did not end');
}

interface Entry {
  action: string;
  detail: Record<string, unknown>;
  staffId: string | null;
}

/** The tenant's audit entries about one run, oldest first. */
async function entries(tenantId: string, runId: string): Promise<Entry[]> {
  return getTenantDb(tenantId, 'admin').read(async (tx) => {
    const rows = await tx.query<{ action: string; detail: unknown; actor_staff_id: string | null }>(
      `select action, detail, actor_staff_id from tenant.audit_log
        where tenant_id = $1::uuid and object_kind = 'tenant_restore_run' and object_id = $2
        order by at, id`,
      [tenantId, runId],
    );
    return rows.map((r) => ({
      action: r.action,
      detail: r.detail as Record<string, unknown>,
      staffId: r.actor_staff_id,
    }));
  });
}

/** The staff log's rows of one run's end. */
async function finishedRows(runId: string) {
  return withConn('admin', 'platform', (conn) =>
    conn.query<{
      staff_id: string;
      action: string;
      target: string;
      detail: Record<string, unknown>;
    }>(
      `select staff_id, action, target, detail from platform.staff_audit
        where action = 'tenantRestore.finished' and detail->>'runId' = $1`,
      [runId],
    ),
  );
}

/** The run's own copies of the tag that are left. */
async function copiesOf(runId: string): Promise<string[]> {
  const run = runId.replaceAll('-', '').slice(-12);
  return (await listFakeRunCopies({ tag: kit.tag }))
    .filter((r) => r.name.startsWith(`erp_rstrun_${run}_`))
    .map((r) => r.name);
}

/** A run that ended `failed` with `code` left its two entries and its staff row. */
async function expectFailed(tenant: RestoreTestTenant, runId: string, code: string) {
  const run = (await loadRestoreRun(runId)) as RestoreRun;
  expect(run.state).toBe('failed');
  expect(run.errorCode).toBe(code);
  expect(run.finishedAt).not.toBeNull();
  expect(run.leaseOwner).toBeNull();
  const log = await entries(tenant.tenantId, runId);
  expect(log.map((e) => e.action)).toEqual(['tenant.restore.requested', 'tenant.restore.failed']);
  expect(log[1]?.detail).toEqual({ runId, code });
  expect(log.every((e) => e.staffId === staff.staffId)).toBe(true);
  const rows = await finishedRows(runId);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ staff_id: staff.staffId, target: tenant.tenantId });
  expect(rows[0]?.detail).toMatchObject({ runId, state: 'failed', dryRun: true, code });
  expect(await copiesOf(runId)).toEqual([]);
  return run;
}

/** Runs one statement in the live platform database and the tenant database `main`. */
async function onLiveMeta(sql: string, params: unknown[] = []) {
  const targets = new Set(['platform', 'tenant'] as const);
  for (const target of targets) {
    await withConn('migrator', target, (conn) => conn.query(sql, params));
  }
}

beforeAll(async () => {
  await kit.cleanUp();
  // The staff member and the tenants are independent of each other: made side by side.
  [staff, a, l, c, f, g, p] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('a'),
    seedRestoreTenant('l'),
    seedRestoreTenant('c'),
    seedRestoreTenant('f'),
    seedRestoreTenant('g'),
    seedRestoreTenant('p'),
  ]);
  // P's records are being moved to the split table (the copy engine's begin, design part-02 2.15)
  // at the capture and still are live.
  pLayout = await getTenantDb(p.tenantId).read(async (tx) => tx.storage.records);
  await setRecordStorage(p.tenantId, 'copying');
  await onLiveMeta(`create schema if not exists ${META}`);
  await onLiveMeta(
    `create table if not exists ${META}.online_steps (id text primary key,
       status text not null default 'running', state jsonb,
       started_at timestamptz not null default now(), updated_at timestamptz not null default now())`,
  );
  // As the real `meta` has it: the engine reads the tenant's copy as erp_ops (T12HS03).
  await onLiveMeta(`grant usage on schema ${META} to erp_admin, erp_ops`);
  await onLiveMeta(`grant select on ${META}.online_steps to erp_admin, erp_ops`);
  await withConn('migrator', 'platform', (conn) =>
    conn.query(`insert into ${META}.online_steps (id, status) values ($1, 'done')`, [STEP_BEFORE]),
  );
  takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  // The guard compares the steps of now with those of the capture, which must hold them.
  await kit.capture(takenAt, [META]);
  late = await seedRestoreTenant('late');
  await backdateTenant(late.tenantId, 0);
}, HOOK_MS);

afterAll(async () => {
  if (p) await setRecordStorage(p.tenantId, pLayout);
  await kit.cleanUp();
  await onLiveMeta(`drop schema if exists ${META} cascade`);
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('requestRun', () => {
  it('refuses each bad dry run with its code and writes no run', async () => {
    const ask = (input: Record<string, unknown>, source: RestoreSource = kit.source) =>
      codeOf(
        requestRun(
          { tenantId: a.tenantId, at: at.toISOString(), reason: REASON, ...input } as never,
          staff.actor(),
          { source },
        ),
      );
    expect(await ask({ tenantId: 'not-a-uuid' })).toBe('VALIDATION:invalid_id');
    expect(await ask({ at: 'yesterday' })).toBe('VALIDATION:invalid_time');
    expect(await ask({ at: '2026-01-01T00:00:00' })).toBe('VALIDATION:invalid_time');
    // A day the month does not have is not rolled over into the next month.
    expect(await ask({ at: '2026-02-31T00:00:00Z' })).toBe('VALIDATION:invalid_time');
    expect(await ask({ reason: 'ab' })).toBe('VALIDATION:reason_length');
    expect(await ask({ reason: 'x'.repeat(501) })).toBe('VALIDATION:reason_length');
    // Counted in characters, as the run row's check counts them: two characters, four UTF-16 units.
    expect(await ask({ reason: '\u{1F600}\u{1F600}' })).toBe('VALIDATION:reason_length');
    expect(await ask({ at: new Date(Date.now() - 30_000).toISOString() })).toBe(
      'VALIDATION:at_in_future',
    );
    expect(await ask({ tenantId: newId() })).toBe('NOT_FOUND:tenant_not_found');
    // Before the source's window (the tenant is older), and before the tenant's `created_at`.
    expect(await ask({ at: new Date(takenAt.getTime() - 60_000).toISOString() })).toBe(
      'VALIDATION:at_too_old',
    );
    expect(await ask({ tenantId: late.tenantId })).toBe('VALIDATION:at_too_old');
    const empty = restoreKit('admin-restore-guards-empty').source;
    expect(await ask({}, empty)).toBe('VALIDATION:source_unavailable');
    expect(await ask({}, restoreSource({ RESTORE_SOURCE: 'none' }))).toBe(
      'VALIDATION:source_unavailable',
    );
    const [row] = await withConn('admin', 'platform', (conn) =>
      conn.query<{ n: number }>(
        'select count(*)::int as n from platform.tenant_restore_runs where tenant_id = any($1::uuid[])',
        [[a.tenantId, late.tenantId]],
      ),
    );
    expect(row?.n).toBe(0);
  });

  it('refuses a second open run of a tenant, also when both ask at once', async () => {
    const both = await Promise.all([codeOf(request(f)), codeOf(request(f))]);
    expect(both.sort()).toEqual(['CONFLICT:run_open', 'accepted']);
    expect(await codeOf(request(f))).toBe('CONFLICT:run_open');
    const open = runIds.at(-1) as string;
    expect(await cancelRun(open, staff.actor())).toEqual({ state: 'cancelled' });
  });
});

describe('advanceRun', () => {
  it(
    'moves a dry run through every phase, stopped after each and resumed, to done',
    async () => {
      const runId = await request(a);
      const first = await entries(a.tenantId, runId);
      expect(first).toEqual([
        {
          action: 'tenant.restore.requested',
          detail: { runId, at: at.toISOString(), dryRun: true },
          staffId: staff.staffId,
        },
      ]);
      const states: string[] = [];
      for (let k = 1; k <= 10; k++) {
        // Each call is a new worker after the last one stopped: its lease has run out.
        const later = k * 61_000;
        const r = await advanceRun(runId, {
          leaseOwner: newId(),
          budgetMs: 0,
          now: () => new Date(Date.now() + later),
          source: kit.source,
        });
        states.push(r.state);
        const row = (await loadRestoreRun(runId)) as RestoreRun;
        expect(row.state).toBe(r.state);
        if (r.state === 'checking') {
          expect(row.sourceKind).toBe('fake');
          expect(row.startedAt).not.toBeNull();
          expect(JSON.stringify(row.sourceRef)).not.toMatch(/postgres(ql)?:\/\//);
          expect((await copiesOf(runId)).length).toBeGreaterThan(0);
        }
        if (r.done) break;
      }
      expect(states).toEqual(['snapshot', 'checking', 'counting', 'finishing', 'done']);
      const run = (await loadRestoreRun(runId)) as RestoreRun;
      expect(run.finishedAt).not.toBeNull();
      expect(run.leaseOwner).toBeNull();
      expect(run.errorCode).toBeNull();
      expect(Object.keys(run.report.durations as object).sort()).toEqual(
        ['checking', 'counting', 'finishing', 'requested', 'snapshot'].sort(),
      );
      expect(await copiesOf(runId)).toEqual([]);
      const log = await entries(a.tenantId, runId);
      expect(log.map((e) => e.action)).toEqual([
        'tenant.restore.requested',
        'tenant.restore.previewed',
      ]);
      expect(log[1]?.detail).toMatchObject({ runId, totals: { removed: 0, added: 0 } });
      const rows = await finishedRows(runId);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.staff_id).toBe(staff.staffId);
      expect(rows[0]?.detail).toMatchObject({ runId, state: 'done', dryRun: true });
      expect(rows[0]?.detail.totals).toBeTypeOf('object');
      // An ended run does nothing more.
      expect(await advanceRun(runId, { leaseOwner: newId(), source: kit.source })).toEqual({
        state: 'done',
        done: true,
      });
      previewRunId = runId;
    },
    RUN_CASE_MS,
  );

  it(
    'works on a run under one lease at a time; another owner takes over after it ends',
    async () => {
      const runId = await request(l);
      const one = newId();
      const two = newId();
      expect(await advanceRun(runId, { leaseOwner: one, budgetMs: 0, source: kit.source })).toEqual(
        {
          state: 'snapshot',
          done: false,
        },
      );
      // The lease of `one` lives: `two` does nothing.
      expect(await advanceRun(runId, { leaseOwner: two, source: kit.source })).toEqual({
        state: 'snapshot',
        done: false,
      });
      expect((await loadRestoreRun(runId))?.leaseOwner).toBe(one);
      // A minute later the lease has ended: `two` takes the run over.
      const later = () => new Date(Date.now() + 61_000);
      const taken = await advanceRun(runId, {
        leaseOwner: two,
        budgetMs: 0,
        now: later,
        source: kit.source,
      });
      expect(taken).toEqual({ state: 'checking', done: false });
      expect((await loadRestoreRun(runId))?.leaseOwner).toBe(two);
      // Now `one` waits, and `two` finishes (its snapshot reopened from the run's ref).
      expect(await advanceRun(runId, { leaseOwner: one, source: kit.source })).toEqual({
        state: 'checking',
        done: false,
      });
      expect(await advanceRun(runId, { leaseOwner: two, now: later, source: kit.source })).toEqual({
        state: 'done',
        done: true,
      });
      expect(await copiesOf(runId)).toEqual([]);
    },
    RUN_CASE_MS,
  );

  it(
    'ends a run whose source fails to open as failed with its code, never its text',
    async () => {
      const failing = (error: Error): RestoreSource => ({
        ...kit.source,
        kind: 'fake',
        open: () => Promise.reject(error),
      });
      const known = failing(
        new RestoreSourceError(
          'source_failed',
          `no copy of postgres://u:s3cret@db.test/x ${REASON}`,
        ),
      );
      const first = await request(f, known);
      await runToEnd(first, { source: known });
      await expectFailed(f, first, 'source_failed');
      const other = failing(new Error(`boom postgres://u:s3cret@db.test/x ${REASON}`));
      const second = await request(f, other);
      await runToEnd(second, { source: other });
      await expectFailed(f, second, 'internal');
    },
    COPY_CASE_MS,
  );
});

describe('cancelRun', () => {
  it(
    'cancels a run before its swap: snapshot closed, entry and staff row written',
    async () => {
      const runId = await request(c);
      await advanceRun(runId, { leaseOwner: newId(), budgetMs: 0, source: kit.source });
      await advanceRun(runId, {
        leaseOwner: newId(),
        budgetMs: 0,
        source: kit.source,
        now: () => new Date(Date.now() + 61_000),
      });
      expect((await loadRestoreRun(runId))?.state).toBe('checking');
      expect((await copiesOf(runId)).length).toBeGreaterThan(0);
      const canceller = staff.actor();
      expect(await cancelRun(runId, canceller, { source: kit.source })).toEqual({
        state: 'cancelled',
      });
      const run = (await loadRestoreRun(runId)) as RestoreRun;
      expect(run).toMatchObject({ state: 'cancelled', errorCode: 'cancelled', leaseOwner: null });
      expect(run.finishedAt).not.toBeNull();
      expect(await copiesOf(runId)).toEqual([]);
      // A worker finds it ended; cancelling again changes nothing.
      expect(await advanceRun(runId, { leaseOwner: newId(), source: kit.source })).toEqual({
        state: 'cancelled',
        done: true,
      });
      expect(await cancelRun(runId, staff.actor(), { source: kit.source })).toEqual({
        state: 'cancelled',
      });
      const log = await entries(c.tenantId, runId);
      expect(log.map((e) => e.action)).toEqual([
        'tenant.restore.requested',
        'tenant.restore.cancelled',
      ]);
      expect(log[1]?.detail).toEqual({ runId, code: 'cancelled' });
      const rows = await finishedRows(runId);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.detail).toMatchObject({ runId, state: 'cancelled', dryRun: true });
    },
    COPY_CASE_MS,
  );

  it('refuses from the swap on, and an ended run', async () => {
    const runId = await request(c);
    await withConn('admin', 'platform', (conn) =>
      conn.query(`update platform.tenant_restore_runs set state = 'swapping' where id = $1`, [
        runId,
      ]),
    );
    expect(await codeOf(cancelRun(runId, staff.actor(), { source: kit.source }))).toBe(
      'VALIDATION:not_cancellable',
    );
    await withConn('admin', 'platform', (conn) =>
      conn.query(
        `update platform.tenant_restore_runs set state = 'failed', finished_at = now()
          where id = $1`,
        [runId],
      ),
    );
    expect(await codeOf(cancelRun(previewRunId, staff.actor()))).toBe('VALIDATION:not_cancellable');
    expect(await codeOf(cancelRun(newId(), staff.actor()))).toBe('NOT_FOUND:run_not_found');
    expect(await codeOf(cancelRun('nope', staff.actor()))).toBe('VALIDATION:invalid_id');
  });

  it(
    'refuses a run already ending failed, which then ends failed with one set of rows',
    async () => {
      const runId = await request(c);
      await withConn('admin', 'platform', (conn) =>
        conn.query(
          `update platform.tenant_restore_runs
            set state = 'checking', phase_cursor = jsonb_build_object('failing', 'internal',
                  'staffAuditId', $2::text)
          where id = $1`,
          [runId, newId()],
        ),
      );
      expect(await codeOf(cancelRun(runId, staff.actor(), { source: kit.source }))).toBe(
        'VALIDATION:not_cancellable',
      );
      await runToEnd(runId);
      await expectFailed(c, runId, 'internal');
    },
    COPY_CASE_MS,
  );
});

describe('a real run', () => {
  const start = (input: Record<string, unknown>) =>
    codeOf(
      requestRun(
        { previewRunId, confirmSubdomain: a.subdomain, ...input } as never,
        staff.actor(),
        { source: kit.source },
      ),
    );

  it('is refused without a finished dry run of the tenant, its subdomain and the access review', async () => {
    expect(await start({ previewRunId: 'nope' })).toBe('VALIDATION:invalid_id');
    expect(await start({ previewRunId: newId() })).toBe('VALIDATION:preview_required');
    expect(await start({ previewRunId: runIds[runIds.length - 1] })).toBe(
      'VALIDATION:preview_required',
    );
    expect(await start({ confirmSubdomain: 'someone-else' })).toBe('VALIDATION:subdomain_mismatch');
    await withConn('admin', 'platform', (conn) =>
      conn.query(
        `update platform.tenant_restore_runs
            set report = jsonb_set(report, '{access}', jsonb_build_object('tenantRolesChanged',
                  jsonb_build_array($2::text)))
          where id = $1`,
        [previewRunId, a.ownerId],
      ),
    );
    expect(await start({})).toBe('VALIDATION:access_review_required');
    expect(await start({ confirmAccessChanges: false })).toBe('VALIDATION:access_review_required');
  });

  it('takes its moment and reason from the dry run', async () => {
    const { runId } = await requestRun(
      {
        previewRunId,
        confirmSubdomain: ` ${a.subdomain.toUpperCase()} `,
        confirmAccessChanges: true,
      },
      staff.actor('command'),
      { source: kit.source },
    );
    runIds.push(runId);
    const run = (await loadRestoreRun(runId)) as RestoreRun;
    const preview = (await loadRestoreRun(previewRunId)) as RestoreRun;
    expect(run).toMatchObject({
      tenantId: a.tenantId,
      dryRun: false,
      previewId: previewRunId,
      reason: preview.reason,
      via: 'command',
      state: 'requested',
      options: { restoreRemovedAccess: false, confirmAccessChanges: true },
    });
    expect(run.at.getTime()).toBe(preview.at.getTime());
    expect((await entries(a.tenantId, runId)).map((e) => e.detail)).toEqual([
      { runId, at: at.toISOString(), dryRun: false },
    ]);
    expect(await cancelRun(runId, staff.actor(), { source: kit.source })).toEqual({
      state: 'cancelled',
    });
  });

  it('is refused once the dry run is more than a day old', async () => {
    await withConn('admin', 'platform', (conn) =>
      conn.query(
        `update platform.tenant_restore_runs set finished_at = now() - interval '25 hours'
          where id = $1`,
        [previewRunId],
      ),
    );
    expect(await start({ confirmAccessChanges: true })).toBe('VALIDATION:preview_expired');
  });
});

describe('the guards of the check phase', () => {
  it('lists the replays the erasures and the imports need', () => {
    expect(REPLAY_REQUIRED).toEqual({
      erasures: 'privacy.erasures',
      intake_runs: 'intake.stop',
    });
  });

  it(
    'refuses a tenant the snapshot does not have: tenant_absent_at',
    async () => {
      await backdateTenant(late.tenantId, BACKDATE_MS);
      const runId = await request(late);
      await runToEnd(runId);
      const run = await expectFailed(late, runId, 'tenant_absent_at');
      // The tenant made after the capture has its record layout row (`storage_state`, a guard
      // table) only live, so the guard of that table refuses too.
      expect(run.report.refusals).toEqual(['tenant_absent_at', 'changed_since:storage_state']);
    },
    COPY_CASE_MS,
  );

  it(
    'refuses an online step done since the moment: online_step_since:<id>',
    async () => {
      await withConn('migrator', 'platform', (conn) =>
        conn.query(`insert into ${META}.online_steps (id, status) values ($1, 'done')`, [
          STEP_AFTER,
        ]),
      );
      const runId = await request(g);
      await runToEnd(runId, { metaSchema: META });
      const run = await expectFailed(g, runId, `online_step_since:${STEP_AFTER}`);
      expect(run.report.refusals).toEqual([`online_step_since:${STEP_AFTER}`]);
    },
    COPY_CASE_MS,
  );

  it(
    'refuses a guard table whose rows changed: changed_since:<table>',
    async () => {
      // The tenant's audit log has entries written after the capture (this file's requests).
      const manifest: Record<string, TenantTableInfo> = {
        ...TENANT_TABLES,
        audit_log: { restore: 'guard' },
      };
      const runId = await request(g);
      await runToEnd(runId, { manifest });
      await expectFailed(g, runId, 'changed_since:audit_log');
    },
    COPY_CASE_MS,
  );

  it(
    'refuses a tenant whose records are being moved to the split table: records_copying',
    async () => {
      const runId = await request(p);
      await runToEnd(runId);
      const run = await expectFailed(p, runId, 'records_copying');
      // The layout row is the same live and in the snapshot: only the layout guard refuses.
      expect(run.report.refusals).toEqual(['records_copying']);
    },
    COPY_CASE_MS,
  );

  it(
    'refuses a table that needs a replay hook nobody registered: replay_missing:<name>',
    async () => {
      const runId = await request(g);
      await runToEnd(runId, { replayRequired: { audit_log: 'test.guards.replay' } });
      await expectFailed(g, runId, 'replay_missing:test.guards.replay');
    },
    COPY_CASE_MS,
  );

  it(
    'refuses with a registered guard',
    async () => {
      const off = registerRestoreGuard('test.guards.custom', async (ctx) =>
        ctx.tenantId === g.tenantId ? 'test_custom_guard' : null,
      );
      try {
        const runId = await request(g);
        await runToEnd(runId);
        await expectFailed(g, runId, 'test_custom_guard');
      } finally {
        off();
      }
    },
    COPY_CASE_MS,
  );

  it(
    'lets a run pass an unchanged guard table and a registered replay hook',
    async () => {
      const off = registerRestoreReplay({ name: 'test.guards.replay', run: async () => {} });
      try {
        const manifest: Record<string, TenantTableInfo> = {
          ...TENANT_TABLES,
          org_units: { restore: 'guard' },
          user_roles: { restore: 'guard' },
        };
        const runId = await request(g);
        const run = await runToEnd(runId, {
          manifest,
          replayRequired: { audit_log: 'test.guards.replay' },
        });
        expect(run.state).toBe('done');
        expect(run.report.refusals).toBeUndefined();
      } finally {
        off();
      }
    },
    COPY_CASE_MS,
  );
});

describe('the audit rows', () => {
  it('hold no reason, no URL and no password', async () => {
    const tenants = [a, l, c, f, g, late];
    const texts: string[] = [];
    for (const t of tenants) {
      await getTenantDb(t.tenantId, 'admin').read(async (tx) => {
        const audit = await tx.query<{ detail: unknown }>(
          `select detail from tenant.audit_log
            where tenant_id = $1::uuid and action like 'tenant.restore.%'`,
          [t.tenantId],
        );
        const events = await tx.query<{ payload: unknown }>(
          `select payload from tenant.outbox
            where tenant_id = $1::uuid and topic like 'tenant.restore.%'`,
          [t.tenantId],
        );
        texts.push(...audit.map((r) => JSON.stringify(r.detail)));
        texts.push(...events.map((r) => JSON.stringify(r.payload)));
      });
    }
    const staffRows = await withConn('admin', 'platform', (conn) =>
      conn.query<{ detail: unknown }>(
        `select detail from platform.staff_audit
          where action = 'tenantRestore.finished' and detail->>'runId' = any($1::text[])`,
        [runIds],
      ),
    );
    texts.push(...staffRows.map((r) => JSON.stringify(r.detail)));
    const runs = await withConn('admin', 'platform', (conn) =>
      conn.query<{ text: string }>(
        `select concat_ws(' ', error_code, source_ref::text, report::text, phase_cursor::text) as text
           from platform.tenant_restore_runs where id = any($1::uuid[])`,
        [runIds],
      ),
    );
    texts.push(...runs.map((r) => r.text));
    expect(staffRows.length).toBeGreaterThanOrEqual(10);
    expect(texts.length).toBeGreaterThan(20);
    for (const text of texts) {
      expect(text).not.toContain(MARK);
      expect(text).not.toMatch(/postgres(ql)?:\/\//);
      expect(text).not.toContain('s3cret');
    }
  });
});
