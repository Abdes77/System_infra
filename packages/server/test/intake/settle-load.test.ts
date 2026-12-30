// Settling a load (TIMPSS07; docs/design/part-40-core.md C4, C9, C11 and 5.4 step 1; autobuild/SPEC.md
// Q40.136, Q40.137): what an import's errors say, `settleImport` for a load at work, whose write
// counts, the hash a link keeps (`known.ts`), who is waited for (TIMPS1-F5) and `settleEarlier`.
// Batches are handed over by `handOver` and written by T06C's real job; where an import has to end in
// a certain way, `ended` writes the row as its job, its sweep or the restore hook leaves it.
// `settleRun` as the sweep uses it stands in settle.test.ts.
import type { ConfigDoc } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { commitChange, getTenantDb, type JsonObject, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature } from '@erp/db/testing';
import type { IntakePlan, PlanField, PlanObject, Transform } from '@erp/intake';
import type { JobContext } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import type { RecordStore } from '@erp/records';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Batch, handOver, prepareBatch } from '../../src/intake/hand-over.ts';
import { knownOf, LOAD_MARK, loadMark, markOf } from '../../src/intake/known.ts';
import { importMarkOf } from '../../src/intake/mark.ts';
import {
  hashOfRow,
  type IntakeRow,
  linkedOf,
  loadRows,
  outcomeOf,
  prepareRow,
  rowContext,
  writeKeys,
} from '../../src/intake/rows.ts';
import {
  CANCELLED_WRITES_MS,
  errorsOfImport,
  ledgerOf,
  settleEarlier,
  settleImport,
  settleRun,
} from '../../src/intake/settle.ts';
import {
  RECORDS_IMPORT_TOPIC,
  registerRecordsImportJob,
  runImport,
} from '../../src/jobs/records-import.ts';
import { sweepImports } from '../../src/jobs/records-import-sweep.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { seedTenant } from '../../src/testing.ts';
import { addRun, inChange, logOf, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
  await closeConnections();
  vi.resetModules();
}, 30_000);

/** Called after each record a store of `recipientAccess` creates: in the middle of a slice. */
const hooks = vi.hoisted(() => ({ afterWrite: null as null | (() => Promise<void>) }));
vi.mock('../../src/notifications/recipient.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/notifications/recipient.ts')>();
  const recipientAccess: typeof real.recipientAccess = async (...args) => {
    const found = await real.recipientAccess(...args);
    if (!found) return found;
    const create: RecordStore['create'] = async (...given) => {
      const made = await found.store.create(...given);
      await hooks.afterWrite?.();
      return made;
    };
    const store = { ...found.store, create };
    return { ...found, store, access: { ...found.access, store } };
  };
  return { ...real, recipientAccess };
});

// ---------- the workspace ----------

const [FIRM, THING] = [newId(), newId()];
const FIELDS: Record<string, Record<string, object>> = {
  [FIRM]: { x_name: { type: 'text' }, x_parent: { type: 'reference', targetTypeId: FIRM } },
  [THING]: {
    x_name: { type: 'text', required: true },
    x_mail: { type: 'text' },
    x_tel: { type: 'phone' },
    x_score: { type: 'number', defaultValue: { formula: '7' } },
  },
};
const FIELD_IDS = Object.fromEntries(
  Object.entries(FIELDS).map(([type, fields]) => [
    type,
    Object.fromEntries(Object.keys(fields).map((key) => [key, newId()])),
  ]),
) as Record<string, Record<string, string>>;
const [ROLE, NO_TEL] = [newId(), newId()];
const yes = { allow: true };
const rule = { read: yes, create: yes, update: yes, delete: yes, fields: {} };
const en = (name: string) => ({ en: name });
const doc = {
  schemaVersion: 1,
  objects: [
    ...Object.entries({ x_firm: FIRM, x_thing: THING }).map(([key, id]) => ({
      ...{ id, kind: 'record_type', key, rev: 1 },
      body: { name: en(key), pluralName: en(key), storage: 'json' },
    })),
    ...Object.entries(FIELDS).flatMap(([typeId, fields]) =>
      Object.entries(fields).map(([key, body], i) => ({
        ...{ id: FIELD_IDS[typeId]?.[key], kind: 'field', key, rev: 1 },
        body: { typeId, name: en(key), order: 10 * (i + 1), ...body },
      })),
    ),
    {
      ...{ id: ROLE, kind: 'role', key: 'x_all', rev: 1 },
      body: { name: en('all'), grants: {}, rules: { [FIRM]: rule, [THING]: rule } },
    },
    {
      ...{ id: NO_TEL, kind: 'role', key: 'x_no_tel', rev: 1 },
      body: {
        name: en('no tel'),
        grants: {},
        rules: {
          [THING]: { ...rule, fields: { [FIELD_IDS[THING]?.x_tel as string]: 'readonly' } },
        },
      },
    },
  ],
} as unknown as ConfigDoc;

const actor = { userId: null, staffId: null, requestId: 'settle-load-test' };
const [ME, OTHER] = ['me', 'other'].map((who) => `${who}.${newId()}@example.test`) as [
  string,
  string,
];
let ws: { tenantId: string; db: TenantDb; users: Record<string, string> };
const idOfUser = (mail: string) => ws.users[mail] as string;

beforeAll(async () => {
  const subdomain = `settle${newId().replaceAll('-', '').slice(-12)}`;
  const { tenantId, users } = await seedTenant({ subdomain, plan: 'standard', users: [ME, OTHER] });
  ws = { tenantId, db: getTenantDb(tenantId), users };
  for (const feature of ['records.csv', 'intake.core']) await grantTenantFeature(tenantId, feature);
  await commitVersion(ws.db, actor, { source: 'provision', expectedVersion: null, pins: [], doc });
  for (const mail of [ME, OTHER]) await setUserRoles(ws.db, actor, idOfUser(mail), [ROLE]);
  // Only the job under test: every other one waits for the same place of the workspace.
  resetJobs();
  registerRecordsImportJob();
}, 120_000);
beforeEach(async () => {
  hooks.afterWrite = null;
  // What a test left at work must not run in the next one.
  await sql(ws, 'delete from tenant.import_chunks where tenant_id = $1::uuid');
  await sql(ws, 'delete from tenant.imports where tenant_id = $1::uuid');
});

const accessOf = async (mail: string) => {
  const found = await recipientAccess(ws.db, ws.tenantId, idOfUser(mail), 'settle-load-test');
  if (!found) throw new Error('no member');
  return found.access;
};
const valuesOf = (typeId: string, values: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [FIELD_IDS[typeId]?.[key], value]),
  ) as Parameters<RecordStore['create']>[1]['values'];
/** A record as `mail` writes it by hand. */
const make = async (
  id: string,
  { mail = ME, typeId = THING, commandId }: { mail?: string; typeId?: string; commandId?: string },
) =>
  (await accessOf(mail)).store.create(typeId, {
    id,
    values: valuesOf(typeId, { x_name: 'By hand' }),
    ...(commandId ? { commandId } : {}),
  });
