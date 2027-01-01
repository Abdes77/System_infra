// Matching by a field, and the start of an import as a function (T09FS06, docs/design/part-09.md
// 2.43 and 2.44): `prepareImport`, `writeImport` and `cancelImport` of `../../src/imports/start.ts`,
// `matchFieldOf`, and the job `records.import` with a match field. Imports are written in a
// `commitChange` as server code would and run by `runJobsUntilIdle()`. The tenant has a type of its
// own with a flagged field of each kind; each case plants match values of its own. Crashes are
// injected here only, by a module mock of `recipientAccess` whose store calls a hook after each
// write (as in test/limits/import-job.test.ts).
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { commitChange, ForbiddenError, getTenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { grantTenantFeature, withConn } from '@erp/db/testing';
import { type JobContext, jobEvent } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import {
  ensureRecordIndexFields,
  fillRecordIndex,
  NotFoundError,
  type RecordStore,
  resetGuardLimits,
  setGuardLimits,
} from '@erp/records';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cancelImport,
  type ImportRequest,
  prepareImport,
  writeImport,
} from '../../src/imports/start.ts';
import {
  RECORDS_IMPORT_JOB,
  RECORDS_IMPORT_PAUSE_SECONDS,
  RECORDS_IMPORT_TOPIC,
  registerRecordsImportJob,
  runImport,
} from '../../src/jobs/records-import.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { csvLine } from '../../src/procedures/csv.ts';
import {
  IMPORT_MAX_ERRORS,
  matchFieldOf,
  policyOf,
  readHeader,
} from '../../src/procedures/csv-import.ts';
import { testApp } from '../../src/testing.ts';
import { measureTenantUsage } from '../../src/usage-sweep.ts';
import { setLimits } from '../email/tenant-support.ts';
import { answer, crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';

/** The hook the mocked importer's store calls after each of its writes, and the writes made. */
const hooks = vi.hoisted(() => ({
  writes: 0,
  afterWrite: null as null | ((writes: number) => void | Promise<void>),
}));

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

// ---------- the tenant's own types and roles ----------

vi.setConfig({ testTimeout: 60_000 });

const THING = newId();
/** A type with many rows written by plain SQL, whose index never fills. */
const BULKY = newId();
const F = {
  code: newId(),
  num: newId(),
  day: newId(),
  mail: newId(),
  tel: newId(),
  at: newId(),
  ref: newId(),
  loose: newId(),
  note: newId(),
  flag: newId(),
  cash: newId(),
  serial: newId(),
  size: newId(),
  picks: newId(),
  due: newId(),
  seen: newId(),
};
const BULKY_CODE = newId();
const BULKY_TEXT = newId();
const UNKNOWN = newId();

const typeObject = (id: string, key: string, labelFieldId: string) =>
  ({
    id,
    kind: 'record_type',
    key,
    rev: 1,
    body: { name: { en: key }, pluralName: { en: key }, storage: 'json', labelFieldId },
  }) as ConfigObject;
let order = 0;
const fieldObject = (id: string, typeId: string, key: string, body: Record<string, unknown>) => {
  order += 1;
  return {
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, name: { en: key }, order, ...body },
  } as ConfigObject;
};
const yes = { allow: true };
const R = {
  full: newId(),
  hidden: newId(),
  readonly: newId(),
  own: newId(),
  blind: newId(),
  viewer: newId(),
};
const role = (id: string, key: string, rule: Record<string, unknown>, more = {}) =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules: { [THING]: rule, ...more } },
  }) as ConfigObject;
const write = { create: yes, update: yes };
const ownOnly = {
  allow: true,
  when: { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } },
};
const indexed = { indexed: true };
const objects: ConfigObject[] = [
  typeObject(THING, 'x_thing', F.code),
  fieldObject(F.code, THING, 'x_code', { type: 'text', ...indexed }),
  fieldObject(F.num, THING, 'x_num', { type: 'number', ...indexed }),
  fieldObject(F.day, THING, 'x_day', { type: 'date', ...indexed }),
  fieldObject(F.mail, THING, 'x_mail', { type: 'email', ...indexed }),
  fieldObject(F.tel, THING, 'x_tel', { type: 'phone', ...indexed }),
  fieldObject(F.at, THING, 'x_at', { type: 'dateTime', ...indexed }),
  fieldObject(F.ref, THING, 'x_ref', { type: 'reference', targetTypeId: THING, ...indexed }),
  fieldObject(F.loose, THING, 'x_loose', { type: 'text' }),
  fieldObject(F.note, THING, 'x_note', { type: 'longText' }),
  fieldObject(F.flag, THING, 'x_flag', { type: 'boolean' }),
  fieldObject(F.cash, THING, 'x_cash', { type: 'money' }),
  fieldObject(F.serial, THING, 'x_serial', { type: 'text', autoNumber: { prefix: 'S-' } }),
  fieldObject(F.size, THING, 'x_size', { type: 'number', computed: { formula: 'LEN(x_code)' } }),
  fieldObject(F.picks, THING, 'x_picks', {
    type: 'multiChoice',
    options: [
      { id: 'one', label: { en: 'One' } },
      { id: 'two', label: { en: 'Two' } },
    ],
  }),
  fieldObject(F.due, THING, 'x_due', { type: 'date' }),
  fieldObject(F.seen, THING, 'x_seen', { type: 'dateTime' }),
  typeObject(BULKY, 'x_bulky', BULKY_CODE),
  fieldObject(BULKY_CODE, BULKY, 'x_code', { type: 'text', ...indexed }),
  fieldObject(BULKY_TEXT, BULKY, 'x_text', { type: 'longText' }),
  role(R.full, 'x_full', { read: yes, ...write }, { [BULKY]: { read: yes, ...write } }),
  role(R.hidden, 'x_hidden', { read: yes, ...write, fields: { [F.code]: 'hidden' } }),
  role(R.readonly, 'x_readonly', {
    read: yes,
    ...write,
    fields: { [F.code]: 'readonly', [F.loose]: 'readonly' },
  }),
  role(R.own, 'x_own', { read: ownOnly, ...write }),
  role(R.blind, 'x_blind', { ...write }),
  role(R.viewer, 'x_viewer', { read: yes }),
];

