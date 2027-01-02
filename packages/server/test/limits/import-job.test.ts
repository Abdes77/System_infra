// The job `records.import` and its sweep `records.import.sweep` (T06CS06, docs/design/part-06.md
// 2.11 and 4.2 "Jobs"; the K1 attack cases of 5.2). Imports are started through
// `records.importStart` and run by `runJobsUntilIdle()` (the worker's path) or, where a test needs
// to stand between two slices, by one direct call of the handler with a job context of its own.
// The slice is made small by an injected clock that moves one step at each look (`sliceMs` 4: four
// rows a run). Crashes and cut-off runs are injected here only, by a module mock of
// `recipientAccess` whose record store calls a hook after each write it made (the way
// test/workflows/exactly-once.test.ts injects them; no product file has a switch for it).
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { commitChange, getTenantDb, type Json, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, purgeTenant, withConn } from '@erp/db/testing';
import { type JobContext, jobByName, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { NotFoundError } from '@erp/records';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, vi } from 'vitest';
import { registerServerJobs } from '../../src/jobs/index.ts';
import {
  RECORDS_IMPORT_JOB,
  RECORDS_IMPORT_PAUSE_SECONDS,
  RECORDS_IMPORT_TOPIC,
  type RecordsImportOptions,
  registerRecordsImportJob,
  runImport,
} from '../../src/jobs/records-import.ts';
import {
  RECORDS_IMPORT_SWEEP_EVERY_SECONDS,
  RECORDS_IMPORT_SWEEP_JOB,
  sweepImports,
} from '../../src/jobs/records-import-sweep.ts';
import { BULK_BATCH_ROWS, SLICE_MS } from '../../src/limits/bulk.ts';
import { type QuotaUsageCache, quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { setRecordRoomLimits } from '../../src/limits/record-room.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { writeCommandRow } from '../../src/procedures/csv-import.ts';
import { seedTenant, testApp } from '../../src/testing.ts';
import { measureTenantUsage } from '../../src/usage-sweep.ts';
import { setLimits } from '../email/tenant-support.ts';
import { endTrial, removeOffers, startTrialWithout } from '../inbox/billing-support.ts';
import { casesEnded, it } from '../isolation/cases.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  PROBABILITY,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { unique } from '../request-path/support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** The hook the mocked importer's store calls after each of its writes, and the writes made. */
const hooks = vi.hoisted(() => ({
  writes: 0,
  afterWrite: null as null | ((writes: number) => void | Promise<void>),
  /** What the count of the workspace's records fails with. */
  countFails: null as null | Error,
}));

vi.mock('../../src/usage-sweep.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/usage-sweep.ts')>();
  const countRecords: typeof real.countRecords = async (...args) => {
    if (hooks.countFails) throw hooks.countFails;
    return real.countRecords(...args);
  };
  return { ...real, countRecords };
});

vi.mock('../../src/notifications/recipient.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/notifications/recipient.ts')>();
  const wrapped: typeof real.recipientAccess = async (...args) => {
    const found = await real.recipientAccess(...args);
    if (!found) return found;
    const store = new Proxy(found.store, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (prop !== 'create' && prop !== 'update') return value;
        return async (...a: unknown[]) => {
          const written = await (value as (...x: unknown[]) => Promise<unknown>).apply(target, a);
          hooks.writes += 1;
          await hooks.afterWrite?.(hooks.writes);
          return written;
        };
      },
    });
    return { ...found, store };
  };
  return { ...real, recipientAccess: wrapped };
});

/** A role of the tenant that reads, creates and updates deals, but never writes the probability. */
const READONLY_ROLE = '0190f300-0000-7000-8000-00000000c601';
const readonlyRole = {
  id: READONLY_ROLE,
  kind: 'role',
  key: 'x_import_ro',
  rev: 1,
  body: {
    name: { en: 'Import read-only' },
    grants: {},
    rules: {
      [DEAL]: {
        read: { allow: true },
        create: { allow: true },
        update: { allow: true },
        fields: { [PROBABILITY]: 'readonly' },
      },
    },
  },
} as ConfigObject;

/** A role of the tenant that reads and updates deals and never creates one. */
const UPDATE_ROLE = '0190f300-0000-7000-8000-00000000c605';
const updateRole = {
  id: UPDATE_ROLE,
  kind: 'role',
  key: 'x_import_update',
  rev: 1,
  body: {
    name: { en: 'Import updates' },
    grants: {},
    rules: { [DEAL]: { read: { allow: true }, update: { allow: true } } },
  },
} as ConfigObject;

/** A money field, a text field whose key is that of the money's second column, and who sees the text. */
const [FEE, FEE_CURRENCY, FEELESS_ROLE] = [
  '0190f300-0000-7000-8000-00000000c602',
  '0190f300-0000-7000-8000-00000000c603',
  '0190f300-0000-7000-8000-00000000c604',
];
const feeField = (id: string, key: string, type: string): ConfigObject =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: DEAL, name: { en: key }, order: 300, type },
  }) as ConfigObject;
const feelessRole = {
  id: FEELESS_ROLE,
  kind: 'role',
  key: 'x_import_feeless',
  rev: 1,
  body: {
    name: { en: 'Import without the fee' },
    grants: {},
    rules: { [DEAL]: { read: { allow: true }, fields: { [FEE]: 'hidden' } } },
  },
} as ConfigObject;

const actor = { userId: null, staffId: null, requestId: 'import-job-test' };
/** The options the job was registered with; each test sets what it needs. */
const opts: RecordsImportOptions = {};
let ws: Workspace;
let app: ReturnType<typeof testApp>;