async function edit(id: string, mail = OTHER, commandId?: string, typeId = THING): Promise<void> {
  const { store } = await accessOf(mail);
  const [now] = await store.getMany(typeId, [id]);
  await store.update(typeId, id, {
    expectedVersion: now?.version ?? 0,
    values: valuesOf(typeId, { x_name: `Edited ${newId().slice(-6)}` }),
    ...(commandId ? { commandId } : {}),
  });
}

// ---------- a load ----------

const field = (fieldKey: string, column: string, transform: Transform): PlanField => ({
  to: { fieldKey },
  from: { column },
  transform,
  onError: 'skip_value',
});
const TEXT: Transform = { kind: 'text' };
const OWNER: PlanField = {
  to: { system: 'ownerId' },
  from: { column: 'Owner' },
  transform: { kind: 'user', by: 'sourceId' },
  onError: 'skip_value',
};
const object = (source: string, typeKey: string, fields: PlanField[]): PlanObject => ({
  source,
  target: { typeKey },
  sourceId: 'Id',
  match: { by: 'link' },
  fields,
});
const THINGS = object('things', 'x_thing', [
  field('x_name', 'Name', TEXT),
  field('x_mail', 'Mail', TEXT),
  field('x_tel', 'Tel', { kind: 'phone' }),
  field('x_score', 'Score', { kind: 'number', decimal: '.' }),
  OWNER,
]);
const FIRMS = object('firms', 'x_firm', [
  field('x_name', 'Name', TEXT),
  field('x_parent', 'Parent', { kind: 'reference', object: 'firms', by: 'sourceId' }),
]);
const COLUMNS: Record<string, string[]> = {
  things: ['Id', 'Name', 'Mail', 'Tel', 'Score', 'Owner'],
  firms: ['Id', 'Name', 'Parent'],
};
type Cells = (string | null)[];
/** A thing: its id, then the other cells, empty where none is given. */
const thing = (id: string, name = `Thing ${id}`, more: Partial<Record<string, string>> = {}) => [
  id,
  name,
  more.Mail ?? '',
  more.Tel ?? '',
  more.Score ?? '',
  more.Owner ?? '',
];
interface Load {
  projectId: string;
  runId: string;
  object: PlanObject;
  after: number;
}

