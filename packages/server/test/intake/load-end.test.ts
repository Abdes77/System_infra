// How a load ends (TIMPSS08b; docs/design/part-40-core.md 5.4, "One end for every run"; autobuild/SPEC.md
// Q40.136, Q40.138): `finishLoad` behind `workOnRun`, and the sweep. Batches are handed over by
// `handOver` and written by T06C's real job, row by row where an end comes in the middle; the turn of
// `intake.load` is the stand-in of load-support.ts. After every end the test says exactly which rows
// were written, refused and linked, and that no import is left at work (`whatIsLeft`).
import {
  AUDIT_LOG_SOURCE,
  commitChange,
  getTenantDb,
  type Json,
  OUTBOX_SOURCE,
  type TenantDb,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { type JobResult, jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cancelImport } from '../../src/imports/start.ts';
import { endOfImport, finishLoad, LOAD_WAIT_SECONDS } from '../../src/intake/load-end.ts';
import { settleRun } from '../../src/intake/settle.ts';
import {
  cancelRun,
  change,
  ENDING,
  LOAD_JOB,
  loadOfImport,
  RUN_JOBS,
  type RunEnd,
  runAtWork,
} from '../../src/intake/store.ts';
import { endRun, workOnRun } from '../../src/jobs/intake-run.ts';
import { runIntakeSweep } from '../../src/jobs/intake-sweep.ts';
import { sweepImports } from '../../src/jobs/records-import-sweep.ts';
import { contextOf } from '../files/jobs-support.ts';
import type { Workspace } from '../procedures/support.ts';
import {
  endImport,
  handedLoad,
  type Load,
  loadTurn,
  oldEnd,
  registerLoadStandIn,
  whatIsLeft,
  writeSome,
} from './load-support.ts';
import { inChange, intakeWorkspace, logOf, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
/** Who is no member of the workspace at the moment. */
const gone = vi.hoisted(() => new Set<string>());
vi.mock('../../src/notifications/recipient.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/notifications/recipient.ts')>();
  const recipientAccess: typeof real.recipientAccess = async (db, tenantId, userId, ...more) =>
    gone.has(userId) ? null : real.recipientAccess(db, tenantId, userId, ...more);
  return { ...real, recipientAccess };
});

let ws: Workspace;
let db: TenantDb;
const errors: string[] = [];

beforeAll(async () => {
  vi.spyOn(console, 'error').mockImplementation((...args) => void errors.push(args.join(' ')));
  ws = await intakeWorkspace(['records.csv', 'notifications.inbox']);
  db = getTenantDb(ws.tenantId);
  resetJobs();
}, 120_000);
beforeEach(async () => {
  gone.clear();
  errors.length = 0;
  resetJobs();
  for (const table of ['import_chunks', 'imports', 'intake_runs']) {
    await sql(ws, `delete from tenant.${table} where tenant_id = $1::uuid`);
  }
});
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
}, 30_000);

const FIRMS = ['Acme', 'Bolt', 'Coil'];
const WAIT = { again: { afterSeconds: LOAD_WAIT_SECONDS } };
const [H, W, R] = ['handed', 'written', 'refused'];

/** A turn of the load; `payload` as its own topic gives it, else as an import's event does. */
const turn = (payload: Json, last = false, work?: () => Promise<void>): Promise<JobResult> =>
  loadTurn({ ...contextOf(LOAD_JOB, db, payload), lastAttempt: last }, work);
const broken = async () => {
  throw new Error('broken');
};
/** A load whose import has written the first of its three rows and is at work. */
async function inTheMiddle(): Promise<Load> {
  const load = await handedLoad(ws, FIRMS);
  expect(await writeSome(ws, load.importId, 1)).toEqual({ again: { afterSeconds: 0 } });
  expect(await whatIsLeft(ws, load)).toMatchObject({ import: 'running', rows: [H, H, H] });
  return load;
}
/** The one row that was written has its link, the two others are refused, nothing is at work. */
const settledAs = (state: string, code: string | null, status: string | null) => ({
  ...{ run: [state, code], import: status },
  ...{ rows: [W, R, R], links: ['i:1'] },
});
/** The load waits for its import, which is cancelled: nothing is settled and it has not ended. */
const WAITING = { run: ['running', null], import: 'cancelled', rows: [H, H, H], links: [] };
const cancel = ({ projectId, runId }: Load) =>
  cancelRun(
    db,
    { userId: ws.members.admin.userId, staffId: null, requestId: 'load-end-test' },
    ws.members.admin.userId,
    projectId,
    runId,
  );