beforeAll(async () => {
  ws = await crmWorkspace('standard', [
    readonlyRole,
    updateRole,
    feelessRole,
    feeField(FEE, 'x_fee', 'money'),
    feeField(FEE_CURRENCY, 'x_fee_currency', 'text'),
  ]);
  // The test plan `standard` has `records.csv` only after the platform seed ran on this database.
  await grantTenantFeature(ws.tenantId, 'records.csv');
  app = testApp({ usage: async () => {} });
  resetJobs();
  registerRecordsImportJob(opts);
  registerServerJobs();
  // The jobs the workspace's own set-up left due run here: else the first case that runs the tenant's
  // jobs does all of them inside its 5 s.
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
}, 120_000);

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (conn) => {
    await conn.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
    await conn.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
  });
  resetJobs();
}, 30_000);

// A case that ran out of time runs on: it would take the jobs of the next one, whose own run then
// finds none (`[]` for `['done']`).
afterEach(async () => {
  await casesEnded();
}, 60_000);

beforeEach(() => {
  for (const key of Object.keys(opts)) delete opts[key as keyof RecordsImportOptions];
  hooks.writes = 0;
  hooks.afterWrite = null;
});

/** A clock that moves one step each time it is read: with `sliceMs` 4 a run writes four rows. */
function smallSlices(): void {
  let t = 0;
  opts.clock = () => t++;
  opts.sliceMs = 4;
}

const call = (m: Member, path: string, input: unknown) =>
  answer<unknown>(app.as(m.session, ws.host).call(path, input));
const deals = (n: number, tag: string) =>
  `name,stage\r\n${Array.from({ length: n }, (_, i) => `${tag} ${i},lead\r\n`).join('')}`;

async function start(m: Member, csv: string, mode: 'create' | 'upsert' = 'create') {
  const res = await call(m, 'records.importStart', { typeId: DEAL, mode, csv });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { importId: string }).importId;
}

/** Gives the member exactly this role, as seen at once. */
async function roleOf(m: Member, roleId: string): Promise<void> {
  await setUserRoles(ws.db, actor, m.userId, [roleId]);
  // Role assignments are cached 30 s (permissions.md §7, R11) for a request and a job alike.
  resetLoaderCaches();
}

/** Reads the tenant's rows as the admin role, the tenant set. */
function onTenant<T>(
  tenantId: string,
  fn: (q: (t: string, p?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>,
) {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    try {
      return await fn((text, params) => c.query(text, params as unknown[]));
    } finally {
      await c.query('rollback');
    }
  });
}

interface State {
  status: string;
  next_row: number;
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
  chunks: number;
}
const stateOf = (importId: string, tenantId = ws.tenantId) =>
  onTenant(tenantId, async (q) => {
    const [row] = await q(
      `select status, next_row, created, updated, failed, errors,
              (select count(*)::int from tenant.import_chunks k
                where k.tenant_id = i.tenant_id and k.import_id = i.id) as chunks
         from tenant.imports i where tenant_id = $1::uuid and id = $2::uuid`,
      [tenantId, importId],
    );
    return (row ?? null) as State | null;
  });

/** The live deals whose name starts with `tag `. */
const dealsNamed = (tag: string) =>
  onTenant(ws.tenantId, async (q) => {
    const rows = await q(
      `select id::text as id, data from ${testRecordTable()}
        where type_id = $1::uuid and deleted_at is null and data->>$2 like $3`,
      [DEAL, NAME, `${tag} %`],
    );
    return rows as { id: string; data: Record<string, unknown> }[];
  });
const dealCount = async (tag: string) => (await dealsNamed(tag)).length;

/** Runs the tenant's jobs; answers the outcomes of the runs of `records.import`. */
async function runAll(): Promise<string[]> {
  const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  return ran.filter((r) => r.job === RECORDS_IMPORT_JOB).map((r) => r.outcome);
}

/** A job context of one direct run of the handler, outside the queue. */
function contextOf(
  payload: Json,
  signal: AbortSignal = new AbortController().signal,
  tenantId = ws.tenantId,
): JobContext {
  const db = getTenantDb(tenantId);
  const id = newId();
  return {
    job: RECORDS_IMPORT_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    event: { id, topic: RECORDS_IMPORT_TOPIC, payload, createdAt: new Date() },
    idempotencyKey: `${RECORDS_IMPORT_JOB}:${id}`,
    commit: (change) => commitChange(db, change),
  };
}

describe('records.import: registration', () => {
  it('the job on bulk for records.csv, the daily sweep, and the slice constants', async () => {
    expect(BULK_BATCH_ROWS).toBe(1000);
    expect(SLICE_MS).toBe(4000);
    expect(jobByName(RECORDS_IMPORT_JOB)).toMatchObject({ queue: 'bulk', feature: 'records.csv' });
    expect(jobByName(RECORDS_IMPORT_SWEEP_JOB)).toMatchObject({ queue: 'bulk', feature: 'core' });
    expect(
      registeredSchedules().find((s) => s.job.name === RECORDS_IMPORT_SWEEP_JOB),
    ).toMatchObject({ everySeconds: RECORDS_IMPORT_SWEEP_EVERY_SECONDS });
    expect(RECORDS_IMPORT_SWEEP_EVERY_SECONDS).toBe(86_400);
  });
});