async function newProject(o: PlanObject, options: JsonObject = {}): Promise<string> {
  const projectId = newId();
  await sql(
    ws,
    `insert into tenant.intake_projects (tenant_id, id, name, owner_user_id, source_kind, plan, options)
     values ($1::uuid, $2::uuid, 'Old system', $3::uuid, 'files', $4::jsonb, $5::jsonb)`,
    [
      projectId,
      idOfUser(ME),
      JSON.stringify({ version: 1, objects: [o] }),
      JSON.stringify(options),
    ],
  );
  return projectId;
}
const planOf = async (projectId: string): Promise<{ plan: IntakePlan; options: JsonObject }> => {
  const [row] = await sql<{ plan: IntakePlan; options: JsonObject }>(
    ws,
    'select plan, options from tenant.intake_projects where tenant_id = $1::uuid and id = $2::uuid',
    [projectId],
  );
  return row as { plan: IntakePlan; options: JsonObject };
};
/** Stages the rows and gives each its key, its outcome and its record, as collect and preview do. */
async function preview(projectId: string, o: PlanObject, rows: Cells[]) {
  for (const table of ['keys', 'rows', 'objects']) {
    await sql(
      ws,
      `delete from tenant.intake_${table} where tenant_id = $1::uuid and project_id = $2::uuid`,
      [projectId],
    );
  }
  await sql(
    ws,
    `with rows as (
       insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
       select $1::uuid, $2::uuid, 1, r.n, r.cells
         from jsonb_array_elements($5::jsonb) with ordinality as r(cells, n))
     insert into tenant.intake_objects
       (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, profiles, state)
     values ($1::uuid, $2::uuid, 1, $3, $3, $4::jsonb, '', 0, '[]', 'ready')`,
    [projectId, o.source, JSON.stringify(COLUMNS[o.source]), JSON.stringify(rows)],
  );
  const given = await planOf(projectId);
  const ctx = await rowContext({
    ...{ db: ws.db, projectId, plan: given.plan, options: given.options },
    access: await accessOf(ME),
  });
  await inChange(ws, (tx) => writeKeys(tx, ctx, o, { after: 0, limit: 5_000 }));
  await sql(
    ws,
    `update tenant.intake_rows r
        set record_id = coalesce((select l.record_id from tenant.intake_links l
                                   where l.tenant_id = r.tenant_id and l.project_id = r.project_id
                                     and l.source_object = $3 and l.source_key = r.source_key),
                                 gen_random_uuid()), outcome = 'create'
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid`,
    [projectId, o.source],
  );
  const staged = await sql<IntakeRow>(
    ws,
    `select row_no as "rowNo", source_key as "sourceKey", cells from tenant.intake_rows
      where tenant_id = $1::uuid and project_id = $2::uuid order by row_no`,
    [projectId],
  );
  await loadRows(ctx, o, staged);
  const outcomes = staged.map((row) => {
    const { link, record } = linkedOf(ctx, o, row);
    const action = link ? 'update' : 'create';
    const { outcome } = outcomeOf({
      prepared: prepareRow(ctx, o, row, 1, action),
      later: prepareRow(ctx, o, row, 2, action),
      ...{ link, record, hash: hashOfRow(ctx, o, row), onChangedHere: 'skip' },
    });
    return outcome;
  });
  await sql(
    ws,
    `update tenant.intake_rows r set outcome = g.outcome
       from unnest($3::text[]) with ordinality as g(outcome, n)
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.row_no = g.n`,
    [projectId, outcomes],
  );
  return { outcomes, hashes: staged.map((row) => hashOfRow(ctx, o, row)) };
}
/** A load of what is previewed, at work, with its mark. */
async function startLoad(projectId: string, o: PlanObject, cursor?: JsonObject): Promise<Load> {
  await sql(
    ws,
    `update tenant.intake_runs set state = 'done', batch_import_id = null
      where tenant_id = $1::uuid and project_id = $2::uuid and state = 'running'`,
    [projectId],
  );
  const { plan } = await planOf(projectId);
  const mark = await ws.db.read((tx) => loadMark(tx, projectId));
  const runId = await addRun(ws, {
    ...{ projectId, kind: 'load', state: 'running' },
    plan: { plan: JSON.parse(JSON.stringify(plan)), version: 1 },
    cursor: cursor ?? { [LOAD_MARK]: mark },
  });
  return { projectId, runId, object: o, after: 0 };
}
const jobOf = () => ({
  ...{ db: ws.db, tenantId: ws.tenantId, idempotencyKey: `intake.load:${newId()}` },
});
/** The next batch handed over as the load does it; null when nothing is left. */
async function handNext(load: Load, pass: 1 | 2 = 1) {
  const { projectId, runId } = load;
  const { plan, options } = await planOf(projectId);
  const run = { projectId, runId, plan, options, after: load.after };
  const batch = await prepareBatch(jobOf(), run, load.object, pass);
  if (!batch) return null;
  load.after = batch.after;
  const importId = await inChange(ws, async (tx) => {
    const made = await handOver(tx, run, batch);
    await tx.query(
      `update tenant.intake_runs set batch_import_id = $3::uuid
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, runId, made.importId],
    );
    return made.importId;
  });
  return { batch, importId };
}
async function handed(load: Load, pass: 1 | 2 = 1): Promise<{ batch: Batch; importId: string }> {
  const next = await handNext(load, pass);
  if (!next) throw new Error('no batch');
  return next;
}
/** A load of these rows in a project of its own, with its first batch handed over. */
async function loaded(rows: Cells[], o = THINGS, options: JsonObject = {}) {
  const projectId = await newProject(o, options);
  await preview(projectId, o, rows);
  const load = await startLoad(projectId, o);
  return { ...load, ...(await handed(load)) };
}
/** T06C's real job until nothing is left to do. */
async function write(): Promise<void> {
  const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  expect(ran.filter(({ outcome }) => outcome === 'failed')).toEqual([]);
}
type Entry = { row: number; field: string | null; message: string };
const entry = (row: number, message: string, field: string | null = null): Entry => ({
  row,
  field,
  message,
});
/** The import as its job, its sweep or a restore leaves it, `ago` milliseconds after its end. */
const ended = (importId: string, status: string, errors: Entry[] = [], ago = 60_000) =>
  sql(
    ws,
    `with gone as (delete from tenant.import_chunks
                    where tenant_id = $1::uuid and import_id = $2::uuid)
     update tenant.imports
        set status = $3, errors = $4::jsonb, finished_at = now() - $5::int * interval '1 ms'
      where tenant_id = $1::uuid and id = $2::uuid`,
    [importId, status, JSON.stringify(errors), ago],
  );
/** Writes a row of the batch as the import does: the owner, with the command id of the row. */
const writeRow = async ({ batch }: { batch: Batch }, n: number, mail = ME): Promise<void> => {
  const { commandId, recordId } = batch.rows[n] as Batch['rows'][0];
  if (batch.mode === 'create') await make(recordId, { mail, commandId, typeId: batch.typeId });
  else await edit(recordId, mail, commandId, batch.typeId);
};
const settleBatch = async (load: Pick<Load, 'projectId' | 'runId'>, importId: string) =>
  settleImport(ws.db, actor, load.runId, importId, { knownOf: await knownOf(jobOf(), load) });
/** Hands over, writes and settles until the pass has nothing left. */
async function loadAll(load: Load, pass: 1 | 2 = 1) {
  const ends: Awaited<ReturnType<typeof settleImport>>[] = [];
  load.after = 0;
  for (let next = await handNext(load, pass); next; next = await handNext(load, pass)) {
    await write();
    ends.push(await settleBatch(load, next.importId));
  }
  return ends;
}
const setRun = ({ runId }: Pick<Load, 'runId'>, state: string) =>
  sql(ws, 'update tenant.intake_runs set state = $3 where tenant_id = $1::uuid and id = $2::uuid', [
    runId,
    state,
  ]);

/** The ledger as `[key, state, action, version]`. */
const ledger = async ({ runId }: Pick<Load, 'runId'>) =>
  (await ledgerOf(ws.db, runId)).map((r) => [r.sourceKey, r.state, r.action, r.version]);
const statesOf = async (load: Pick<Load, 'runId'>) =>
  (await ledger(load)).map(([, state]) => state);
/** The staged rows as `[result, reason, codes of their issues]`. */
const staged = async ({ projectId }: Pick<Load, 'projectId'>) =>
  (
    await sql<{ result: string | null; reason: string | null; issues: { code: string }[] }>(
      ws,
      `select result, reason, issues from tenant.intake_rows
        where tenant_id = $1::uuid and project_id = $2::uuid order by row_no`,
      [projectId],
    )
  ).map(({ result, reason, issues }) => [result, reason, issues.map(({ code }) => code)]);
interface Link {
  key: string;
  recordId: string;
  version: number;
  hash: string | null;
  owner: string | null;
  runId: string;
}
const links = ({ projectId }: Pick<Load, 'projectId'>) =>
  sql<Link>(
    ws,
    `select source_key as key, record_id::text as "recordId", record_version as version,
            content_hash as hash, source_owner as owner, run_id::text as "runId"
       from tenant.intake_links where tenant_id = $1::uuid and project_id = $2::uuid
      order by source_key`,
    [projectId],
  );
const hashesOf = async (load: Pick<Load, 'projectId'>) => (await links(load)).map((l) => l.hash);
const versionsOf = async (recordId: string) =>
  (
    await sql<{ version: number }>(
      ws,
      `select version from tenant.record_versions
        where tenant_id = $1::uuid and record_id = $2::uuid order by version`,
      [recordId],
    )
  ).map(({ version }) => version);
const batchOf = async ({ runId }: Pick<Load, 'runId'>) =>
  (
    await sql<{ id: string | null }>(
      ws,
      `select batch_import_id::text as id from tenant.intake_runs
        where tenant_id = $1::uuid and id = $2::uuid`,
      [runId],
    )
  )[0]?.id;
const NOTHING = { written: 0, refused: 0 };
const WAIT = { done: false, ...NOTHING };

// ---------- the errors of an import ----------

describe('errorsOfImport', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => entry(i + 2, `code_${i}`));
  const LINES = (n: number) =>
    new Map(Array.from({ length: n }, (_, i): [number, string[]] => [i, [`code_${i}`]]));

  it.each<[string, Entry[], string | null, Map<number, string[]>]>([
    ['nothing', [], null, new Map()],
    ['`no_access` at row 0', [entry(0, 'no_access')], 'no_access', new Map()],
    ['`forbidden` at row 1', [entry(1, 'forbidden')], 'forbidden', new Map()],
    [
      'several columns of the header, the first of them',
      [entry(1, 'unknown_column', 'x_a'), entry(1, 'duplicate_column', 'x_b')],
      'unknown_column',
      new Map(),
    ],
    [
      '`rows_missing` after 99 errors of rows, though it names a row',
      [...rows(99), entry(101, 'rows_missing')],
      'rows_missing',
      LINES(99),
    ],
    ['`restored` after 99 errors', [...rows(99), entry(0, 'restored')], 'restored', LINES(99)],
    ['`restored` as entry 101', [...rows(100), entry(0, 'restored')], 'restored', LINES(100)],
    ['100 errors of rows and no end: `expired`, not told', rows(100), null, LINES(100)],
  ])('failed with %s', (_, errors, code, lines) => {
    expect(errorsOfImport('failed', errors)).toEqual({ code, rows: lines });
  });

  it('collects every code of a row, whose entries need not stand together', () => {
    const errors = [entry(3, 'required', 'x_name'), entry(5, 'not_unique'), entry(3, 'too_long')];
    const lines = new Map([
      [1, ['required', 'too_long']],
      [3, ['not_unique']],
    ]);
    for (const status of ['done', 'cancelled', 'failed']) {
      expect(errorsOfImport(status, errors)).toEqual({ code: null, rows: lines });
    }
  });
});

// ---------- the batch of a load at work ----------

describe('settleImport', () => {
  it('250 refused rows of one batch each end with their own reason, past the 100 errors', async () => {
    const LONG = 'x'.repeat(501);
    const rows = Array.from({ length: 253 }, (_, i) => {
      if (i % 100 === 50) return thing(`${i}`);
      const more = i % 5 === 0 ? { Mail: LONG } : {};
      return thing(`${i}`, i % 2 === 0 ? '' : LONG, more);
    });
    const load = await loaded(rows);
    expect(load.batch.rows).toHaveLength(253);
    await write();
    const first = await settleBatch(load, load.importId);
    expect(first).toMatchObject({ done: true, status: 'done', code: null, written: 3 });
    // 100 entries, some rows with two: fewer rows than entries, and all others go on.
    expect(first.refused).toBeGreaterThan(80);
    expect(first.refused).toBeLessThan(100);
    expect(first.open).toBe(250 - first.refused);
    const rest = await loadAll(load);
    expect(rest.length).toBeLessThanOrEqual(3);
    expect(rest.at(-1)?.open).toBe(0);
    const total = [first, ...rest].reduce((n, end) => n + end.refused, 0);
    expect(total).toBe(250);
    expect(await staged(load)).toEqual(
      rows.map(([, name, mail], i) => {
        if (i % 100 === 50) return ['created', null, []];
        const codes = [name === '' ? 'required' : 'too_long', ...(mail === '' ? [] : ['too_long'])];
        return [
          'skipped',
          expect.stringMatching(/^(required|too_long)$/),
          expect.arrayContaining(codes),
        ];
      }),
    );
    // The reason is the first of the row's codes, and each issue names its field.
    const [row] = await sql<{ reason: string; issues: unknown }>(
      ws,
      `select reason, issues from tenant.intake_rows
        where tenant_id = $1::uuid and project_id = $2::uuid and row_no = 2`,
      [load.projectId],
    );
    expect(row).toEqual({ reason: 'too_long', issues: [{ field: 'x_name', code: 'too_long' }] });
    expect(await links(load)).toHaveLength(3);
  }, 60_000);

  it('written, refused and open in one import; the open row keeps its ids, the run its batch', async () => {
    const load = await loaded(['1', '2', '3', '4'].map((id) => thing(id)));
    const before = await ledgerOf(ws.db, load.runId);
    await writeRow(load, 0);
    await ended(load.importId, 'done', [
      entry(3, 'not_unique', 'x_name'),
      entry(4, 'conflict'),
      entry(3, 'required', 'x_tel'),
    ]);
    const end = { done: true, status: 'done', code: null, written: 1, refused: 2, open: 1 };
    expect(await settleBatch(load, load.importId)).toEqual(end);
    expect(await ledger(load)).toEqual([
      ['i:1', 'written', 'create', 1],
      ['i:2', 'refused', null, null],
      ['i:3', 'refused', null, null],
      ['i:4', 'open', null, null],
    ]);
    const now = await ledgerOf(ws.db, load.runId);
    expect(now.map((r) => [r.commandId, r.recordId])).toEqual(
      before.map((r) => [r.commandId, r.recordId]),
    );
    expect(await staged(load)).toEqual([
      ['created', null, []],
      ['skipped', 'not_unique', ['not_unique', 'required']],
      ['skipped', 'conflict', ['conflict']],
      [null, null, []],
    ]);
    expect((await links(load)).map((l) => [l.key, l.version, l.runId])).toEqual([
      ['i:1', 1, load.runId],
    ]);
    expect(await batchOf(load)).toBe(load.importId);
    const { projectId, runId, importId } = load;
    expect(
      (await logOf(ws, runId)).filter((l) => l.name === 'intake.run.settle').map((l) => l.detail),
    ).toEqual([{ projectId, runId, importId, written: 1, refused: 2, open: 1 }]);

    // The turn was cut off before it handed on, and comes again: the open row is not closed.
    expect(await settleBatch(load, load.importId)).toEqual({ ...end, ...NOTHING, open: 0 });
    expect((await statesOf(load)).at(-1)).toBe('open');
    // The next batch takes it with the command id it has.
    const next = await handed(load);
    expect(next.batch.rows.map((r) => r.commandId)).toEqual([before[3]?.commandId]);
    await write();
    expect(await settleBatch(load, next.importId)).toMatchObject({ written: 1, open: 0 });
  });

  it('a batch that ended `done` and settled nothing closes its rows at once', async () => {
    const load = await loaded(['1', '2'].map((id) => thing(id)));
    await ended(load.importId, 'done');
    const end = { done: true, status: 'done', code: null, written: 0, refused: 2, open: 0 };
    expect(await settleBatch(load, load.importId)).toEqual(end);
    expect(await statesOf(load)).toEqual(['refused', 'refused']);
    expect(await staged(load)).toEqual([
      ['skipped', 'not_written', []],
      ['skipped', 'not_written', []],
    ]);
    expect(await handNext(load)).toBeNull();
  });

  it.each<[string, string, Entry[], string | null]>([
    ['its chunks were gone', 'failed', [entry(3, 'rows_missing')], 'rows_missing'],
    ['the person left', 'failed', [entry(0, 'no_access')], 'no_access'],
    ['somebody cancelled it', 'cancelled', [], null],
    ['it expired', 'failed', [entry(0, 'expired')], 'expired'],
  ])(
    'one that ended because %s: every row is open, none is named',
    async (_, status, errors, code) => {
      const load = await loaded(['1', '2'].map((id) => thing(id)));
      await ended(load.importId, status, errors);
      const end = { done: true, status, code, written: 0, refused: 0, open: 2 };
      expect(await settleBatch(load, load.importId)).toEqual(end);
      expect(await statesOf(load)).toEqual(['open', 'open']);
      expect(await staged(load)).toEqual([
        [null, null, []],
        [null, null, []],
      ]);
    },
  );

  it('nothing is settled while the import is at work, or was ended a moment ago by somebody else', async () => {
    const load = await loaded([thing('1')]);
    await writeRow(load, 0);
    const none = { done: false, ...NOTHING, open: 0 };
    expect(await settleBatch(load, load.importId)).toEqual({
      ...none,
      ...{ status: 'queued', code: null },
    });
    for (const [status, errors, code] of [
      ['cancelled', [], null],
      ['failed', [entry(0, 'expired')], 'expired'],
      ['failed', [entry(0, 'restored')], 'restored'],
    ] as const) {
      await ended(load.importId, status, [...errors], 0);
      expect(await settleBatch(load, load.importId)).toEqual({ ...none, status, code });
    }
    // Still `handed`: a row written now is the import's for whoever asks the mark.
    expect(await statesOf(load)).toEqual(['handed']);
    await ended(load.importId, 'failed', [entry(0, 'restored')], CANCELLED_WRITES_MS + 1000);
    expect(await settleBatch(load, load.importId)).toMatchObject({ done: true, written: 1 });
  });

  it('only the batch of a run at work: an ended run or another batch is `run_ended`', async () => {
    const load = await loaded([thing('1')]);
    await write();
    await setRun(load, 'failed');
    await expect(settleBatch(load, load.importId)).rejects.toMatchObject({ reason: 'run_ended' });
    await setRun(load, 'running');
    await sql(
      ws,
      `update tenant.intake_runs set batch_import_id = null
        where tenant_id = $1::uuid and id = $2::uuid`,
      [load.runId],
    );
    await expect(settleBatch(load, load.importId)).rejects.toMatchObject({ reason: 'run_ended' });
    expect(await statesOf(load)).toEqual(['handed']);
  });

  it('two settlers at once settle each row once', async () => {
    const load = await loaded(['1', '2', '3'].map((id) => thing(id)));
    await writeRow(load, 0);
    await writeRow(load, 1);
    await ended(load.importId, 'done', [entry(4, 'conflict')]);
    const ends = await Promise.all([
      settleBatch(load, load.importId),
      settleBatch(load, load.importId),
      settleRun(ws.db, actor, load.runId),
    ]);
    expect(ends.reduce((n, end) => n + end.written, 0)).toBe(2);
    expect(ends.reduce((n, end) => n + end.refused, 0)).toBe(1);
    expect(await statesOf(load)).toEqual(['written', 'written', 'refused']);
    expect((await links(load)).map((l) => l.version)).toEqual([1, 1]);
  });
});

// ---------- the history before the errors ----------

describe('a row named `id_taken`', () => {
  it('is written when the history knows its command id, and refused for good when it does not', async () => {
    const load = await loaded([thing('1'), thing('2')]);
    // The first was written by a slice whose progress was lost, and the log forgot the id since.
    await writeRow(load, 0);
    // The id of the second is that of a record somebody else made.
    const taken = load.batch.rows[1]?.recordId as string;
    await make(taken, { mail: OTHER });
    await sql(ws, 'delete from tenant.command_log where tenant_id = $1::uuid');
    await write();
    const [made] = await sql<{ errors: Entry[] }>(
      ws,
      'select errors from tenant.imports where tenant_id = $1::uuid and id = $2::uuid',
      [load.importId],
    );
    expect(made?.errors.map((e) => [e.row, e.message])).toEqual([
      [2, 'id_taken'],
      [3, 'id_taken'],
    ]);
    const end = await settleBatch(load, load.importId);
    expect(end).toMatchObject({ written: 1, refused: 1, open: 0 });
    expect(await ledger(load)).toEqual([
      ['i:1', 'written', 'create', 1],
      ['i:2', 'refused', null, null],
    ]);
    expect(await staged(load)).toEqual([
      ['created', null, []],
      ['skipped', 'id_taken', ['id_taken']],
    ]);
    expect((await links(load)).map((l) => l.key)).toEqual(['i:1']);
    expect(await handNext(load), 'not handed over again').toBeNull();
    expect(await versionsOf(taken)).toEqual([1]);
  });

  it('the same at the end of a run', async () => {
    const load = await loaded([thing('1'), thing('2')]);
    await writeRow(load, 0);
    await ended(load.importId, 'done', [entry(2, 'id_taken', 'id'), entry(3, 'id_taken', 'id')]);
    await setRun(load, 'failed');
    expect(await settleRun(ws.db, actor, load.runId)).toEqual({
      done: true,
      written: 1,
      refused: 1,
    });
    expect(await staged(load)).toEqual([
      ['created', null, []],
      ['skipped', 'id_taken', ['id_taken']],
    ]);
  });
});

// ---------- whose write it was ----------

describe('only the import’s own write counts', () => {
  /** Settles the load as a turn does, or as the end of its run. */
  const ways = ['a load at work', 'settleRun'] as const;
  const settleAs = async (way: (typeof ways)[number], load: Load & { importId: string }) => {
    if (way === 'a load at work') return settleBatch(load, load.importId);
    await setRun(load, 'failed');
    return settleRun(ws.db, actor, load.runId);
  };

  it.each(ways)('%s: not a colleague’s, made with the id of a row never written', async (way) => {
    const load = await loaded([thing('1'), thing('2')]);
    await writeRow(load, 0);
    await writeRow(load, 1, OTHER);
    await ended(load.importId, 'done');
    // The mark says the same of the two, while the rows are handed over.
    const marks = load.batch.rows.map(({ recordId: id }) =>
      importMarkOf(ws.db, { typeId: THING, id, version: 1 }),
    );
    expect((await Promise.all(marks)).map((mark) => mark?.runId)).toEqual([load.runId, undefined]);
    expect(await settleAs(way, load)).toMatchObject({ written: 1 });
    const state = way === 'settleRun' ? 'refused' : 'open';
    expect(await statesOf(load)).toEqual(['written', state]);
    expect((await links(load)).map((l) => l.key)).toEqual(['i:1']);
  });

  it.each(ways)('%s: of a batch of new rows version 1 alone', async (way) => {
    const load = await loaded([thing('1'), thing('2')]);
    await writeRow(load, 0);
    // The owner themselves changes a record that stands there under the id of the second row.
    const { commandId, recordId } = load.batch.rows[1] as Batch['rows'][0];
    await make(recordId, { mail: OTHER });
    await edit(recordId, ME, commandId);
    await ended(load.importId, 'done');
    expect(await importMarkOf(ws.db, { typeId: THING, id: recordId, version: 2 })).toBeNull();
    expect(await settleAs(way, load)).toMatchObject({ written: 1 });
    expect((await links(load)).map((l) => l.key)).toEqual(['i:1']);
  });
});

// ---------- a run that is over ----------

describe('settleRun', () => {
  it('a stalled run: three rows end with the reason their import named, the others `not_reached`', async () => {
    const load = await loaded(['1', '2', '3', '4', '5'].map((id) => thing(id)));
    await writeRow(load, 4);
    await ended(load.importId, 'failed', [
      entry(2, 'required', 'x_name'),
      entry(3, 'not_unique'),
      entry(4, 'conflict'),
      entry(4, 'too_long', 'x_tel'),
      entry(5, 'rows_missing'),
    ]);
    await setRun(load, 'failed');
    expect(await settleRun(ws.db, actor, load.runId)).toEqual({
      done: true,
      written: 1,
      refused: 4,
    });
    expect(await staged(load)).toEqual([
      ['skipped', 'required', ['required']],
      ['skipped', 'not_unique', ['not_unique']],
      ['skipped', 'conflict', ['conflict', 'too_long']],
      ['skipped', 'not_reached', []],
      ['created', null, []],
    ]);
  });

  const FULL = Array.from({ length: 100 }, () => entry(2, 'required'));
  it.each<[string, Entry[]]>([
    ['`expired`', [entry(0, 'expired')]],
    ['expired behind 100 entries, without a code', FULL],
    ['`restored`', [entry(0, 'restored')]],
    ['`restored` as entry 101', [...FULL, entry(0, 'restored')]],
  ])('waits for an import that was ended from outside: %s', async (_, errors) => {
    const load = await loaded([thing('1'), thing('2')]);
    await setRun(load, 'failed');
    await ended(load.importId, 'failed', errors, 0);
    expect(await settleRun(ws.db, actor, load.runId)).toEqual(WAIT);
    await ended(load.importId, 'failed', errors, CANCELLED_WRITES_MS - 5000);
    expect(await settleRun(ws.db, actor, load.runId)).toEqual(WAIT);
    expect(await statesOf(load)).toEqual(['handed', 'handed']);
    // A slice that was at work wrote the second row meanwhile.
    await writeRow(load, 1);
    await ended(load.importId, 'failed', errors, CANCELLED_WRITES_MS + 1000);
    expect(await settleRun(ws.db, actor, load.runId)).toEqual({
      done: true,
      written: 1,
      refused: 1,
    });
    expect(await statesOf(load)).toEqual(['refused', 'written']);
  });

  it.each([
    [0, 'no_access'],
    [1, 'not_found'],
    [1, 'forbidden'],
    [3, 'rows_missing'],
    [1, 'duplicate_column'],
    [1, 'unknown_column'],
  ])('does not wait for one that ended itself: row %i, `%s`', async (row, code) => {
    const load = await loaded([thing('1')]);
    await setRun(load, 'failed');
    await ended(load.importId, 'failed', [entry(row, code)], 0);
    expect(await settleRun(ws.db, actor, load.runId)).toEqual({
      done: true,
      written: 0,
      refused: 1,
    });
  });
});

// ---------- TIMPS1-F5: with the real job at work ----------

describe('TIMPS1-F5: the import is ended in the middle of a slice', () => {
  /** Runs the slice of the import; after its first row `between` runs. */
  async function slice(importId: string, between: () => Promise<void>): Promise<void> {
    hooks.afterWrite = async () => {
      hooks.afterWrite = null;
      await between();
    };
    const event = {
      ...{ id: newId(), topic: RECORDS_IMPORT_TOPIC, payload: { importId } },
      createdAt: new Date(),
    };
    await runImport(contextOf(event));
    expect(hooks.afterWrite, 'the slice wrote its first row').toBeNull();
  }
  const contextOf = (event: JobContext['event']): JobContext => ({
    ...{ job: 'records.import', tenantId: ws.tenantId, attempt: 1, lastAttempt: false },
    ...{ signal: new AbortController().signal, db: ws.db, actor, event },
    idempotencyKey: `records.import:${event.id}`,
    commit: (change) => commitChange(ws.db, change),
  });

  it.each<[string, (importId: string) => Promise<unknown>]>([
    [
      'its sweep',
      async (importId) => {
        await sql(
          ws,
          `update tenant.imports set created_at = now() - interval '8 days'
            where tenant_id = $1::uuid and id = $2::uuid`,
          [importId],
        );
        const event = { id: newId(), topic: 'x', payload: {}, createdAt: new Date() };
        expect(await sweepImports(contextOf(event))).toMatchObject({ expired: 1 });
      },
    ],
    // As `stopImports` of server-admin/src/restore/swap.ts leaves it.
    ['the restore hook', (importId) => ended(importId, 'failed', [entry(0, 'restored')], 0)],
  ])('by %s: the rows written after it are waited for and linked', async (_, end) => {
    const load = await loaded(['1', '2', '3'].map((id) => thing(id)));
    const seen: unknown[] = [];
    await slice(load.importId, async () => {
      await setRun(load, 'failed');
      await end(load.importId);
      seen.push(
        await settleRun(ws.db, actor, load.runId),
        await settleEarlier(ws.db, actor, load.projectId),
      );
    });
    expect(seen).toEqual([WAIT, 'wait']);
    for (const { recordId } of load.batch.rows) expect(await versionsOf(recordId)).toEqual([1]);
    expect(await settleRun(ws.db, actor, load.runId)).toEqual(WAIT);
    await sql(
      ws,
      `update tenant.imports set finished_at = finished_at - interval '1 minute'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [load.importId],
    );
    expect(await settleRun(ws.db, actor, load.runId)).toEqual({
      done: true,
      written: 3,
      refused: 0,
    });
    expect((await links(load)).map((l) => l.key)).toEqual(['i:1', 'i:2', 'i:3']);
  });

  it('by a restore that takes it away with its ledger: the job ends, nobody waits, no link', async () => {
    const load = await loaded(['1', '2', '3'].map((id) => thing(id)));
    await slice(load.importId, async () => {
      await setRun(load, 'failed');
      for (const [table, column] of [
        ['import_chunks', 'import_id'],
        ['imports', 'id'],
        ['intake_writes', 'import_id'],
      ]) {
        await sql(
          ws,
          `delete from tenant.${table} where tenant_id = $1::uuid and ${column} = $2::uuid`,
          [load.importId],
        );
      }
      expect(await settleRun(ws.db, actor, load.runId)).toEqual({ done: true, ...NOTHING });
      expect(await settleEarlier(ws.db, actor, load.projectId)).toBe('none');
    });
    // The limit that stays: the slice wrote its other rows, and nobody knows them.
    expect(await versionsOf(load.batch.rows[2]?.recordId as string)).toEqual([1]);
    expect(await settleRun(ws.db, actor, load.runId)).toEqual({ done: true, ...NOTHING });
    expect(await settleEarlier(ws.db, actor, load.projectId)).toBe('none');
    expect(await links(load)).toEqual([]);
  });
});