const resultsOf = ({ projectId }: Load) =>
  sql(
    ws,
    `select result, reason from tenant.intake_rows
      where tenant_id = $1::uuid and project_id = $2::uuid order by row_no`,
    [projectId],
  );
const set = ({ runId }: Load, what: string) =>
  sql(ws, `update tenant.intake_runs set ${what} where tenant_id = $1::uuid and id = $2::uuid`, [
    runId,
  ]);

describe('a load ends once its import is over and its rows are settled', () => {
  it('cancelled by its person while the import writes: it waits, and comes back', async () => {
    const load = await inTheMiddle();
    expect(await cancel(load)).toMatchObject({ state: 'running', cancelRequested: true });
    expect(await turn({ runId: load.runId })).toEqual(WAIT);
    expect(await whatIsLeft(ws, load)).toEqual(WAITING);
    // The cells of the file are gone with the import.
    const chunks = 'select 1 from tenant.import_chunks where tenant_id = $1::uuid';
    expect(await sql(ws, chunks)).toEqual([]);
    // Waiting again writes nothing.
    const before = (await logOf(ws, load.runId)).length;
    expect(await turn({ runId: load.runId })).toEqual(WAIT);
    expect((await logOf(ws, load.runId)).length).toBe(before);

    await oldEnd(ws, load.importId);
    expect(await turn({ runId: load.runId })).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('cancelled', null, 'cancelled'));
    expect(await resultsOf(load)).toEqual([
      { result: 'created', reason: null },
      { result: 'skipped', reason: 'not_reached' },
      { result: 'skipped', reason: 'not_reached' },
    ]);
    // The load's mark was kept, so the link knows what the record holds.
    const [link] = await sql<{ hash: string | null }>(
      ws,
      `select content_hash as hash from tenant.intake_links
        where tenant_id = $1::uuid and project_id = $2::uuid`,
      [load.projectId],
    );
    expect(link?.hash).toMatch(/./);
  });

  it('cancelled while paused: it goes back to its job, which settles it', async () => {
    const load = await inTheMiddle();
    await set(load, `state = 'paused', error_code = 'sign_in'`);
    expect(await cancel(load)).toMatchObject({ state: 'queued', errorCode: null });
    expect(await turn({ runId: load.runId })).toEqual(WAIT);
    await oldEnd(ws, load.importId);
    expect(await turn({ runId: load.runId })).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('cancelled', null, 'cancelled'));
  });

  it('the person is no member any more, and one again while it waits: it still ends `no_access`', async () => {
    const load = await inTheMiddle();
    gone.add(ws.members.admin.userId);
    expect(await turn({ runId: load.runId })).toEqual(WAIT);
    expect(await whatIsLeft(ws, load)).toEqual(WAITING);
    gone.clear();
    expect(await turn({ runId: load.runId })).toEqual(WAIT);
    await oldEnd(ws, load.importId);
    expect(await turn({ runId: load.runId })).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('failed', 'no_access', 'cancelled'));
  });

  it('a person who cancels a load that is ending gets it `cancelled`', async () => {
    const load = await inTheMiddle();
    gone.add(ws.members.admin.userId);
    expect(await turn({ runId: load.runId })).toEqual(WAIT);
    await cancel(load);
    await oldEnd(ws, load.importId);
    expect(await turn({ runId: load.runId })).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('cancelled', null, 'cancelled'));
  });

  it('the last attempt failed and the import is at work: it waits instead of failing', async () => {
    const load = await inTheMiddle();
    await expect(turn({ runId: load.runId }, false, broken)).rejects.toThrow('broken');
    expect(await whatIsLeft(ws, load)).toMatchObject({ import: 'running', rows: [H, H, H] });
    expect(await turn({ runId: load.runId }, true, broken)).toEqual(WAIT);
    expect(errors, 'the error is told, since the attempt does not fail').toHaveLength(1);
    expect(errors[0]).toMatch(`run ${load.runId} failed and waits to end`);
    expect(await whatIsLeft(ws, load)).toEqual(WAITING);
    await oldEnd(ws, load.importId);
    // The next turn does not take the import it cancelled for one a person cancelled.
    expect(await turn({ runId: load.runId })).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('failed', 'internal', 'cancelled'));
  });

  it('the last attempt failed and the import is over: it is settled and ends at once', async () => {
    const load = await handedLoad(ws, FIRMS);
    while (await writeSome(ws, load.importId, 10));
    await expect(turn({ runId: load.runId }, true, broken)).rejects.toThrow('broken');
    expect(await whatIsLeft(ws, load)).toEqual({
      ...{ run: ['failed', 'internal'], import: 'done' },
      ...{ rows: [W, W, W], links: ['i:1', 'i:2', 'i:3'] },
    });
  });

  it('the import is cancelled in the ordinary list: the run is `cancelled`', async () => {
    const load = await inTheMiddle();
    expect(await inChange(ws, (tx) => cancelImport(tx, load.importId))).toBe(true);
    expect(await turn({ importId: load.importId, status: 'cancelled' })).toMatchObject(WAIT);
    expect(await whatIsLeft(ws, load)).toEqual(WAITING);
    await oldEnd(ws, load.importId);
    expect(await turn({ runId: load.runId })).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('cancelled', null, 'cancelled'));
  });

  it.each<[code: string | null, row: number, ends: string]>([
    ['no_access', 0, 'no_access'],
    ['forbidden', 1, 'forbidden'],
    ['not_found', 1, 'not_found'],
    ['expired', 0, 'expired'],
    ['restored', 0, 'restored'],
    ['rows_missing', 3, 'rows_missing'],
    ['unknown_column', 1, 'import_failed'],
    [null, 0, 'import_failed'],
  ])('the import failed with %s: the run ends with its code', async (code, row, ends) => {
    const load = await inTheMiddle();
    await endImport(
      ws,
      load.importId,
      'failed',
      code === null ? [] : [{ row, field: null, message: code }],
    );
    expect(await turn({ importId: load.importId })).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('failed', ends, 'failed'));
  });

  it('an import T06C itself ended, for a person who left and for rows that are gone', async () => {
    const ended = async (load: Load) => {
      expect(await writeSome(ws, load.importId, 1)).toBeUndefined();
      gone.clear();
      // It ended by itself, so it writes no more: nothing is waited for.
      expect(await turn({ importId: load.importId })).toBeUndefined();
      return whatIsLeft(ws, load);
    };
    const left = await inTheMiddle();
    gone.add(ws.members.admin.userId);
    expect(await ended(left)).toEqual(settledAs('failed', 'no_access', 'failed'));
    const missing = await inTheMiddle();
    await sql(ws, 'delete from tenant.import_chunks where tenant_id = $1::uuid');
    expect(await ended(missing)).toEqual(settledAs('failed', 'rows_missing', 'failed'));
  });

  it('an import that is done, or gone, ends no load', () => {
    expect(endOfImport({ status: 'done', code: null })).toBeNull();
    expect(endOfImport({ status: null, code: null })).toBeNull();
  });

  it('an end that came once is the end: the cursor keeps the first, beside what stood there', async () => {
    const load = await inTheMiddle();
    const ends: RunEnd[] = [{ state: 'failed', code: 'plan_refused' }, { state: 'cancelled' }];
    for (const to of ends) {
      const at = await runAtWork(db, load.runId, 'load');
      if (!at) throw new Error('no run');
      expect(await finishLoad(contextOf(LOAD_JOB, db, null), at, to)).toEqual(WAIT);
    }
    const now = await runAtWork(db, load.runId, 'load');
    expect(now?.cursor).toEqual({ mark: expect.anything(), [ENDING]: ends[0] });
  });

  it('a run that ends meanwhile ends once, and its job says nothing', async () => {
    const load = await inTheMiddle();
    const result = await turn({ runId: load.runId }, true, async () => {
      await set(load, `state = 'failed', error_code = 'restored', finished_at = now()`);
      const at = { run: { id: load.runId, projectId: load.projectId } } as never;
      await finishLoad(contextOf(LOAD_JOB, db, null), at, { state: 'cancelled' });
    });
    expect(result).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toMatchObject({ run: ['failed', 'restored'] });
  });

  it('its end fails on the last attempt: it stays active, and the next turn ends it as decided', async () => {
    const load = await inTheMiddle();
    gone.add(ws.members.admin.userId);
    expect(await turn({ runId: load.runId })).toEqual(WAIT);
    gone.clear();
    await oldEnd(ws, load.importId);
    const ctx = { ...contextOf(LOAD_JOB, db, { runId: load.runId }), lastAttempt: true };
    const asked: RunEnd[] = [];
    const failing = workOnRun(ctx, 'load', broken, {
      beforeEnd: async (_, to) => {
        asked.push(to);
        throw new Error('away');
      },
    });
    await expect(failing).rejects.toThrow('away');
    // Once for the end, once for the last attempt: never `internal`, for another end was decided.
    const decided: RunEnd = { state: 'failed', code: 'no_access' };
    expect(asked).toEqual([decided, decided]);
    expect(await whatIsLeft(ws, load)).toEqual(WAITING);
    expect(await turn({ runId: load.runId })).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('failed', 'no_access', 'cancelled'));
  });

  it('the turn decides on an end and fails after it, on the last attempt: that end holds', async () => {
    const load = await inTheMiddle();
    await inChange(ws, (tx) => cancelImport(tx, load.importId));
    await oldEnd(ws, load.importId);
    const last = turn({ runId: load.runId }, true, async () => {
      const at = await runAtWork(db, load.runId, 'load');
      if (!at) throw new Error('no run');
      await finishLoad(contextOf(LOAD_JOB, db, null), at, { state: 'failed', code: 'outdated' });
      throw new Error('broken');
    });
    await expect(last).rejects.toThrow('broken');
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('failed', 'outdated', 'cancelled'));
  });

  it('a job that gives no `beforeEnd` ends as before, whatever its cursor holds', async () => {
    const load = await inTheMiddle();
    await set(load, `cursor = '{"ending": {"state": "cancelled"}}'`);
    const worked = vi.fn(async () => undefined);
    const ctx = contextOf(LOAD_JOB, db, { runId: load.runId });
    await workOnRun(ctx, 'load', worked);
    expect(worked).toHaveBeenCalledTimes(1);
    const failing = workOnRun({ ...ctx, lastAttempt: true }, 'load', broken);
    await expect(failing).rejects.toThrow('broken');
    expect(await whatIsLeft(ws, load)).toMatchObject({ run: ['failed', 'internal'] });
  });

  it('a caller that ends the run itself in `beforeEnd` is not in the way', async () => {
    const load = await handedLoad(ws, FIRMS);
    while (await writeSome(ws, load.importId, 10));
    await cancel(load);
    const ctx = contextOf(LOAD_JOB, db, { runId: load.runId });
    const answer = await workOnRun(ctx, 'load', broken, {
      beforeEnd: async (at, to) => {
        expect(await finishLoad(ctx, at, to)).toBe('end');
        await endRun(ctx, at.run, to);
        return 'end';
      },
    });
    expect(answer).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toMatchObject({ run: ['cancelled', null], rows: [W, W, W] });
  });
});