describe('records.import: slices', () => {
  it('writes a file in several slices; each continuation runs (the event is not done before the last slice)', async () => {
    smallSlices();
    const id = await start(ws.members.admin, deals(10, 'Sliced'));
    expect(await stateOf(id)).toMatchObject({ status: 'queued', next_row: 0 });
    expect(await runAll()).toEqual(['again', 'again', 'done']);
    expect(await stateOf(id)).toMatchObject({
      status: 'done',
      next_row: 10,
      created: 10,
      updated: 0,
      failed: 0,
      chunks: 0,
    });
    expect(await dealCount('Sliced')).toBe(10);
  });

  it('one slice stops at the time and stores its place; the next run goes on from there', async () => {
    smallSlices();
    const id = await start(ws.members.admin, deals(6, 'Halves'));
    expect(await runImport(contextOf({ importId: id }), opts)).toEqual({
      again: { afterSeconds: 0 },
    });
    expect(await stateOf(id)).toMatchObject({ status: 'running', next_row: 4, created: 0 });
    expect(await dealCount('Halves')).toBe(4);
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(id)).toMatchObject({ status: 'done', next_row: 6, created: 6 });
    expect(await dealCount('Halves')).toBe(6);
    // Each row of the job in the audit log names the type, which says who may see its counts.
    const audited = await onTenant(ws.tenantId, (q) =>
      q(
        `select action, detail from tenant.audit_log where object_kind = 'import' and object_id = $1
         union all
         select action, detail from tenant.audit_log_v2
          where object_kind = 'import' and object_id = $1`,
        [id],
      ),
    );
    expect(new Set(audited.map((r) => r.action))).toEqual(
      new Set([
        'import.start',
        'records.import.run',
        'records.import.progress',
        'records.import.done',
      ]),
    );
    for (const { action, detail } of audited) {
      expect(detail, String(action)).toMatchObject({ importId: id, typeId: DEAL });
    }
  });

  it('upsert updates the readable records the ids name and counts them updated', async () => {
    const ids = [newId(), newId(), newId()];
    const first = `id,name,stage\r\n${ids.map((x, i) => `${x},Ups ${i},lead\r\n`).join('')}`;
    await start(ws.members.admin, first);
    expect(await runAll()).toEqual(['done']);
    const second =
      `id,name,stage\r\n${ids.map((x, i) => `${x},Ups ${i},won\r\n`).join('')}` +
      ',Ups new 1,lead\r\n,Ups new 2,lead\r\n';
    const id = await start(ws.members.admin, second, 'upsert');
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(id)).toMatchObject({ status: 'done', created: 2, updated: 3, failed: 0 });
    const rows = await dealsNamed('Ups');
    expect(rows).toHaveLength(5);
    expect(rows.filter((r) => ids.includes(r.id)).map((r) => r.data[STAGE])).toEqual([
      'won',
      'won',
      'won',
    ]);
  });

  it('a row the store refuses is reported as importCsv reports it, and the others are written', async () => {
    const file = (tag: string) => `name,stage\r\n${tag} 1,nostage\r\n${tag} 2,lead\r\n,lead\r\n`;
    const id = await start(ws.members.admin, file('Bad'));
    expect(await runAll()).toEqual(['done']);
    const state = await stateOf(id);
    const inline = await call(ws.members.admin, 'records.importCsv', {
      typeId: DEAL,
      mode: 'create',
      dryRun: false,
      csv: file('Badinline'),
    });
    const report = inline.data as { created: number; failed: number; errors: unknown[] };
    expect(state).toMatchObject({ status: 'done', created: report.created, failed: report.failed });
    expect(state?.errors).toEqual(report.errors);
    expect(await dealCount('Bad')).toBe(report.created);
  });
});