const actor = { userId: null, staffId: null, requestId: 'import-match-test' };
let ws: Workspace;
/** Holds every right on the two types. */
let full: Member;
/** Holds the role a case gives. */
let mover: Member;

async function roleOf(m: Member, roleId: string): Promise<void> {
  await setUserRoles(ws.db, actor, m.userId, [roleId]);
  resetLoaderCaches();
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', objects);
  await grantTenantFeature(ws.tenantId, 'records.csv');
  full = ws.members.admin;
  mover = ws.mover;
  await roleOf(full, R.full);
  resetJobs();
  // Only the job under test: what else follows a record's events is not run beside it.
  registerRecordsImportJob();
  await fillIndex();
}, 120_000);

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (conn) => {
    await conn.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
    await conn.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
  });
  resetJobs();
}, 30_000);

beforeEach(() => {
  hooks.writes = 0;
  hooks.afterWrite = null;
});
afterEach(() => resetGuardLimits());

// ---------- helpers ----------

/** Plain SQL on the tenant's rows: committed as the migrator, or read as the admin role. */
function sql<T>(who: 'migrator' | 'admin', text: string, params: unknown[] = []): Promise<T[]> {
  return withConn(who, 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = (await c.query(text, params)) as T[];
      await c.query('commit');
      return rows;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

async function rightsOf(m: Member) {
  const found = await recipientAccess(ws.db, ws.tenantId, m.userId, 'import-match-test');
  if (!found) throw new Error('the member has no access');
  const { store, access } = found;
  return { store, schema: access.schema, policy: access.policy };
}

type Request = Partial<ImportRequest> & Pick<ImportRequest, 'header' | 'body'>;
const requestOf = (r: Request): ImportRequest => ({
  typeId: THING,
  mode: 'upsert',
  matchFieldId: F.code,
  ...r,
});

type Prepared = Parameters<typeof writeImport>[1];
/** Writes a prepared import with its job, in one commit, as server code does. */
async function queue(m: Member, p: Prepared, scheduleId?: string): Promise<string> {
  const importId = newId();
  await commitChange(ws.db, {
    actor,
    action: 'import.start',
    object: { kind: 'import', id: importId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) =>
      writeImport(tx, p, {
        importId,
        createdBy: m.userId,
        ...(scheduleId !== undefined ? { scheduleId } : {}),
      }),
    audit: () => ({ importId }),
    events: () => [jobEvent(RECORDS_IMPORT_JOB, { importId })],
  });
  return importId;
}
async function start(m: Member, r: Request): Promise<string> {
  return queue(m, await prepareImport(await rightsOf(m), {}, requestOf(r)));
}

interface State {
  status: string;
  next_row: number;
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
  match_field_id: string | null;
  schedule_id: string | null;
  chunks: number;
}
async function stateOf(importId: string): Promise<State> {
  const [row] = await sql<State>(
    'admin',
    `select status, next_row, created, updated, failed, errors,
            match_field_id::text as match_field_id, schedule_id::text as schedule_id,
            (select count(*)::int from tenant.import_chunks k
              where k.tenant_id = i.tenant_id and k.import_id = i.id) as chunks
       from tenant.imports i where tenant_id = $1::uuid and id = $2::uuid`,
    [ws.tenantId, importId],
  );
  if (!row) throw new Error('no such import');
  return row;
}

/** Runs the tenant's jobs; answers the outcomes of the runs of `records.import`. */
async function runAll(): Promise<string[]> {
  const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  return ran.filter((r) => r.job === RECORDS_IMPORT_JOB).map((r) => r.outcome);
}
async function imported(m: Member, r: Request): Promise<State> {
  const id = await start(m, r);
  await runAll();
  return stateOf(id);
}

interface Stored {
  id: string;
  owner_id: string | null;
  version: number;
  data: Record<string, unknown>;
}
/** The live things whose field `field` holds a value that starts with `prefix`, oldest first. */
const things = (field: string, prefix: string) =>
  sql<Stored>(
    'admin',
    `select id::text as id, owner_id::text as owner_id, version, data from ${testRecordTable()}
      where tenant_id = $1::uuid and type_id = $2::uuid and deleted_at is null
        and starts_with(data->>$3, $4)
      order by created_at, id`,
    [ws.tenantId, THING, field, prefix],
  );

/** Creates things as a request of `m` would; the hooks do not count them. */
async function plant(m: Member, rows: Record<string, unknown>[]): Promise<string[]> {
  const { store } = await rightsOf(m);
  const ids: string[] = [];
  for (const values of rows) {
    ids.push((await store.create(THING, { values: values as never })).id);
  }
  hooks.writes = 0;
  return ids;
}

/** A job context of one direct run of the handler, outside the queue. */
function contextOf(importId: string): JobContext {
  const db = getTenantDb(ws.tenantId);
  const id = newId();
  return {
    job: RECORDS_IMPORT_JOB,
    tenantId: ws.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${id}` },
    event: { id, topic: RECORDS_IMPORT_TOPIC, payload: { importId }, createdAt: new Date() },
    idempotencyKey: `${RECORDS_IMPORT_JOB}:${id}`,
    commit: (change) => commitChange(db, change),
  };
}

/** What a refusal says: the issues of a `ValidationError`, else the name of the error. */
async function refusalOf(work: Promise<unknown>): Promise<unknown> {
  try {
    await work;
  } catch (error) {
    if (error instanceof ValidationError) return error.issues;
    if (error instanceof ForbiddenError) return 'FORBIDDEN';
    if (error instanceof NotFoundError) return 'NOT_FOUND';
    throw error;
  }
  return null;
}

const setLiveCount = (typeId: string, count: number) =>
  sql(
    'migrator',
    `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
     values ($1::uuid, $2::uuid, $3::bigint, now())
     on conflict (tenant_id, type_id) do update set live_count = excluded.live_count`,
    [ws.tenantId, typeId, count],
  );

/** Takes the index of a field out of use, as before its fill: it holds rows it has not visited. */
const indexFilling = (typeId: string, fieldId: string) =>
  sql(
    'migrator',
    `insert into tenant.record_index_fields (tenant_id, type_id, field_id, ready)
     values ($1::uuid, $2::uuid, $3::uuid, false)
     on conflict (tenant_id, type_id, field_id)
     do update set ready = false, fill_after = null`,
    [ws.tenantId, typeId, fieldId],
  );

/** Fills the index of the type's flagged fields to ready, as the job `records.index.fill` does. */
async function fillIndex(): Promise<void> {
  const { schema } = await rightsOf(full);
  const view = { types: schema.types.filter((t) => t.id === THING) };
  await ensureRecordIndexFields(ws.db, view);
  // Past the 60 seconds a fill waits after a field was flagged.
  const later = () => new Date(Date.now() + 61_000);
  const budget = { remainingMs: () => 30_000, expired: () => false };
  for (let i = 0; i < 50; i += 1) {
    if ((await fillRecordIndex(ws.db, view, budget, { now: later })).done) return;
  }
  throw new Error('the index did not fill');
}

// ---------- cases ----------

describe('the match finds the record of a row', () => {
  it('F6-01 none creates and one updates, by a text, a number and a date field', async () => {
    const cases = [
      { field: F.code, key: 'x_code', old: 'alpha-known', fresh: 'alpha-fresh' },
      { field: F.num, key: 'x_num', old: 910_001.5, fresh: 910_002 },
      { field: F.day, key: 'x_day', old: '2041-02-03', fresh: '2041-02-04' },
    ];
    for (const { field, key, old, fresh } of cases) {
      const [id] = await plant(full, [{ [field]: old, [F.loose]: 'before the import' }]);
      const state = await imported(full, {
        header: [key, 'x_loose'],
        body: [
          [String(old), 'after the import'],
          [String(fresh), 'after the import'],
        ],
        matchFieldId: field,
      });
      expect(state).toMatchObject({
        status: 'done',
        created: 1,
        updated: 1,
        failed: 0,
        errors: [],
        match_field_id: field,
        schedule_id: null,
        chunks: 0,
      });
      const [was, made] = [await things(field, String(old)), await things(field, String(fresh))];
      expect(was).toHaveLength(1);
      expect(was[0]).toMatchObject({ id, version: 2, data: { [F.loose]: 'after the import' } });
      expect(made).toHaveLength(1);
      expect(made[0]?.owner_id).toBe(full.userId);
    }
  });

  it('F6-01 the stored form is looked up: email, phone, date-time and reference create once', async () => {
    const [target] = await plant(full, [{ [F.code]: 'reference-target' }]);
    const cases = [
      { field: F.mail, key: 'x_mail', cell: 'Anna.Match@Example.TEST', form: 'anna.match@example' },
      { field: F.tel, key: 'x_tel', cell: '+46 (70) 555-12.34', form: '+46705551234' },
      { field: F.at, key: 'x_at', cell: '2042-05-06T01:30:00+02:00', form: '2042-05-05T23:30:00' },
      { field: F.ref, key: 'x_ref', cell: String(target).toUpperCase(), form: String(target) },
    ];
    for (const { field, key, cell, form } of cases) {
      const run = (note: string) =>
        imported(full, {
          header: [key, 'x_loose'],
          body: [[cell, note]],
          matchFieldId: field,
        });
      expect(await run('first')).toMatchObject({ created: 1, updated: 0, failed: 0 });
      expect(await run('second')).toMatchObject({ created: 0, updated: 1, failed: 0 });
      const rows = await things(field, form);
      expect(rows).toHaveLength(1);
      expect(rows[0]?.data[F.loose]).toBe('second');
    }
  });

  it('F6-01 a value that is none of the field is the error of its row, the others are written', async () => {
    const dates = await imported(full, {
      header: ['x_day', 'x_loose'],
      body: [
        ['2043-02-30', 'no such day'],
        ['0000-01-01', 'a year PostgreSQL does not have'],
        ['2043-02-27', 'good day'],
      ],
      matchFieldId: F.day,
    });
    expect(dates).toMatchObject({ status: 'done', created: 1, failed: 2 });
    expect(dates.errors).toEqual([
      { row: 2, field: 'x_day', message: 'invalid_format' },
      { row: 3, field: 'x_day', message: 'invalid_format' },
    ]);
    const target = newId();
    const references = await imported(full, {
      header: ['x_ref', 'x_loose'],
      body: [
        ['not-a-reference', 'refused'],
        [target, 'good reference'],
      ],
      matchFieldId: F.ref,
    });
    expect(references).toMatchObject({
      status: 'done',
      created: 1,
      failed: 1,
      errors: [{ row: 2, field: 'x_ref', message: 'invalid_format' }],
    });
    expect(await things(F.ref, target)).toHaveLength(1);
  });

  it('F6-01 a date of the year 0000 is the error of its row, in any column, indexed or not', async () => {
    const header = ['x_code', 'x_day', 'x_at', 'x_due', 'x_seen'];
    const row = (code: string, column?: string, value = '') =>
      header.map((h) => (h === 'x_code' ? code : h === column ? value : ''));
    const early = '0001-01-01T00:00:00+05:00';
    const body = [
      row('year-first'),
      row('year-day', 'x_day', '0000-12-31'),
      row('year-at', 'x_at', early),
      row('year-due', 'x_due', '0000-12-31'),
      row('year-seen', 'x_seen', early),
      row('year-last', 'x_due', '0001-01-01'),
    ];
    const refused = ['x_day', 'x_at', 'x_due', 'x_seen'].map((field, i) => ({
      row: i + 3,
      field,
      message: 'invalid_format',
    }));
    for (const matchFieldId of [F.code, undefined]) {
      const r = { header, body, mode: matchFieldId ? 'upsert' : 'create' } as const;
      const { matchFieldId: _none, ...plain } = requestOf(r);
      const rights = await rightsOf(full);
      const request = matchFieldId ? { ...plain, matchFieldId } : plain;
      const id = await queue(full, await prepareImport(rights, {}, request));
      expect(await runAll()).toEqual(['done']);
      expect(await stateOf(id)).toMatchObject({ status: 'done', failed: 4, errors: refused });
    }
    const codes = (await things(F.code, 'year-')).map((t) => t.data[F.code]);
    expect(codes.sort()).toEqual(['year-first', 'year-first', 'year-last', 'year-last']);
    // Every filter and sort that reads the column as a date still works.
    const { store } = await rightsOf(full);
    const { rows } = await store.list({
      typeId: THING,
      filter: {
        v: 1,
        root: { op: 'lt', left: { field: F.due }, right: { value: '2000-01-01' } },
      },
      sort: [{ field: F.due, dir: 'asc' }],
      limit: 10,
    });
    expect(rows.map((r) => r.values[F.due])).toEqual(['0001-01-01', '0001-01-01']);
  });

  it('F6-02 two records with the value are ambiguous_match on that row, the others are written', async () => {
    await plant(full, [
      { [F.code]: 'twofold-code', [F.loose]: 'untouched' },
      { [F.code]: 'twofold-code', [F.loose]: 'untouched' },
    ]);
    const state = await imported(full, {
      header: ['x_code', 'x_loose'],
      body: [
        ['twofold-before', 'written'],
        ['twofold-code', 'written'],
        ['twofold-later', 'written'],
      ],
    });
    expect(state).toMatchObject({
      status: 'done',
      created: 2,
      updated: 0,
      failed: 1,
      errors: [{ row: 3, field: 'x_code', message: 'ambiguous_match' }],
    });
    const rows = await things(F.code, 'twofold-');
    expect(rows.map((r) => [r.data[F.code], r.data[F.loose], r.version])).toEqual([
      ['twofold-code', 'untouched', 1],
      ['twofold-code', 'untouched', 1],
      ['twofold-before', 'written', 1],
      ['twofold-later', 'written', 1],
    ]);
  });

  it('F6-03 a row without a match value is match_missing and creates nothing', async () => {
    const state = await imported(full, {
      header: ['x_code', 'x_loose'],
      body: [
        ['', 'missing-value-row'],
        ['   ', 'missing-value-row'],
        // A blank row is no row at all.
        ['', ''],
      ],
    });
    expect(state).toMatchObject({ status: 'done', created: 0, updated: 0, failed: 2 });
    expect(state.errors).toEqual([
      { row: 2, field: 'x_code', message: 'match_missing' },
      { row: 3, field: 'x_code', message: 'match_missing' },
    ]);
    expect(await things(F.loose, 'missing-value-row')).toEqual([]);
  });

  it('F6-04 the same new value on two rows makes one record with the second row’s values', async () => {
    const state = await imported(full, {
      header: ['x_mail', 'x_loose'],
      body: [
        ['repeated.value@example.test', 'first row'],
        ['Repeated.Value@example.test', 'second row'],
      ],
      matchFieldId: F.mail,
    });
    expect(state).toMatchObject({ status: 'done', created: 1, updated: 1, failed: 0 });
    const rows = await things(F.mail, 'repeated.value@');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ version: 2, data: { [F.loose]: 'second row' } });
  });
});

describe('every row once', () => {
  it('F6-05 crashes after 20 different rows of a mixed file: each record and each count once', async () => {
    for (let at = 1; at <= 20; at += 1) {
      const p = `crash-${String(at).padStart(2, '0')}-`;
      const known = (name: string, loose: string) => ({ [F.code]: p + name, [F.loose]: loose });
      await plant(full, [
        ...Array.from({ length: 8 }, (_, i) => known(`upd${i}`, 'old')),
        known('same0', 'kept'),
        known('same1', 'kept'),
        known('twin', 'kept'),
        known('twin', 'kept'),
        known('turn', 'old'),
      ]);
      const body = [
        [`${p}same0`, 'kept', ''],
        // Unchanged when it is judged first; a later row of the same value then changes it. A run
        // that starts over must not write the older value over the newer one.
        [`${p}turn`, 'old', ''],
        [`${p}turn`, 'new', ''],
        [`${p}twice`, 'first', ''],
        [`${p}twin`, 'never', ''],
        [`${p}twice`, 'second', ''],
        ...Array.from({ length: 8 }, (_, i) => [
          [`${p}upd${i}`, 'new', '7'],
          [`${p}new${i}`, 'new', '7'],
        ]).flat(),
        ['', `${p}nameless`, ''],
        [`${p}bad`, 'never', 'no number'],
        [`${p}same1`, 'kept', ''],
        [`${p}new8`, 'new', ''],
        [`${p}new9`, 'new', ''],
      ];
      let crashed = 0;
      hooks.afterWrite = (n) => {
        if (n === at && crashed === 0) {
          crashed += 1;
          throw new Error('injected crash');
        }
      };
      const request = { header: ['x_code', 'x_loose', 'x_num'], body };
      const id = await start(full, request);
      const outcomes = await runAll();
      expect([outcomes[0], outcomes.at(-1), crashed]).toEqual(['failed', 'done', 1]);
      // 10 new names and `twice`; 8 updates, `turn` and the second row of `twice`.
      expect(hooks.writes).toBe(21);
      const state = await stateOf(id);
      expect(state).toMatchObject({
        status: 'done',
        next_row: body.length,
        created: 11,
        updated: 10,
        failed: 3,
        chunks: 0,
      });
      expect(state.errors.map((e) => [e.row, e.field, e.message])).toEqual([
        [6, 'x_code', 'ambiguous_match'],
        [24, 'x_code', 'match_missing'],
        [25, 'x_num', 'invalid_type'],
      ]);
      const rows = await things(F.code, p);
      const seen = rows
        .map((r) => `${String(r.data[F.code]).slice(p.length)}=${r.data[F.loose]}@${r.version}`)
        .sort();
      expect(seen).toEqual(
        [
          ...Array.from({ length: 8 }, (_, i) => `upd${i}=new@2`),
          ...Array.from({ length: 10 }, (_, i) => `new${i}=new@1`),
          'same0=kept@1',
          'same1=kept@1',
          'turn=new@2',
          'twice=second@2',
          'twin=kept@1',
          'twin=kept@1',
        ].sort(),
      );

      // The same file again, whole: nothing is created.
      hooks.afterWrite = null;
      expect(await imported(full, request)).toMatchObject({
        status: 'done',
        created: 0,
        failed: 3,
      });
      expect(await things(F.code, p)).toHaveLength(rows.length);
    }
  }, 240_000);
});

describe('two runs of one import at once', () => {
  it('F6-05 write each row once, and never an older row over a newer one', async () => {
    for (let round = 0; round < 5; round += 1) {
      const p = `racing-${round}-`;
      await plant(
        full,
        Array.from({ length: 5 }, (_, i) => ({ [F.code]: `${p}${i}`, [F.loose]: 'old' })),
      );
      const body = [
        // Unchanged, then changed by a later row, of five known values; five new values, twice.
        ...Array.from({ length: 5 }, (_, i) => [`${p}${i}`, 'old']),
        ...Array.from({ length: 10 }, (_, i) => [`${p}${i}`, 'between']),
        ...Array.from({ length: 10 }, (_, i) => [`${p}${i}`, 'last']),
      ];
      const id = await start(full, { header: ['x_code', 'x_loose'], body });
      await Promise.all([runImport(contextOf(id)), runImport(contextOf(id))]);
      const state = await stateOf(id);
      expect(state).toMatchObject({ status: 'done', created: 5, updated: 15, chunks: 0 });
      const rows = await things(F.code, p);
      expect(rows.map((r) => [r.data[F.loose], r.version]).sort()).toEqual([
        ...Array.from({ length: 5 }, () => ['last', 2]),
        ...Array.from({ length: 5 }, () => ['last', 3]),
      ]);
    }
  });
});

describe('the match tells nothing of what the importer cannot see', () => {
  it('F6-06 a record they cannot read is not changed, counted or named; the row creates', async () => {
    const [hiddenId] = await plant(full, [{ [F.code]: 'unseen-code', [F.loose]: 'of another' }]);
    await roleOf(mover, R.own);
    const run = (loose: string) =>
      imported(mover, { header: ['x_code', 'x_loose'], body: [['unseen-code', loose]] });
    expect(await run('mine')).toMatchObject({
      status: 'done',
      created: 1,
      updated: 0,
      failed: 0,
      errors: [],
    });
    // Their own record is found from then on, never the other one and never both.
    expect(await run('mine again')).toMatchObject({ created: 0, updated: 1, errors: [] });
    const rows = await things(F.code, 'unseen-code');
    expect(rows.map((r) => [r.id === hiddenId, r.version, r.data[F.loose]])).toEqual([
      [true, 1, 'of another'],
      [false, 2, 'mine again'],
    ]);
  });

  it('F6-07 at the start: each unusable field gives the same match_unusable, a not indexed one its own', async () => {
    const header = ['x_num', 'x_note'];
    const body = [['1', 'n']];
    const ask = async (roleId: string, r: Partial<ImportRequest>) => {
      await roleOf(mover, roleId);
      return refusalOf(prepareImport(await rightsOf(mover), {}, requestOf({ header, body, ...r })));
    };
    const unusable = [{ path: 'matchFieldId', code: 'match_unusable' }];
    const unknown = await ask(R.full, { matchFieldId: UNKNOWN });
    expect(unknown).toEqual(unusable);
    // Hidden, asked as someone who cannot see it, and an unknown one: byte for byte the same.
    const hidden = await ask(R.hidden, { matchFieldId: F.code });
    expect(JSON.stringify(hidden)).toBe(JSON.stringify(unknown));
    const others: [string, string, string[]][] = [
      // Read-only (also when it is not indexed), computed, numbered, no column of the header.
      [R.readonly, F.code, ['x_code']],
      [R.readonly, F.loose, ['x_loose']],
      [R.full, F.size, ['x_size', 'x_code']],
      [R.full, F.serial, ['x_serial', 'x_code']],
      [R.full, F.code, ['x_num']],
      [R.full, F.code, ['id', 'x_num']],
      // Types without `in`.
      [R.full, F.note, ['x_note']],
      [R.full, F.flag, ['x_flag']],
      [R.full, F.cash, ['x_cash', 'x_cash_currency']],
      [R.full, F.picks, ['x_picks']],
      // Of a type they cannot read, no field is theirs to see.
      [R.blind, F.code, ['x_code']],
      // The system's own names are no fields of the type.
      [R.full, 'id', ['id', 'x_num']],
      [R.full, 'ownerId', ['x_num']],
    ];
    for (const [roleId, matchFieldId, columns] of others) {
      expect(
        await ask(roleId, { matchFieldId, header: columns, body: [columns.map(() => '')] }),
        `${matchFieldId} of ${columns.join()}`,
      ).toEqual(unusable);
    }
    // Only an upsert matches.
    expect(await ask(R.full, { mode: 'create', matchFieldId: F.num })).toEqual(unusable);
    expect(
      await ask(R.full, { matchFieldId: F.loose, header: ['x_loose'], body: [['a']] }),
    ).toEqual([{ path: 'matchFieldId', code: 'match_not_indexed' }]);
    expect(await ask(R.full, { matchFieldId: F.num })).toBeNull();

    const { schema, policy } = await rightsOf(full);
    const type = schema.types.find((t) => t.id === THING);
    if (!type) throw new Error('no type');
    const rule = policyOf(policy, THING);
    const { columns } = readHeader(type, rule, ['x_mail']);
    expect(matchFieldOf(type, rule, columns, F.mail)).toMatchObject({ field: { id: F.mail } });
  });

  it('F6-07 a field that became unusable between start and run ends the import with nothing written', async () => {
    const file = { header: ['x_code', 'x_loose'], body: [['late-change', 'never']] };
    const became = async (roleId: string) => {
      await roleOf(mover, R.full);
      const id = await start(mover, file);
      await roleOf(mover, roleId);
      expect(await runAll()).toEqual(['done']);
      return stateOf(id);
    };
    expect(await became(R.readonly)).toMatchObject({
      status: 'failed',
      failed: 1,
      errors: [{ row: 1, field: null, message: 'match_unusable' }],
      chunks: 0,
    });
    expect(await became(R.blind)).toMatchObject({
      status: 'failed',
      errors: [{ row: 1, field: null, message: 'match_unusable' }],
    });
    // Hidden now: its column is refused before the match, as any import refuses it.
    expect(await became(R.hidden)).toMatchObject({
      status: 'failed',
      errors: [{ row: 1, field: 'x_code', message: 'unknown_column' }],
    });

    // Without the column the answers for a hidden and an unknown field are the same bytes.
    await roleOf(mover, R.hidden);
    const run = async (matchFieldId: string) => {
      const id = await queue(mover, {
        typeId: THING,
        mode: 'upsert',
        header: ['x_loose'],
        body: [['late-change']],
        matchFieldId,
        creates: 1,
      });
      await runAll();
      const { match_field_id: _, ...rest } = await stateOf(id);
      return JSON.stringify(rest);
    };
    const hidden = await run(F.code);
    expect(hidden).toBe(await run(UNKNOWN));
    expect(JSON.parse(hidden)).toMatchObject({
      status: 'failed',
      errors: [{ row: 1, field: null, message: 'match_unusable' }],
    });
    expect(JSON.parse(await run(F.loose))).toMatchObject({
      status: 'failed',
      errors: [{ row: 1, field: null, message: 'match_not_indexed' }],
    });
    expect(await things(F.loose, 'late-change')).toEqual([]);
    expect(await things(F.code, 'late-change')).toEqual([]);
  });

  it('F6-07 why the import ended is told also when the rows before filled the list of errors', async () => {
    await roleOf(mover, R.full);
    const id = await start(mover, {
      header: ['x_code', 'x_loose'],
      body: Array.from({ length: IMPORT_MAX_ERRORS + 2 }, () => ['', 'nameless-crowd']),
    });
    const opts = { batchRows: IMPORT_MAX_ERRORS + 1 };
    expect(await runImport(contextOf(id), opts)).toEqual({ again: { afterSeconds: 0 } });
    expect((await stateOf(id)).errors).toHaveLength(IMPORT_MAX_ERRORS);
    await roleOf(mover, R.readonly);
    await runImport(contextOf(id), opts);
    const state = await stateOf(id);
    expect(state).toMatchObject({ status: 'failed', failed: IMPORT_MAX_ERRORS + 2, chunks: 0 });
    expect(state.errors).toHaveLength(IMPORT_MAX_ERRORS);
    expect(state.errors.at(-1)).toEqual({ row: 1, field: null, message: 'match_unusable' });
    // The queued event finds the import finished.
    expect(await runAll()).toEqual(['done']);
  });
});

describe('what an import asks of the quota', () => {
  const LIMITS = { 'records.count': 1_000_000 };
  /** `prepareImport` of the member, with the `list` calls its lookup made. */
  async function creates(m: Member, limits: Record<string, number>, r: Request) {
    const rights = await rightsOf(m);
    let lists = 0;
    const store = new Proxy(rights.store, {
      get(target, prop, receiver) {
        if (prop === 'list') lists += 1;
        return Reflect.get(target, prop, receiver);
      },
    }) as RecordStore;
    const prepared = await prepareImport({ ...rights, store }, limits, requestOf(r));
    return { creates: prepared.creates, lists };
  }

  it('F6-08 the distinct values no readable record holds are counted as creates', async () => {
    await plant(full, [
      { [F.mail]: 'quota.known@example.test' },
      { [F.mail]: 'quota.pair@example.test' },
      { [F.mail]: 'quota.pair@example.test' },
    ]);
    await roleOf(mover, R.own);
    await plant(mover, [{ [F.mail]: 'quota.mine@example.test' }]);
    const file = {
      header: ['x_mail', 'x_loose'],
      matchFieldId: F.mail,
      body: [
        ['Quota.Known@Example.test', 'known, in other letters'],
        ['quota.pair@example.test', 'known twice'],
        ['quota.new@example.test', 'new'],
        ['QUOTA.NEW@example.test', 'new, repeated'],
        ['quota.mine@example.test', 'known to both'],
        ['', 'no value: an error, never a create'],
        ['no address', 'refused, never a create'],
        ['', ''],
      ],
    };
    expect(await creates(full, LIMITS, file)).toEqual({ creates: 1, lists: 1 });
    // The mover cannot read the records of the others: their rows would create.
    expect(await creates(mover, LIMITS, file)).toEqual({ creates: 3, lists: 1 });
    // Nothing asks without a quota: not looked up, the rows that are not blank.
    expect(await creates(full, {}, file)).toEqual({ creates: 7, lists: 0 });
    // 100 values a call.
    const many = Array.from({ length: 201 }, (_, i) => [`quota.many.${i}@example.test`, '']);
    expect(await creates(full, LIMITS, { ...file, body: many })).toEqual({
      creates: 201,
      lists: 3,
    });
  });

  it('F6-08 more records of one value than a page holds: the pages are followed', async () => {
    const stamp = '2044-01-01';
    // Plain SQL writes no index entries: the lookup must read the rows themselves.
    await indexFilling(THING, F.day);
    await sql(
      'migrator',
      `insert into ${testRecordTable()} (tenant_id, id, type_id, data)
       select $1::uuid, u.id, $2::uuid, jsonb_build_object($3::text, $4::text)
         from unnest($5::uuid[]) as u(id)`,
      [ws.tenantId, THING, F.day, stamp, Array.from({ length: 250 }, () => newId())],
    );
    await plant(full, [{ [F.day]: '2044-01-02' }]);
    const file = {
      header: ['x_day'],
      matchFieldId: F.day,
      body: [[stamp], ['2044-01-02'], ['2044-01-03']],
    };
    expect(await creates(full, LIMITS, file)).toEqual({ creates: 1, lists: 2 });
  });
});

describe('the guard on large types', () => {
  it('F6-09 an index that fills pauses the import, which finishes later', async () => {
    await plant(full, [{ [F.code]: 'filling-known', [F.loose]: 'old' }]);
    await setLiveCount(THING, 1_000);
    await indexFilling(THING, F.code);
    const request = {
      header: ['x_code', 'x_loose'],
      body: [
        ['filling-known', 'new'],
        ['filling-fresh', 'new'],
      ],
    };
    const id = await start(full, request);
    setGuardLimits({ slowFrom: 1, refuseFrom: 1 });
    expect(await runImport(contextOf(id))).toEqual({
      again: { afterSeconds: RECORDS_IMPORT_PAUSE_SECONDS },
    });
    expect(await stateOf(id)).toMatchObject({
      status: 'running',
      next_row: 0,
      failed: 0,
      errors: [],
      chunks: 1,
    });
    expect(hooks.writes).toBe(0);
    // A full workspace waits as well: nobody knows yet whether a row would make a record.
    const { records } = await measureTenantUsage(ws.tenantId);
    await setLimits(ws.tenantId, { 'records.count': records, 'limits.enforce': 1 });
    try {
      expect(await runImport(contextOf(id))).toEqual({
        again: { afterSeconds: RECORDS_IMPORT_PAUSE_SECONDS },
      });
      expect(await stateOf(id)).toMatchObject({ status: 'running', errors: [], chunks: 1 });
    } finally {
      await setLimits(ws.tenantId, { 'records.count': null, 'limits.enforce': null });
    }
    // Asked for the quota meanwhile, what cannot be looked up counts as a create.
    const waiting = await prepareImport(
      await rightsOf(full),
      { 'records.count': 1_000_000 },
      requestOf(request),
    );
    expect(waiting.creates).toBe(2);

    // The index filled, the guard as strict as before: the lookup is answered by the index.
    await fillIndex();
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(id)).toMatchObject({ status: 'done', created: 1, updated: 1, failed: 0 });
    expect((await things(F.code, 'filling-')).map((r) => r.data[F.loose])).toEqual(['new', 'new']);
  });

  it('F6-09 a lookup the guard stops ends the import match_unavailable', async () => {
    // Enough bytes that no scan of the type ends within a millisecond.
    await sql(
      'migrator',
      `insert into ${testRecordTable()} (tenant_id, id, type_id, data)
       select $1::uuid, u.id, $2::uuid,
              jsonb_build_object($3::text, 'bulky ' || u.i, $4::text, repeat(md5(u.i::text), 40))
         from unnest($5::uuid[]) with ordinality as u(id, i)`,
      [ws.tenantId, BULKY, BULKY_CODE, BULKY_TEXT, Array.from({ length: 20_000 }, () => newId())],
    );
    await setLiveCount(BULKY, 20_000);
    await indexFilling(BULKY, BULKY_CODE);
    const id = await start(full, {
      typeId: BULKY,
      matchFieldId: BULKY_CODE,
      header: ['x_code'],
      body: [['bulky 1'], ['bulky unknown']],
    });
    setGuardLimits({ slowFrom: 1, timeLimitMs: 1 });
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(id)).toMatchObject({
      status: 'failed',
      created: 0,
      updated: 0,
      errors: [{ row: 1, field: null, message: 'match_unavailable' }],
      chunks: 0,
    });
    expect(hooks.writes).toBe(0);
  });
});

describe('an import without a match field, and the functions', () => {
  it('F6-10 match_field_id is null and an id column still finds its record', async () => {
    const [id] = await plant(full, [{ [F.code]: 'by-id-old', [F.loose]: 'old' }]);
    const fresh = newId();
    const { store, schema, policy } = await rightsOf(full);
    const prepared = await prepareImport(
      { store, schema, policy },
      {},
      {
        typeId: THING,
        mode: 'upsert',
        header: ['id', 'x_code', 'x_loose'],
        body: [
          [String(id), 'by-id-old', 'old'],
          [fresh, 'by-id-new', 'new'],
          // Without a match field nothing looks at the value: a second record of it.
          ['', 'by-id-old', 'new'],
        ],
      },
    );
    expect(prepared).toMatchObject({ matchFieldId: null, creates: 2 });
    const scheduleId = newId();
    const importId = await queue(full, prepared, scheduleId);
    expect(await runAll()).toEqual(['done']);
    expect(await stateOf(importId)).toMatchObject({
      status: 'done',
      match_field_id: null,
      schedule_id: scheduleId,
      created: 2,
      // An update that changes nothing is written and counted, as it always was.
      updated: 1,
      failed: 0,
    });
    const rows = await things(F.code, 'by-id-');
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.id === id)?.version).toBe(2);
    expect(rows.some((r) => r.id === fresh)).toBe(true);
  });

  it('F6-11 prepareImport refuses what records.importStart refuses, with its codes and in its order', async () => {
    const app = testApp({ usage: async () => {} });
    const wide = Array.from({ length: 5001 }, () => ['row']);
    const table: [string, string, ImportRequest][] = [
      ['an unknown type', R.full, { typeId: UNKNOWN, mode: 'create', header: ['no'], body: wide }],
      [
        'no right to write',
        R.viewer,
        { typeId: THING, mode: 'upsert', header: ['no'], body: wide },
      ],
      ['too many rows', R.full, { typeId: THING, mode: 'create', header: ['no'], body: wide }],
      [
        'a bad header',
        R.hidden,
        {
          typeId: THING,
          mode: 'upsert',
          header: ['x_num', 'x_num', 'x_nowhere', 'x_code'],
          body: [['1', '2', '3', '4']],
        },
      ],
      [
        'more bad columns than errors',
        R.full,
        {
          typeId: THING,
          mode: 'create',
          header: Array.from({ length: 130 }, (_, i) => `x_bad${i}`),
          body: [['1']],
        },
      ],
    ];
    const CODES: Record<number, string> = { 404: 'NOT_FOUND', 403: 'FORBIDDEN' };
    for (const [name, roleId, request] of table) {
      await roleOf(mover, roleId);
      const res = await answer<{ data?: { issues?: unknown } }>(
        app.as(mover.session, ws.host).call('records.importStart', {
          typeId: request.typeId,
          mode: request.mode,
          csv: [request.header, ...request.body].map((r) => `${csvLine(r)}\r\n`).join(''),
        }),
      );
      const asked = CODES[res.status] ?? res.data.data?.issues;
      expect(asked, name).toBeTruthy();
      const rights = await rightsOf(mover);
      expect(await refusalOf(prepareImport(rights, {}, request)), name).toEqual(asked);
      // Every earlier refusal comes before the one of the match field.
      expect(
        await refusalOf(
          prepareImport(rights, {}, { ...request, mode: 'upsert', matchFieldId: UNKNOWN }),
        ),
        name,
      ).toEqual(asked);
    }
  });

  it('F6-11 cancelImport ends an unfinished import and changes nothing of a finished one', async () => {
    const cancel = (importId: string) =>
      commitChange(ws.db, {
        actor,
        action: 'import.cancel',
        object: { kind: 'import', id: importId },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => cancelImport(tx, importId),
        audit: (done) => ({ done }),
        events: () => [{ topic: 'records.import.cancel', payload: { importId } }],
      });
    const file = (code: string) => ({ header: ['x_code'], body: [[code]] });
    const row = (importId: string) =>
      sql('admin', 'select * from tenant.imports where tenant_id = $1::uuid and id = $2::uuid', [
        ws.tenantId,
        importId,
      ]);

    const queued = await start(full, file('cancelled-code'));
    expect((await stateOf(queued)).chunks).toBe(1);
    expect(await cancel(queued)).toBe(true);
    expect(await stateOf(queued)).toMatchObject({ status: 'cancelled', chunks: 0 });
    const cancelled = await row(queued);
    expect(await cancel(queued)).toBe(false);
    expect(await row(queued)).toEqual(cancelled);
    expect(await runAll()).toEqual(['done']);
    expect(await things(F.code, 'cancelled-code')).toEqual([]);

    const finished = await start(full, file('finished-code'));
    await runAll();
    const before = await row(finished);
    expect(await cancel(finished)).toBe(false);
    expect(await row(finished)).toEqual(before);
    expect(await cancel(newId())).toBe(false);
  });
});

describe('an unchanged row', () => {
  /** Every trace a write of a record of the tenant leaves: versions, history, audit, events. */
  async function traces(): Promise<Record<string, unknown>> {
    const [row] = await sql<Record<string, unknown>>(
      'admin',
      `select
         (select count(*)::int from tenant.record_versions where tenant_id = $1::uuid) as history,
         (select count(*)::int from tenant.command_log where tenant_id = $1::uuid) as commands,
         (select count(*)::int from tenant.audit_log
           where tenant_id = $1::uuid and action like 'record.%') as audit,
         (select count(*)::int from tenant.audit_log_v2
           where tenant_id = $1::uuid and action like 'record.%') as audit_v2,
         (select count(*)::int from tenant.outbox
           where tenant_id = $1::uuid and topic like 'record.%') as events,
         (select count(*)::int from tenant.outbox_v2
           where tenant_id = $1::uuid and topic like 'record.%') as events_v2,
         (select sum(version)::int from ${testRecordTable()} where tenant_id = $1::uuid) as versions`,
      [ws.tenantId],
    );
    return row ?? {};
  }

  it('F6-12 the same file twice writes nothing the second time; one changed cell updates that record only', async () => {
    // A cell of every type, in forms the store normalises, and a column the importer may not write.
    const header = [
      'x_code',
      'x_num',
      'x_day',
      'x_mail',
      'x_tel',
      'x_at',
      'x_note',
      'x_flag',
      'x_cash',
      'x_cash_currency',
      'x_picks',
      'x_serial',
      'x_loose',
    ];
    const body = Array.from({ length: 6 }, (_, i) => [
      `steady-${i}`,
      `${i}.50`,
      '2045-06-07',
      `Steady.${i}@Example.test`,
      `+46 70-000 00 0${i}`,
      '2045-06-07T08:09:10+01:00',
      i === 5 ? '' : ' kept as written ',
      i % 2 === 0 ? 'TRUE' : 'false',
      '1250',
      'sek',
      i === 5 ? '' : 'two|one',
      'sent-number',
      'plain',
    ]);
    const first = await imported(full, { header, body });
    expect(first).toMatchObject({ status: 'done', created: 6, updated: 0, failed: 0, errors: [] });

    const before = await traces();
    const rows = await things(F.code, 'steady-');
    const second = await imported(full, { header, body });
    expect(second).toMatchObject({
      status: 'done',
      next_row: 6,
      created: 0,
      updated: 0,
      failed: 0,
    });
    expect(await traces()).toEqual(before);
    expect(await things(F.code, 'steady-')).toEqual(rows);

    // Read-only for this importer: the store would drop the value, so the row changes nothing.
    await roleOf(mover, R.readonly);
    const locked = await imported(mover, {
      header: ['x_num', 'x_loose'],
      body: [['3.5', 'a value they may not write']],
      matchFieldId: F.num,
    });
    expect(locked).toMatchObject({ status: 'done', created: 0, updated: 0, failed: 0 });
    expect(await traces()).toEqual(before);

    // An emptied cell and a changed one, each of one record.
    const changed = body.map((cells) => [...cells]);
    (changed[2] as string[])[8] = '1251';
    expect(await imported(full, { header, body: changed })).toMatchObject({
      created: 0,
      updated: 1,
      failed: 0,
    });
    (changed[4] as string[])[12] = '';
    expect(await imported(full, { header, body: changed })).toMatchObject({
      created: 0,
      updated: 1,
      failed: 0,
    });
    const after = await things(F.code, 'steady-');
    expect(after.map((r) => r.version)).toEqual([1, 1, 2, 1, 2, 1]);
    expect(after[2]?.data[F.cash]).toEqual({ amount: 1251, currency: 'SEK' });
    expect(after[4]?.data[F.loose]).toBeUndefined();

    // A refused value is still reported, though all else is unchanged.
    (changed[0] as string[])[9] = 'nocurrency';
    expect(await imported(full, { header, body: [changed[0] as string[]] })).toMatchObject({
      updated: 0,
      failed: 1,
      errors: [{ row: 2, field: 'x_cash', message: 'invalid_format' }],
    });
  });
});