// ---------- what a link remembers ----------

describe('the hash of a link', () => {
  const ROWS = [thing('1', 'One', { Tel: '070-123 45 67' }), thing('2', 'Two')];
  const SE = { defaultCountry: 'SE' };

  it('is that of the row as a create: a new and an updated row with the same cells have the same', async () => {
    const load = await loaded(ROWS, THINGS, SE);
    await write();
    await settleBatch(load, load.importId);
    const created = await hashesOf(load);
    expect(created).toEqual([expect.stringMatching(/^[0-9a-f]{64}$/), expect.any(String)]);
    expect(created[0]).not.toBe(created[1]);
    // The same file again is unchanged, although an update would hand over the empty score.
    expect((await preview(load.projectId, THINGS, ROWS)).outcomes).toEqual([
      'unchanged',
      'unchanged',
    ]);

    // A changed file, and then the first one again: the same rows, now written as updates.
    const other = [thing('1', 'Uno', { Tel: '070-123 45 67' }), thing('2', 'Due')];
    for (const rows of [other, ROWS]) {
      expect((await preview(load.projectId, THINGS, rows)).outcomes).toEqual(['update', 'update']);
      const again = await startLoad(load.projectId, THINGS);
      const next = await handed(again);
      expect([next.batch.mode, next.batch.header]).toEqual([
        'upsert',
        expect.arrayContaining(['x_score']),
      ]);
      await write();
      expect(await settleBatch(again, next.importId)).toMatchObject({ written: 2 });
    }
    expect(await hashesOf(load)).toEqual(created);
    expect((await links(load)).map((l) => l.version)).toEqual([3, 3]);
  });

  /** A batch that is written, and `between` before it is settled; the hashes of its two links. */
  async function hashesAfter(between: (load: Load) => Promise<unknown>, cursor?: JsonObject) {
    const projectId = await newProject(THINGS, SE);
    await preview(projectId, THINGS, ROWS);
    const load = await startLoad(projectId, THINGS, cursor);
    const { importId } = await handed(load);
    await write();
    await between(load);
    expect(await settleBatch(load, importId)).toMatchObject({ written: 2 });
    return hashesOf(load);
  }
  const setOptions = ({ projectId }: Load, options: JsonObject) =>
    sql(
      ws,
      `update tenant.intake_projects set options = $3::jsonb
        where tenant_id = $1::uuid and id = $2::uuid`,
      [projectId, JSON.stringify(options)],
    );
  /** A run of `kind` that ended before the load, or, with `later`, began after it. */
  const addOther = async ({ projectId, runId }: Load, kind: 'collect' | 'preview') => {
    await setRun({ runId }, 'done');
    await addRun(ws, { projectId, kind, state: 'done' });
    await setRun({ runId }, 'running');
  };
  const GIVEN = [expect.any(String), expect.any(String)];

  it('is given while all is as the load began, whatever else of the project changes', async () => {
    expect(await hashesAfter(async () => {})).toEqual(GIVEN);
    const more = { ...SE, setsOff: ['workflows'], onChangedHere: 'overwrite' };
    expect(await hashesAfter((load) => setOptions(load, more))).toEqual(GIVEN);
  });

  it.each<[string, (load: Load) => Promise<unknown>]>([
    [
      'the plan changed',
      ({ projectId }) =>
        sql(
          ws,
          `update tenant.intake_projects set plan = $3::jsonb
            where tenant_id = $1::uuid and id = $2::uuid`,
          [
            projectId,
            JSON.stringify({
              version: 1,
              objects: [{ ...THINGS, fields: THINGS.fields.slice(0, 2) }],
            }),
          ],
        ),
    ],
    ['the default country changed', (load) => setOptions(load, { defaultCountry: 'NO' })],
    ['a default currency was set', (load) => setOptions(load, { ...SE, defaultCurrency: 'SEK' })],
    ['the zone was set', (load) => setOptions(load, { ...SE, zone: 'Europe/Oslo' })],
    ['a new collect ran', (load) => addOther(load, 'collect')],
    ['a new preview judged the rows anew', (load) => addOther(load, 'preview')],
  ])('is null once %s: the next import writes', async (_, between) => {
    expect(await hashesAfter(between)).toEqual([null, null]);
  });

  it('is null for a run without a mark, and one with a mark that is none', async () => {
    expect(await hashesAfter(async () => {}, {})).toEqual([null, null]);
    expect(await hashesAfter(async () => {}, { [LOAD_MARK]: 'x' })).toEqual([null, null]);
  });

  it('is made with the rights of this moment, as the batch is, not with those a cache still has', async () => {
    const load = await loaded(ROWS, THINGS, SE);
    await write();
    const { projectId } = load;
    const { plan, options } = await planOf(projectId);
    // The shared caches know the role that may write every field now.
    const before = await rowContext({
      ...{ db: ws.db, projectId, plan, options },
      access: await accessOf(ME),
    });
    const rows = [{ rowNo: 1, sourceKey: 'i:1', cells: ROWS[0] as Cells }];
    await loadRows(before, THINGS, rows);
    const withTel = hashOfRow(before, THINGS, rows[0] as IntakeRow);
    await setUserRoles(ws.db, actor, idOfUser(ME), [NO_TEL]);
    try {
      expect(await settleBatch(load, load.importId)).toMatchObject({ written: 2 });
    } finally {
      await setUserRoles(ws.db, actor, idOfUser(ME), [ROLE]);
    }
    const [hash] = await hashesOf(load);
    expect(hash).toEqual(expect.any(String));
    expect(hash).not.toBe(withTel);
  });

  it('the mark holds the options that change a cell and the newest collect, and survives the cursor', async () => {
    const zone = 'Europe/Stockholm';
    const options = { ...SE, zone, setsOff: ['workflows'], onChangedHere: 'skip' };
    const projectId = await newProject(THINGS, options);
    const marked = () => ws.db.read((tx) => loadMark(tx, projectId));
    expect(await marked()).toEqual({ options: { ...SE, zone }, collectRunId: null });
    await addRun(ws, { projectId, kind: 'collect', state: 'done' });
    const collectRunId = await addRun(ws, { projectId, kind: 'collect', state: 'failed' });
    await addRun(ws, { projectId, kind: 'preview', state: 'done' });
    const mark = await marked();
    expect(mark).toEqual({ options: { ...SE, zone }, collectRunId });
    expect(markOf(JSON.parse(JSON.stringify({ [LOAD_MARK]: mark, done: 3 })))).toEqual(mark);
    for (const cursor of [{}, { [LOAD_MARK]: null }, { [LOAD_MARK]: { options: {} } }]) {
      expect(markOf(cursor as JsonObject)).toBeNull();
    }
  });
});