describe("records.import: the importer's present rights", () => {
  it('an importer without the right to create deals now writes nothing, and the import fails without chunks', async () => {
    await roleOf(ws.mover, ROLE_IDS.admin);
    const id = await start(ws.mover, deals(3, 'Norights'));
    await roleOf(ws.mover, ROLE_IDS.viewer);
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(id)).toMatchObject({
      status: 'failed',
      failed: 1,
      errors: [{ row: 1, field: null, message: 'forbidden' }],
      chunks: 0,
    });
    expect(await dealCount('Norights')).toBe(0);
    // As `importCsv` refuses the same file of the same member.
    const inline = await call(ws.mover, 'records.importCsv', {
      typeId: DEAL,
      mode: 'create',
      dryRun: false,
      csv: deals(3, 'Norights'),
    });
    expect(inline.status).toBe(403);
  });

  it('a column hidden from the importer now is refused as importCsv refuses it, and nothing is written', async () => {
    await roleOf(ws.mover, ROLE_IDS.admin);
    const csv = 'name,stage,amount\r\nHid 1,lead,5\r\nHid 2,lead,7\r\n';
    const id = await start(ws.mover, csv);
    await roleOf(ws.mover, LIMITED_ROLE);
    expect(await runAll()).toEqual(['done']);
    const inline = await call(ws.mover, 'records.importCsv', {
      typeId: DEAL,
      mode: 'create',
      dryRun: false,
      csv,
    });
    const report = inline.data as { failed: number; errors: unknown[] };
    expect(report.errors).toEqual([{ row: 1, field: 'amount', message: 'unknown_column' }]);
    expect(await stateOf(id)).toMatchObject({ status: 'failed', failed: 1, chunks: 0 });
    expect((await stateOf(id))?.errors).toEqual(report.errors);
    expect(await dealCount('Hid')).toBe(0);
  });

  it('a field hidden from the importer since is not named by importStatus, whatever named it', async () => {
    await roleOf(ws.mover, ROLE_IDS.admin);
    const id = await start(ws.mover, 'name,stage,amount\r\nCut 1,lead,abc\r\n,lead,\r\n');
    expect(await runAll()).toEqual(['done']);
    const [amount, name] = [
      { row: 2, field: 'amount' },
      { row: 3, field: 'name' },
    ];
    const errorsNow = async () => {
      const res = await call(ws.mover, 'records.importStatus', { importId: id });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return (res.data as State).errors;
    };
    expect(await errorsNow()).toMatchObject([amount, name]);
    const [first, second] = await errorsNow();
    const named = (...fields: (string | null)[]) =>
      fields.map((field) => ({ row: 4, field, message: 'x' }));
    const store = (errors: unknown[]) =>
      withConn('admin', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
        await c.query('update tenant.imports set errors = $2::jsonb where id = $1::uuid', [
          id,
          JSON.stringify(errors),
        ]);
        await c.query('commit');
      });
    // The other ways a stored row error names a field: its id, a path into it, its second column.
    const others = named(AMOUNT, `${AMOUNT}.value`, 'amount_currency', null);
    await store([first, second, ...others]);
    await roleOf(ws.mover, LIMITED_ROLE);
    expect(await errorsNow()).toEqual([
      { ...first, field: null },
      second,
      ...named(null, null, null, null),
    ]);
    // The importer who sees the field again reads its name again: nothing stored was changed.
    await roleOf(ws.mover, ROLE_IDS.admin);
    expect((await errorsNow())[0]).toEqual(first);

    // A name of no field today may be one that was hidden from the importer and is deleted since.
    await store([second, ...named('x_gone', newId(), 'x_gone_currency', 'id')]);
    expect(await errorsNow()).toEqual([second, ...named(null, null, null, 'id')]);

    // A field the importer sees keeps its name, also where a hidden one's column is called the same.
    await store(named('x_fee', FEE, 'x_fee_currency', FEE_CURRENCY));
    await roleOf(ws.mover, FEELESS_ROLE);
    expect(await errorsNow()).toEqual(named(null, null, 'x_fee_currency', FEE_CURRENCY));
  });

  it('a read-only column is handled as importCsv handles it', async () => {
    await roleOf(ws.mover, READONLY_ROLE);
    const id = await start(ws.mover, 'name,stage,probability\r\nRojob 1,lead,40\r\n');
    expect(await runAll()).toEqual(['done']);
    const inline = await call(ws.mover, 'records.importCsv', {
      typeId: DEAL,
      mode: 'create',
      dryRun: false,
      csv: 'name,stage,probability\r\nRoinline 1,lead,40\r\n',
    });
    expect(inline.status).toBe(200);
    const report = inline.data as { created: number; failed: number; errors: unknown[] };
    const state = await stateOf(id);
    expect(state).toMatchObject({ status: 'done', created: report.created, failed: report.failed });
    expect(state?.errors).toEqual(report.errors);
    const [job] = await dealsNamed('Rojob');
    const [request] = await dealsNamed('Roinline');
    expect(job?.data[PROBABILITY]).toEqual(request?.data[PROBABILITY]);
  });

  it('the billing stage restricted or shut pauses it with nothing written; it goes on after', async () => {
    const id = await start(ws.members.admin, deals(3, 'Paused'));
    for (const stage of ['restricted', 'shut'] as const) {
      opts.stageOf = async () => stage;
      expect(await runImport(contextOf({ importId: id }), opts)).toEqual({
        again: { afterSeconds: RECORDS_IMPORT_PAUSE_SECONDS },
      });
      expect(await stateOf(id)).toMatchObject({ status: 'queued', next_row: 0, chunks: 1 });
      expect(await dealCount('Paused')).toBe(0);
    }
    // The default reads the platform's stage of the tenant, which is `ok`.
    expect((await platformApi().billing_stage(ws.tenantId)).stage).toBe('ok');
    delete opts.stageOf;
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(id)).toMatchObject({ status: 'done', created: 3 });
  });

  it('a cancel between two slices stops it; a cancel during a slice is not overwritten', async () => {
    smallSlices();
    const id = await start(ws.members.admin, deals(10, 'Cancel'));
    await runImport(contextOf({ importId: id }), opts);
    expect(await dealCount('Cancel')).toBe(4);
    const cancelled = await call(ws.members.admin, 'records.importCancel', { importId: id });
    expect(cancelled.data).toEqual({ status: 'cancelled' });
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(id)).toMatchObject({ status: 'cancelled', next_row: 4, chunks: 0 });
    expect(await dealCount('Cancel')).toBe(4);

    // Cancelled while the first slice writes: the slice's progress is not stored over it.
    smallSlices();
    const during = await start(ws.members.admin, deals(6, 'Midcancel'));
    hooks.writes = 0;
    hooks.afterWrite = async (n) => {
      if (n === 2) await call(ws.members.admin, 'records.importCancel', { importId: during });
    };
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(during)).toMatchObject({ status: 'cancelled', next_row: 0, chunks: 0 });
    expect(await dealCount('Midcancel')).toBe(4);
  });
});