describe('the event of a load', () => {
  it('names it by its import; an ordinary import, another workspace or a wrong id moves nothing', async () => {
    const load = await handedLoad(ws, FIRMS);
    expect((await loadOfImport(db, load.importId))?.run.id).toBe(load.runId);
    const before = await logOf(ws);
    for (const payload of [
      ...[{ importId: newId() }, { importId: 'x' }, { importId: null }, {}, [], null, 'x'],
      ...[{ runId: load.importId }, { runId: newId(), importId: load.importId }],
    ]) {
      expect(await turn(payload, true, broken), JSON.stringify(payload)).toBeUndefined();
    }
    const other = await intakeWorkspace();
    const far = contextOf(LOAD_JOB, getTenantDb(other.tenantId), { importId: load.importId });
    expect(await loadTurn({ ...far, lastAttempt: true }, broken)).toBeUndefined();
    expect(await logOf(ws)).toEqual(before);
    expect(await whatIsLeft(ws, load)).toMatchObject({ run: ['running', null], rows: [H, H, H] });
  }, 60_000);

  it('is not lost by a wait on the last attempt, through the real runner', async () => {
    // T06C's job is not registered: the import stays as it is while the turns fail.
    registerLoadStandIn(broken);
    const load = await inTheMiddle();
    await commitChange(db, {
      ...change({ userId: null, staffId: null, requestId: 'load-end-test' }, 'x', 'run', newId()),
      authorize: async () => {},
      apply: async () => {},
      audit: () => ({}),
      events: () => [jobEvent(LOAD_JOB, { runId: load.runId })],
    });
    const eventOf = () =>
      sql<{ id: string; open: boolean }>(
        ws,
        `select id::text as id, processed_at is null as open from ${OUTBOX_SOURCE} o
          where tenant_id = $1::uuid and topic = 'job.intake.load' and payload->>'runId' = $2`,
        [load.runId],
      );
    const [sent] = await eventOf();
    const ran = (await runJobsUntilIdle({ tenantIds: [ws.tenantId] })).filter(
      ({ ref }) => ref === sent?.id,
    );
    expect(ran.length).toBeGreaterThan(1);
    expect(ran.map(({ outcome }) => outcome)).toEqual([
      ...ran.slice(1).map(() => 'failed'),
      'again',
    ]);
    const [event] = await eventOf();
    expect(event?.open).toBe(true);
    expect(await whatIsLeft(ws, load)).toEqual(WAITING);
  }, 60_000);
});