describe('a table that refers to itself', () => {
  const ROWS = [
    ['1', 'Mother', ''],
    ['2', 'Daughter', '1'],
  ];
  /** Pass 1 of the load is written and settled. */
  async function firstPass(rows: Cells[] = ROWS) {
    const load = await loaded(rows, FIRMS);
    await write();
    await settleBatch(load, load.importId);
    load.after = 0;
    return load;
  }

  it('the pass that is written last sets the hash: null until then', async () => {
    const load = await firstPass();
    expect(await hashesOf(load)).toEqual([expect.any(String), null]);
    expect(await loadAll(load, 2)).toMatchObject([{ written: 1, refused: 0, open: 0 }]);
    const { hashes, outcomes } = await preview(load.projectId, FIRMS, ROWS);
    expect(outcomes).toEqual(['unchanged', 'unchanged']);
    expect(await hashesOf(load)).toEqual(hashes);
    expect((await links(load)).map((l) => l.version)).toEqual([1, 2]);

    // An update empties the parent of the first row in pass 2: that one brings its hash.
    const changed = ROWS.map(([id, name, parent]) => [id, `${name} again`, parent]) as Cells[];
    const next = await preview(load.projectId, FIRMS, changed);
    const again = await startLoad(load.projectId, FIRMS);
    await loadAll(again);
    expect(await hashesOf(load)).toEqual([null, null]);
    await loadAll(again, 2);
    expect(await hashesOf(load)).toEqual(next.hashes);
  });

  it('pass 2 refused: no hash, the row stays created and says why', async () => {
    const load = await firstPass();
    const { importId } = await handed(load, 2);
    await ended(importId, 'done', [entry(2, 'not_found', 'x_parent')]);
    expect(await settleBatch(load, importId)).toMatchObject({ written: 0, refused: 1, open: 0 });
    expect(await staged(load)).toEqual([
      ['created', null, []],
      ['created', null, ['not_found']],
    ]);
    expect(await hashesOf(load)).toEqual([expect.any(String), null]);
    const { outcomes } = await preview(load.projectId, FIRMS, ROWS);
    expect(outcomes).toEqual(['unchanged', 'update']);
  });

  it('pass 2 that was not reached says so too', async () => {
    const load = await firstPass();
    const { importId } = await handed(load, 2);
    await ended(importId, 'failed', [entry(0, 'no_access')]);
    await setRun(load, 'failed');
    expect(await settleRun(ws.db, actor, load.runId)).toEqual({
      done: true,
      written: 0,
      refused: 1,
    });
    expect((await staged(load))[1]).toEqual(['created', null, ['not_reached']]);
  });

  it('pass 2 dropped, because the parent is not in the file: no hash, a parent that comes later is written', async () => {
    const orphan = [['2', 'Daughter', '1']];
    const load = await firstPass(orphan);
    expect(await hashesOf(load)).toEqual([null]);
    expect((await preview(load.projectId, FIRMS, orphan)).outcomes).toEqual(['update']);
  });
});