describe('records.import: the quota records.count', () => {
  /** The live records of the workspace, of every type, as `limits.measure` counts them. */
  const live = async () => (await measureTenantUsage(ws.tenantId)).records;
  let before: QuotaUsageCache | undefined;
  /** Room for `room` records more, in `enforce` unless told; the starts see the same measured use. */
  async function roomFor(room: number, enforce: 0 | 1 = 1): Promise<number> {
    const limit = (await live()) + room;
    await setLimits(ws.tenantId, { 'records.count': limit, 'limits.enforce': enforce });
    freshApp();
    before = setQuotaUsage(quotaUsageCache());
    return limit;
  }
  afterEach(async () => {
    await setLimits(ws.tenantId, { 'records.count': null, 'limits.enforce': null });
    freshApp();
    if (before) setQuotaUsage(before);
    before = undefined;
  });
  /** Its requests read the limits as they are now: the state of a workspace is cached 30 s per app. */
  const freshApp = () => {
    app = testApp({ usage: async () => {} });
    // So does the job.
    setRecordRoomLimits(null);
  };
  const reasonAt = (row: number) => ({ row, field: null, message: 'quota_exceeded' });

  it('imports started together end at the limit: what fits is taken, the rest is left with the reason', async () => {
    const limit = await roomFor(10);
    const admin = ws.members.admin;
    // Each fits alone, and nothing is written yet, so each may start.
    const ids: string[] = [];
    for (const tag of ['Quota A', 'Quota B', 'Quota C'])
      ids.push(await start(admin, deals(7, tag)));
    expect(await runAll()).toEqual(['done', 'done', 'done']);
    expect(await live()).toBe(limit);
    const states = await Promise.all(ids.map((id) => stateOf(id)));
    expect(states.filter((s) => s?.status === 'done')).toMatchObject([{ next_row: 7, created: 7 }]);
    const failed = states.filter((s) => s?.status === 'failed');
    expect(failed.map((s) => s?.created).sort()).toEqual([0, 3]);
    for (const s of failed) {
      expect(s).toMatchObject({
        // Everything before its place was taken, nothing after it.
        next_row: s?.created,
        updated: 0,
        failed: 0,
        errors: [reasonAt(Number(s?.created) + 2)],
        chunks: 0,
      });
    }
    // The importer reads the same.
    const partly = ids[states.findIndex((s) => s?.created === 3)];
    const told = await call(admin, 'records.importStatus', { importId: partly });
    expect(told.data).toMatchObject({ status: 'failed', rows: 7, done: 3, created: 3, failed: 0 });
  }, 30_000);

  it('asks again at every slice: room that others took meanwhile ends it in the middle', async () => {
    smallSlices();
    await roomFor(10);
    const id = await start(ws.members.admin, deals(10, 'Quota S'));
    expect(await runImport(contextOf({ importId: id }), opts)).toEqual({
      again: { afterSeconds: 0 },
    });
    expect(await dealCount('Quota S')).toBe(4);
    for (let i = 0; i < 4; i += 1) {
      const values = {
        [NAME]: `Quota other ${i}`,
        [STAGE]: 'lead',
        [AMOUNT]: { amount: 100, currency: 'EUR' },
      };
      const made = await call(ws.members.sales, 'records.create', { typeId: DEAL, values });
      expect(made.status, JSON.stringify(made.data)).toBe(200);
    }
    expect((await runAll()).at(-1)).toBe('done');
    expect(await dealCount('Quota S')).toBe(6);
    expect(await stateOf(id)).toMatchObject({
      status: 'failed',
      next_row: 6,
      created: 6,
      errors: [reasonAt(8)],
      chunks: 0,
    });
  }, 30_000);

  it('a full workspace: rows that change a record go on, a faulty row takes no room, the first new one ends it', async () => {
    const admin = ws.members.admin;
    const seed = await start(admin, deals(2, 'Quota U'));
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(seed)).toMatchObject({ status: 'done' });
    const ids = (await dealsNamed('Quota U')).map((d) => d.id);
    await roomFor(2);
    const file = [
      'id,name,stage',
      `${ids[0]},Quota U first,lead`,
      ',Quota N 0,no-such-stage',
      ',Quota N 1,lead',
      ',Quota N 2,lead',
      `${ids[1]},Quota U second,lead`,
      ',Quota N 3,lead',
      `${ids[1]},Quota U third,lead`,
    ].join('\r\n');
    // Its start sees the use of before: two rows more than there is room for would be refused there.
    await setLimits(ws.tenantId, { 'limits.enforce': 0 });
    freshApp();
    const id = await start(admin, `${file}\r\n`, 'upsert');
    await setLimits(ws.tenantId, { 'limits.enforce': 1 });
    freshApp();
    expect(await runAll()).toEqual(['done']);
    const state = await stateOf(id);
    expect(state).toMatchObject({
      status: 'failed',
      next_row: 5,
      created: 2,
      updated: 2,
      failed: 1,
    });
    expect(state?.errors[0]).toEqual(reasonAt(7));
    expect(state?.errors[1]).toMatchObject({ row: 3 });
    expect((await dealsNamed('Quota U')).map((d) => d.data[NAME]).sort()).toEqual([
      'Quota U first',
      'Quota U second',
    ]);
    expect(await dealCount('Quota N')).toBe(2);
  }, 30_000);

  it('a row with the version of a record that is gone is refused by itself, also in a full workspace', async () => {
    const admin = ws.members.admin;
    await start(admin, deals(1, 'Quota V'));
    await runAll();
    const [held] = await dealsNamed('Quota V');
    await roomFor(2);
    const rows = [`${newId()},Quota gone,lead`, `${held?.id},Quota V changed,lead`];
    const id = await start(admin, `id,name,stage\r\n${rows.join('\r\n')}\r\n`, 'upsert');
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(
        `update tenant.import_chunks
            set lines = (select jsonb_agg(l || '{"version": 1}'::jsonb order by n)
                           from jsonb_array_elements(lines) with ordinality as e(l, n))
          where tenant_id = $1::uuid and import_id = $2::uuid`,
        [ws.tenantId, id],
      );
      await c.query('commit');
    });
    await setLimits(ws.tenantId, { 'records.count': await live() });
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(id)).toMatchObject({
      status: 'done',
      updated: 1,
      failed: 1,
      errors: [{ row: 2, message: 'not_found' }],
    });
  }, 30_000);

  it('a run that was cut off: a refused row before rows that are written keeps its own reason', async () => {
    await roomFor(4);
    const csv = 'name,stage\r\nQuota K 0,lead\r\n,lead\r\nQuota K 1,lead\r\nQuota K 2,lead\r\n';
    const id = await start(ws.members.admin, csv);
    hooks.afterWrite = (writes) => {
      if (writes === 3) throw new Error('cut off');
    };
    await expect(runImport(contextOf({ importId: id }), opts)).rejects.toThrow('cut off');
    hooks.afterWrite = null;
    await setLimits(ws.tenantId, { 'records.count': await live() });
    setRecordRoomLimits(null);
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(id)).toMatchObject({ status: 'done', next_row: 4, created: 3, failed: 1 });
    expect((await stateOf(id))?.errors[0]?.message).not.toBe('quota_exceeded');
  }, 30_000);

  it('a run that was cut off: a refused row that would be taken now is left out alone in a full workspace', async () => {
    await roomFor(4);
    const csv = 'name,stage\r\nQuota L 0,lead\r\n,lead\r\nQuota L 1,lead\r\nQuota L 2,lead\r\n';
    const id = await start(ws.members.admin, csv);
    hooks.afterWrite = (writes) => {
      if (writes === 3) throw new Error('cut off');
    };
    await expect(runImport(contextOf({ importId: id }), opts)).rejects.toThrow('cut off');
    hooks.afterWrite = null;
    // What the store refused before it takes now, as after a field stopped being required.
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await c.query(
        `update tenant.import_chunks set lines = jsonb_set(lines, '{1,cells,0}', '"Quota L late"')
          where tenant_id = $1::uuid and import_id = $2::uuid`,
        [ws.tenantId, id],
      );
      await c.query('commit');
    });
    const full = await live();
    await setLimits(ws.tenantId, { 'records.count': full });
    setRecordRoomLimits(null);
    expect(await runAll()).toEqual(['done']);
    expect(await live()).toBe(full);
    expect(await dealCount('Quota L')).toBe(3);
    expect(await stateOf(id)).toMatchObject({
      status: 'done',
      next_row: 4,
      created: 3,
      failed: 1,
      errors: [reasonAt(3)],
    });
  }, 30_000);

  it('an importer who may not create is told so, not that the workspace is full', async () => {
    await roomFor(1);
    const sales = ws.members.sales;
    const id = await start(sales, `id,name,stage\r\n${newId()},Quota none,lead\r\n`, 'upsert');
    await roleOf(sales, UPDATE_ROLE);
    try {
      await setLimits(ws.tenantId, { 'records.count': await live() });
      expect(await runAll()).toEqual(['done']);
    } finally {
      await roleOf(sales, ROLE_IDS.sales);
    }
    expect(await stateOf(id)).toMatchObject({
      status: 'done',
      created: 0,
      failed: 1,
      errors: [{ row: 2, message: 'forbidden' }],
    });
  }, 30_000);

  it('a trial has the limit of its offer', async () => {
    await roomFor(100);
    const id = await start(ws.members.admin, deals(5, 'Quota T'));
    await startTrialWithout(ws.tenantId, [], { 'records.count': (await live()) + 2 });
    try {
      expect(await runAll()).toEqual(['done']);
    } finally {
      await endTrial(ws.tenantId);
      await removeOffers();
    }
    expect(await stateOf(id)).toMatchObject({
      status: 'failed',
      created: 2,
      errors: [reasonAt(4)],
    });
  }, 30_000);

  it('the time before the first row is not the slice’s, and a count that takes too long gives way to the use measured last', async () => {
    await roomFor(6);
    const id = await start(ws.members.admin, deals(6, 'Quota C2'));
    let at = 0;
    opts.clock = () => at;
    opts.sliceMs = 4;
    opts.stageOf = async () => {
      at += 1000;
      return 'ok';
    };
    hooks.countFails = Object.assign(new Error('canceling statement'), { code: '57014' });
    try {
      expect(await runAll()).toEqual(['done']);
    } finally {
      hooks.countFails = null;
    }
    expect(await stateOf(id)).toMatchObject({ status: 'done', created: 6 });
  }, 30_000);

  it('limits that only observe, and a workspace without the limit, take every row', async () => {
    await roomFor(1, 0);
    const observed = await start(ws.members.admin, deals(3, 'Quota O'));
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(observed)).toMatchObject({ status: 'done', created: 3 });
    await setLimits(ws.tenantId, { 'records.count': null, 'limits.enforce': 1 });
    freshApp();
    const free = await start(ws.members.admin, deals(3, 'Quota F'));
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(free)).toMatchObject({ status: 'done', created: 3 });
  }, 30_000);
});