describe('the sweep and a load', () => {
  const HOURS = 1 / 24;
  /** The sweep, `days` from now. */
  const sweep = (days = 0) => {
    const at = Date.now() + days * 86_400_000;
    return runIntakeSweep(contextOf('intake.sweep', db, undefined), { clock: () => at });
  };
  const asked = async ({ runId }: Load) =>
    (await logOf(ws, runId)).filter(({ name }) => name === 'job.intake.load').length;

  it('an import its own sweep ended tells nobody: the sweep asks, and the turn ends `expired`', async () => {
    const load = await inTheMiddle();
    await sweep(2 * HOURS);
    await sweep(6);
    expect(await asked(load), 'while its import is at work').toBe(0);
    await sql(
      ws,
      `update tenant.imports set created_at = now() - interval '8 days'
        where tenant_id = $1::uuid`,
    );
    const ctx = contextOf('records.import.sweep', db, {});
    expect(await sweepImports(ctx)).toMatchObject({ expired: 1 });
    await sweep(2 * HOURS);
    expect(await asked(load)).toBe(1);
    expect(await turn({ runId: load.runId })).toMatchObject(WAIT);
    await oldEnd(ws, load.importId);
    expect(await turn({ runId: load.runId })).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('failed', 'expired', 'failed'));
  });

  it('a load a restore ended is settled by the sweep', async () => {
    const load = await inTheMiddle();
    // As `intake.stop` and `stopImports` leave them (server-admin/src/restore).
    await endImport(ws, load.importId, 'failed', [{ row: 0, field: null, message: 'restored' }]);
    await set(load, `state = 'failed', error_code = 'restored', finished_at = now()`);
    expect(await turn({ runId: load.runId })).toBeUndefined();
    await sweep(6 / 1440);
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('failed', 'restored', 'failed'));
  });

  /** A load that did not move for 9 days, asked the day before in vain. */
  const old = (load: Load) =>
    set(
      load,
      `created_at = now() - interval '9 days', started_at = now() - interval '9 days',
       progress_at = now() - interval '9 days', asked_at = now() - interval '23 hours'`,
    );

  /** The notices of a load, and whether each was written by the transaction that ended it. */
  const told = ({ runId }: Load) =>
    sql(
      ws,
      `select n.kind, n.user_id::text as person,
              exists (select 1 from ${AUDIT_LOG_SOURCE} a
                       where a.tenant_id = n.tenant_id and a.action = 'intake.run.end'
                         and a.object_id = $2 and a.at = n.created_at) as "atEnd"
         from tenant.notifications n where n.tenant_id = $1::uuid and n.subject->>'runId' = $2`,
      [runId],
    );

  it('ends one as `stalled` only when its import is over and every row is settled', async () => {
    const load = await inTheMiddle();
    await old(load);
    expect(await sweep()).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toMatchObject({ run: ['running', null], import: 'running' });

    expect(await inChange(ws, (tx) => cancelImport(tx, load.importId))).toBe(true);
    expect(await settleRun(db, contextOf('x', db, null).actor, load.runId)).toMatchObject({
      done: false,
    });
    expect(await sweep(), 'it comes back').toEqual({ again: { afterSeconds: 300 } });
    expect(await whatIsLeft(ws, load)).toEqual(WAITING);
    await oldEnd(ws, load.importId);
    expect(await told(load), 'before its end').toEqual([]);
    expect(await sweep()).toBeUndefined();
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('failed', 'stalled', 'cancelled'));
    // Once, in the commit that ended it.
    const notice = [{ kind: 'intake.failed', person: ws.members.admin.userId, atEnd: true }];
    expect(await told(load)).toEqual(notice);
    await sweep();
    await sweep(1);
    expect(await told(load)).toEqual(notice);
  });

  it('a turn that comes while the sweep waits ends the load as the sweep would', async () => {
    const load = await inTheMiddle();
    await old(load);
    await inChange(ws, (tx) => cancelImport(tx, load.importId));
    await sweep();
    await oldEnd(ws, load.importId);
    const work = vi.fn(async () => {});
    expect(await turn({ runId: load.runId }, false, work)).toBeUndefined();
    expect(work).not.toHaveBeenCalled();
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('failed', 'stalled', 'cancelled'));
  });

  it('a load that was ending keeps its code; one somebody cancelled is `cancelled`', async () => {
    for (const [cancelled, end] of [
      [false, ['failed', 'no_access']],
      [true, ['cancelled', null]],
    ] as const) {
      const load = await inTheMiddle();
      gone.add(ws.members.admin.userId);
      expect(await turn({ runId: load.runId })).toEqual(WAIT);
      gone.clear();
      if (cancelled) await cancel(load);
      await old(load);
      await oldEnd(ws, load.importId);
      await sweep();
      expect(await whatIsLeft(ws, load)).toEqual(settledAs(end[0], end[1], 'cancelled'));
    }
  });

  it('a load somebody cancels while the sweep settles it is not ended as `stalled`', async () => {
    const load = await inTheMiddle();
    await inChange(ws, (tx) => cancelImport(tx, load.importId));
    await oldEnd(ws, load.importId);
    await old(load);
    let cancelled = false;
    const read = db.read.bind(db);
    const spy = vi.spyOn(db, 'read').mockImplementation(async (fn) => {
      const [run] = await sql(
        ws,
        `select 1 from tenant.intake_runs
          where tenant_id = $1::uuid and id = $2::uuid and cursor ? $3`,
        [load.runId, ENDING],
      );
      if (run && !cancelled) {
        cancelled = true;
        await set(load, 'cancel_requested = true');
      }
      return read(fn);
    });
    try {
      await sweep();
    } finally {
      spy.mockRestore();
    }
    expect(cancelled).toBe(true);
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('running', null, 'cancelled'));
    await sweep();
    expect(await whatIsLeft(ws, load)).toEqual(settledAs('cancelled', null, 'cancelled'));
  });

  it('turns, sweeps and a cancel at once: every row is settled once, and the run ends once', async () => {
    for (let round = 0; round < 5; round += 1) {
      const load = await inTheMiddle();
      await inChange(ws, (tx) => cancelImport(tx, load.importId));
      await oldEnd(ws, load.importId);
      await old(load);
      const { runId } = load;
      const all = [
        ...[turn({ runId }), sweep(), turn({ importId: load.importId }), cancel(load), sweep()],
        turn({ runId }, true),
      ];
      const failed = (await Promise.allSettled(all)).filter(({ status }) => status === 'rejected');
      expect(failed).toEqual([]);
      // Whoever saw the run change meanwhile left it: the next turn or sweep ends it then.
      await turn({ runId });
      const { run, ...rest } = await whatIsLeft(ws, load);
      expect(rest).toEqual({ import: 'cancelled', rows: [W, R, R], links: ['i:1'] });
      expect([
        ['cancelled', null],
        ['failed', 'stalled'],
      ]).toContainEqual(run);
      const log = await logOf(ws, runId);
      expect(log.filter(({ name }) => name === 'intake.run.end')).toHaveLength(1);
      const settled = log.filter(({ name }) => name === 'intake.run.settle');
      const sum = (key: string) => settled.reduce((n, l) => n + Number(l.detail[key] ?? 0), 0);
      expect([sum('written'), sum('refused')]).toEqual([1, 2]);
    }
  }, 60_000);

  it('knows the job of a load', () => {
    expect(RUN_JOBS.load).toBe(LOAD_JOB);
  });
});