describe('the link of a written row', () => {
  /** A record imported once and changed by the file since: its update is handed over. */
  async function secondImport() {
    const load = await loaded([thing('1')]);
    await write();
    await settleBatch(load, load.importId);
    await preview(load.projectId, THINGS, [thing('1', 'Changed')]);
    const again = await startLoad(load.projectId, THINGS);
    return { ...again, ...(await handed(again)) };
  }

  it('`changed_during`: an edit between hand-over and write is told once, and its version still shows', async () => {
    const load = await secondImport();
    const { recordId } = load.batch.rows[0] as Batch['rows'][0];
    await edit(recordId);
    await write();
    expect(await versionsOf(recordId)).toEqual([1, 2, 3]);
    expect(await settleBatch(load, load.importId)).toMatchObject({ written: 1 });
    expect(await ledger(load)).toEqual([['i:1', 'written', 'update', 3]]);
    expect(await staged(load)).toEqual([['updated', null, ['changed_during']]]);
    // The next step alone moves the version; run and hash are those of the write.
    expect(await links(load)).toMatchObject([
      { recordId, version: 1, runId: load.runId, hash: expect.any(String) },
    ]);
  });

  it('without an edit it moves by one and nothing is told', async () => {
    const load = await secondImport();
    await write();
    await settleBatch(load, load.importId);
    expect(await staged(load)).toEqual([['updated', null, []]]);
    expect((await links(load)).map((l) => l.version)).toEqual([2]);
  });

  it('a link to another record stays', async () => {
    const load = await loaded([thing('1')]);
    const [other, run] = [newId(), newId()];
    await sql(
      ws,
      `insert into tenant.intake_links
         (tenant_id, project_id, source_object, source_key, type_id, record_id, record_version, run_id)
       values ($1::uuid, $2::uuid, 'things', 'i:1', $3::uuid, $4::uuid, 1, $5::uuid)`,
      [load.projectId, THING, other, run],
    );
    await write();
    expect(await settleBatch(load, load.importId)).toMatchObject({ written: 1 });
    expect(await links(load)).toEqual([
      { key: 'i:1', recordId: other, version: 1, hash: null, owner: null, runId: run },
    ]);
  });

  it('keeps the owner the source names; one longer than 254 characters is left out, and no row fails', async () => {
    const owners = ['anna@old.test', 'x'.repeat(300), '\u{1F600}'.repeat(254), ''];
    const load = await loaded(owners.map((Owner, i) => thing(`${i}`, 'Named', { Owner })));
    await write();
    expect(await settleBatch(load, load.importId)).toMatchObject({ written: 4 });
    expect((await links(load)).map((l) => l.owner)).toEqual([owners[0], null, owners[2], null]);
    expect(await hashesOf(load)).not.toContain(null);
  });
});