describe('records.import: every row once', () => {
  // A run that stood still past its job's expiry: the queue gives the job to another worker, which
  // writes on; then the first run wakes and finds the import ahead of it (review G, G7).
  for (const [tag, sliceMs] of [
    ['at a progress commit', 4],
    ['at the commit that ends the import', 100],
  ] as const) {
    it(`a run overtaken by another one leaves the event open, and the import ends: ${tag}`, async () => {
      smallSlices();
      // Both runs read the bad second row; only the run whose progress counts may count it.
      const rows = deals(12, `Overtaken ${sliceMs}`).split('\r\n');
      rows[2] = `Overtaken ${sliceMs} bad,no_such_stage`;
      const id = await start(ws.members.admin, rows.join('\r\n'));
      // The queue's own run of the job sleeps after its first write; the run that took over writes
      // one slice of four rows.
      let slept = false;
      hooks.afterWrite = async () => {
        if (slept) return;
        slept = true;
        let t = 0;
        const other = { ...opts, clock: () => t++, sliceMs: 4 };
        expect(await runImport(contextOf({ importId: id }), other), tag).toEqual({
          again: { afterSeconds: 0 },
        });
        opts.sliceMs = sliceMs;
      };
      const outcomes = await runAll();
      expect(outcomes[0]).toBe('again');
      expect(outcomes.at(-1)).toBe('done');
      expect(outcomes.length).toBeLessThan(6);
      expect(await stateOf(id)).toMatchObject({
        status: 'done',
        next_row: 12,
        created: 11,
        failed: 1,
        chunks: 0,
      });
      expect(await dealCount(`Overtaken ${sliceMs}`)).toBe(11);
    });
  }

  it('a crash between rows and the progress commit writes every row once on the next run and counts it once', async () => {
    let crashed = 0;
    hooks.afterWrite = (n) => {
      if (n === 3 && crashed === 0) {
        crashed += 1;
        throw Object.assign(new Error('injected crash'), { code: 'E_IMPORT_CRASH' });
      }
    };
    const id = await start(ws.members.admin, deals(8, 'Crash'));
    const outcomes = await runAll();
    expect(outcomes[0]).toBe('failed');
    expect(outcomes.at(-1)).toBe('done');
    expect(crashed).toBe(1);
    // Three rows before the crash, five after it: none written again.
    expect(hooks.writes).toBe(8);
    expect(await dealCount('Crash')).toBe(8);
    expect(await stateOf(id)).toMatchObject({ status: 'done', created: 8, failed: 0, chunks: 0 });
  });

  it('a crash in a later slice: the rows of every slice once, counted once', async () => {
    smallSlices();
    let crashed = 0;
    hooks.afterWrite = (n) => {
      if (n === 6 && crashed === 0) {
        crashed += 1;
        throw new Error('injected crash');
      }
    };
    const id = await start(ws.members.admin, deals(10, 'Latecrash'));
    const outcomes = await runAll();
    expect(outcomes).toContain('failed');
    expect(outcomes.at(-1)).toBe('done');
    expect(hooks.writes).toBe(10);
    expect(await dealCount('Latecrash')).toBe(10);
    expect(await stateOf(id)).toMatchObject({ status: 'done', created: 10, failed: 0 });
  });

  it('an aborted signal stops the slice; the next run writes the rest once', async () => {
    const id = await start(ws.members.admin, deals(6, 'Abort'));
    const controller = new AbortController();
    hooks.afterWrite = (n) => {
      if (n === 2) controller.abort();
    };
    expect(await runImport(contextOf({ importId: id }, controller.signal), opts)).toEqual({
      again: { afterSeconds: 0 },
    });
    expect(await dealCount('Abort')).toBe(2);
    expect(await stateOf(id)).toMatchObject({ status: 'running', next_row: 0 });
    hooks.afterWrite = null;
    expect(await runAll()).toEqual(['done']);
    expect(hooks.writes).toBe(6);
    expect(await dealCount('Abort')).toBe(6);
    expect(await stateOf(id)).toMatchObject({ status: 'done', created: 6 });

    // Cut off before it began: nothing is read further and nothing written.
    const cut = new AbortController();
    cut.abort();
    const other = await start(ws.members.admin, deals(1, 'Precut'));
    expect(await runImport(contextOf({ importId: other }, cut.signal), opts)).toEqual({
      again: { afterSeconds: 0 },
    });
    expect(await dealCount('Precut')).toBe(0);
    expect(await runAll()).toEqual(['done']);
  });

  it('key_reused and a NOT_FOUND on a replayed command id are written, never failed', async () => {
    const importer = await recipientAccess(ws.db, ws.tenantId, ws.members.admin.userId, 'kr-test');
    if (!importer) throw new Error('the admin has no access');
    const type = importer.access.schema.types.find((t) => t.id === DEAL);
    if (!type) throw new Error('no deal type');
    const claimed = async (commandId: string) =>
      (
        await onTenant(ws.tenantId, (q) =>
          q('select 1 from tenant.command_log where tenant_id = $1::uuid and command_id = $2', [
            ws.tenantId,
            commandId,
          ]),
        )
      ).length > 0;

    // An upsert row first created, then seen as an existing record (as after a crash).
    const recordId = newId();
    const upsertCommand = newId();
    const row = { id: recordId, values: { [NAME]: 'Reused 1', [STAGE]: 'lead' } };
    expect(await writeCommandRow(importer.store, type, 'upsert', row, upsertCommand, claimed)).toBe(
      'created',
    );
    expect(await writeCommandRow(importer.store, type, 'upsert', row, upsertCommand, claimed)).toBe(
      'written',
    );
    expect(await dealCount('Reused')).toBe(1);

    // A created record the importer cannot read now: the replay answers NOT_FOUND.
    const command = newId();
    const plain = { id: undefined, values: { [NAME]: 'Gone 1', [STAGE]: 'lead' } };
    expect(await writeCommandRow(importer.store, type, 'create', plain, command, claimed)).toBe(
      'created',
    );
    const [gone] = await dealsNamed('Gone');
    if (!gone) throw new Error('the record was not created');
    await importer.store.remove(DEAL, gone.id, { expectedVersion: 1 });
    expect(await writeCommandRow(importer.store, type, 'create', plain, command, claimed)).toBe(
      'written',
    );
    // A NOT_FOUND whose command id is not in the log stays a refusal.
    await expect(
      writeCommandRow(importer.store, type, 'create', plain, command, async () => false),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(await dealCount('Gone')).toBe(0);
  });

  it('an unknown import id, or none, ends the job', async () => {
    expect(await runImport(contextOf({ importId: newId() }), opts)).toBeUndefined();
    expect(await runImport(contextOf({}), opts)).toBeUndefined();
    expect(await runImport(contextOf({ importId: 'not-an-id' }), opts)).toBeUndefined();
  });
});

describe('records.import: the importer removed', () => {
  it('a member removed mid-import ends it failed, with its chunks deleted', async () => {
    const leaving = ws.members.sales;
    await roleOf(leaving, ROLE_IDS.admin);
    smallSlices();
    const id = await start(leaving, deals(10, 'Leaver'));
    await runImport(contextOf({ importId: id }), opts);
    expect(await dealCount('Leaver')).toBe(4);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        ws.tenantId,
        leaving.userId,
      ]),
    );
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(id)).toMatchObject({
      status: 'failed',
      next_row: 4,
      chunks: 0,
      errors: [{ row: 0, field: null, message: 'no_access' }],
    });
    expect(await dealCount('Leaver')).toBe(4);
  });
});

describe('records.import.sweep', () => {
  const DAY = 86_400_000;
  type Seed = { status: string; createdDays: number; finishedDays: number | null };
  const SEEDS: Record<string, Seed> = {
    stale: { status: 'queued', createdDays: 8, finishedDays: null },
    oldDone: { status: 'done', createdDays: 9, finishedDays: 8 },
    ancient: { status: 'done', createdDays: 40, finishedDays: 31 },
    fresh: { status: 'running', createdDays: 1, finishedDays: null },
  };

  /** The four imports of `SEEDS` in the tenant, each with one chunk; answers their ids. */
  async function seedImports(tenantId: string, now: Date): Promise<Record<string, string>> {
    const ids: Record<string, string> = {};
    await withConn('migrator', 'tenant', async (c) => {
      await c.query('select set_config($1, $2, false)', ['app.tenant_id', tenantId]);
      for (const [name, seed] of Object.entries(SEEDS)) {
        const id = newId();
        ids[name] = id;
        const at = (days: number | null) =>
          days === null ? null : new Date(now.getTime() - days * DAY).toISOString();
        await c.query(
          `insert into tenant.imports (tenant_id, id, type_id, mode, status, header, rows,
                                       created_by, created_at, finished_at)
           values ($1::uuid, $2::uuid, $3::uuid, 'create', $4, '["name"]'::jsonb, 1, $5::uuid,
                   $6::timestamptz, $7::timestamptz)`,
          [tenantId, id, DEAL, seed.status, newId(), at(seed.createdDays), at(seed.finishedDays)],
        );
        await c.query(
          `insert into tenant.import_chunks (tenant_id, import_id, seq, first_row, lines)
           values ($1::uuid, $2::uuid, 0, 0, $3::jsonb)`,
          [tenantId, id, JSON.stringify([{ commandId: newId(), cells: [`${name} cell`] }])],
        );
      }
    });
    return ids;
  }

  it('fails a stale import, deletes the chunks of imports older than 7 days and imports finished 30 days ago, in its own tenant only', async () => {
    const now = new Date();
    const other = await seedTenant({
      subdomain: unique('imsw'),
      plan: 'standard',
      users: [`${unique('o')}@imsw.test`],
    });
    try {
      const mine = await seedImports(ws.tenantId, now);
      const theirs = await seedImports(other.tenantId, now);
      const ctx = { ...contextOf({}), job: RECORDS_IMPORT_SWEEP_JOB };
      delete ctx.event;
      expect(await sweepImports(ctx, { now: () => now })).toEqual({
        expired: 1,
        emptied: 3,
        deleted: 1,
      });
      expect(await stateOf(mine.stale as string)).toMatchObject({ status: 'failed', chunks: 0 });
      expect((await stateOf(mine.stale as string))?.errors).toEqual([
        { row: 0, field: null, message: 'expired' },
      ]);
      expect(await stateOf(mine.oldDone as string)).toMatchObject({ status: 'done', chunks: 0 });
      expect(await stateOf(mine.ancient as string)).toBeNull();
      expect(await stateOf(mine.fresh as string)).toMatchObject({ status: 'running', chunks: 1 });
      const leftover = await onTenant(ws.tenantId, (q) =>
        q('select 1 from tenant.import_chunks where tenant_id = $1::uuid and import_id = $2', [
          ws.tenantId,
          mine.ancient,
        ]),
      );
      expect(leftover).toEqual([]);
      // The other tenant's imports are untouched.
      for (const [name, seed] of Object.entries(SEEDS)) {
        expect(await stateOf(theirs[name] as string, other.tenantId)).toMatchObject({
          status: seed.status,
          chunks: 1,
        });
      }
      // A second sweep finds nothing to do.
      expect(await sweepImports(ctx, { now: () => now })).toEqual({
        expired: 0,
        emptied: 0,
        deleted: 0,
      });
    } finally {
      await purgeTenant(other.tenantId);
    }
  });
});