// ---------- the runs before ----------

describe('settleEarlier', () => {
  const earlier = ({ projectId }: Pick<Load, 'projectId'>, options = {}) =>
    settleEarlier(ws.db, actor, projectId, options);

  it('waits as long as an import of an ended run is at work, then settles it', async () => {
    const load = await loaded([thing('1'), thing('2')]);
    // The run itself is at work: that is no earlier one.
    expect(await earlier(load)).toBe('none');
    await setRun(load, 'failed');
    expect(await earlier(load)).toBe('wait');
    await sql(ws, `update tenant.imports set status = 'running' where tenant_id = $1::uuid`);
    expect(await earlier(load)).toBe('wait');
    await writeRow(load, 0);
    await ended(load.importId, 'cancelled', [], 0);
    expect(await earlier(load)).toBe('wait');
    expect(await statesOf(load)).toEqual(['handed', 'handed']);
    await ended(load.importId, 'cancelled');
    expect(await earlier(load)).toBe('settled');
    expect(await statesOf(load)).toEqual(['written', 'refused']);
    expect(await links(load)).toMatchObject([{ key: 'i:1', version: 1, hash: null }]);
    expect(await earlier(load)).toBe('none');
    // The next preview does not make the record a second time.
    const { outcomes } = await preview(load.projectId, THINGS, [thing('1'), thing('2')]);
    expect(outcomes).toEqual(['update', 'create']);
  });

  it('every ended run of this project, `open` rows too, in slices; no other project', async () => {
    const load = await loaded([thing('1'), thing('2')]);
    const other = await loaded([thing('1')]);
    await writeRow(load, 0);
    await ended(load.importId, 'failed', [entry(3, 'rows_missing')]);
    await settleBatch(load, load.importId);
    expect(await statesOf(load)).toEqual(['written', 'open']);
    const second = await startLoad(load.projectId, THINGS);
    // The staged row has no result yet, so the second load hands it over under a new id.
    const { importId } = await handed(second);
    for (const run of [load, second, other]) await setRun(run, 'cancelled');
    for (const id of [importId, other.importId]) await ended(id, 'done');
    // Each look at the clock is a second: the slice is over after the first run.
    let now = 0;
    const slice = { clock: () => (now += 1000), sliceMs: 1000 };
    expect(await earlier(load, slice)).toBe('wait');
    expect(await earlier(load)).toBe('settled');
    expect([await statesOf(load), await statesOf(second)]).toEqual([
      ['written', 'refused'],
      ['refused'],
    ]);
    expect(await statesOf(other)).toEqual(['handed']);
    for (const id of [newId(), 'x']) {
      expect(await settleEarlier(ws.db, actor, id)).toBe('none');
    }
  });
});
