// The hand-over of a load (TIMPSS06; docs/design/part-40-core.md C2 to C4, C9, C10 and 5.4;
// autobuild/SPEC.md Q40.134): prepared rows as an import of T06C with their rows of the ledger, and
// what T06C's real job `records.import` makes of them. The preview is not built yet: `previewed`
// decides on the rows as it will, with the functions of `rows.ts`, and remembers their cells.
import type { ConfigDoc } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, OUTBOX_SOURCE, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature } from '@erp/db/testing';
import type { IntakePlan, PlanField, PlanObject, Transform } from '@erp/intake';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { writtenBy } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { removeOrganizationMember } from '../../src/auth/index.ts';
import { type Batch, type BatchRun, handOver, prepareBatch } from '../../src/intake/hand-over.ts';
import {
  type IntakeRow,
  linkedOf,
  loadRows,
  markDuplicates,
  prepareRow,
  rowContext,
  writeKeys,
} from '../../src/intake/rows.ts';
import { ledgerOf, settleRun } from '../../src/intake/settle.ts';
import { RECORDS_IMPORT_JOB, registerRecordsImportJob } from '../../src/jobs/records-import.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { IMPORT_MAX_BYTES } from '../../src/procedures/csv-import.ts';
import { seedTenant } from '../../src/testing.ts';
import { addRun, inChange, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
  await closeConnections();
  vi.resetModules();
}, 30_000);

// ---------- the workspace ----------

const [FIRM, THING] = [newId(), newId()];
const options = ['won', 'lost'].map((id) => ({ id, label: { en: id } }));
const FIELDS: Record<string, Record<string, object>> = {
  [FIRM]: {
    x_name: { type: 'text' },
    x_parent: { type: 'reference', targetTypeId: FIRM },
    x_owner: { type: 'reference', targetTypeId: FIRM },
  },
  [THING]: {
    x_name: { type: 'text' },
    x_note: { type: 'longText' },
    x_mail: { type: 'email' },
    x_web: { type: 'url' },
    x_tel: { type: 'phone' },
    x_size: { type: 'number' },
    x_price: { type: 'money' },
    x_day: { type: 'date' },
    x_moment: { type: 'dateTime' },
    x_paid: { type: 'boolean' },
    x_stage: { type: 'choice', options },
    x_tags: { type: 'multiChoice', options },
    x_firm: { type: 'reference', targetTypeId: FIRM },
    x_seller: { type: 'user' },
    x_vip: { type: 'boolean', defaultValue: { formula: 'FALSE' } },
    x_score: { type: 'number', defaultValue: { formula: '7' } },
  },
};
const FIELD_IDS = Object.fromEntries(
  Object.entries(FIELDS).map(([type, fields]) => [
    type,
    Object.fromEntries(Object.keys(fields).map((key) => [key, newId()])),
  ]),
) as Record<string, Record<string, string>>;

const yes = { allow: true };
const ALL = { read: yes, create: yes, update: yes, delete: yes };
type Rule = Partial<typeof ALL> & { fields?: Record<string, 'hidden' | 'readonly'> };
const ruleOf = (type: string, { fields = {}, ...rule }: Rule) => ({
  ...rule,
  fields: Object.fromEntries(
    Object.entries(fields).map(([key, mark]) => [FIELD_IDS[type]?.[key], mark]),
  ),
});
/** What a role may do with things; with firms each may do all. */
const ROLES = {
  all: ALL,
  writer: { create: yes },
  updater: { read: yes, update: yes },
  reader: { read: yes, create: yes },
  noteless: { ...ALL, fields: { x_note: 'readonly' } },
  blind: { ...ALL, fields: { x_note: 'hidden' } },
} satisfies Record<string, Rule>;
type RoleName = keyof typeof ROLES;
const ROLE_IDS = Object.fromEntries(Object.keys(ROLES).map((key) => [key, newId()])) as Record<
  RoleName,
  string
>;
const en = (name: string) => ({ en: name });
const doc = {
  schemaVersion: 1,
  objects: [
    ...Object.entries({ x_firm: FIRM, x_thing: THING }).map(([key, id]) => ({
      id,
      kind: 'record_type',
      key,
      rev: 1,
      body: { name: en(key), pluralName: en(key), storage: 'json' },
    })),
    ...Object.entries(FIELDS).flatMap(([typeId, fields]) =>
      Object.entries(fields).map(([key, body], i) => ({
        id: FIELD_IDS[typeId]?.[key],
        kind: 'field',
        key,
        rev: 1,
        body: { typeId, name: en(key), order: 10 * (i + 1), ...body },
      })),
    ),
    ...Object.entries(ROLES).map(([key, rule]) => ({
      id: ROLE_IDS[key as RoleName],
      kind: 'role',
      key: `x_${key}`,
      rev: 1,
      body: {
        name: en(key),
        grants: {},
        rules: { [FIRM]: ruleOf(FIRM, ALL), [THING]: ruleOf(THING, rule) },
      },
    })),
  ],
} as unknown as ConfigDoc;

const actor = { userId: null, staffId: null, requestId: 'hand-over-test' };
const [ME, BOSS, LEAVER] = ['me', 'boss', 'leaver'].map(
  (who) => `${who}.${newId()}@example.test`,
) as [string, string, string];
let ws: { tenantId: string; db: TenantDb; users: Record<string, string> };
const idOfUser = (mail: string) => ws.users[mail] as string;
/** From the next question on; the caches of the server may keep the old role for 30 seconds. */
const giveRole = (role: RoleName, mail = ME) =>
  setUserRoles(ws.db, actor, idOfUser(mail), [ROLE_IDS[role]]);

beforeAll(async () => {
  const subdomain = `hand${newId().replaceAll('-', '').slice(-12)}`;
  const { tenantId, users } = await seedTenant({
    subdomain,
    plan: 'standard',
    users: [ME, BOSS, LEAVER],
  });
  ws = { tenantId, db: getTenantDb(tenantId), users };
  for (const feature of ['records.csv', 'intake.core']) await grantTenantFeature(tenantId, feature);
  await commitVersion(ws.db, actor, { source: 'provision', expectedVersion: null, pins: [], doc });
  for (const mail of [ME, BOSS, LEAVER]) await giveRole('all', mail);
  // Only the job under test: every other one waits for the same place of the workspace.
  resetJobs();
  registerRecordsImportJob();
}, 120_000);

const accessOf = async (mail: string) => {
  const found = await recipientAccess(ws.db, ws.tenantId, idOfUser(mail), 'hand-over-test');
  if (!found) throw new Error('no member');
  return found.access;
};
/** The records as the boss reads them, by the keys of the fields; empty fields are left out. */
async function recordsOf(typeId: string, ids: readonly string[]) {
  const { store } = await accessOf(BOSS);
  const keys = new Map(Object.entries(FIELD_IDS[typeId] ?? {}).map(([key, id]) => [id, key]));
  const found = await store.getMany(typeId, [...ids]);
  return ids.map((id) => {
    const record = found.find((one) => one.id === id);
    if (!record) return null;
    const values = Object.entries(record.values).filter(([, v]) => v !== null && v !== undefined);
    return {
      version: record.version,
      values: Object.fromEntries(values.map(([field, value]) => [keys.get(field), value])),
    };
  });
}
/** A record the boss makes; its id. */
async function madeThing(values: Record<string, unknown>, typeId = THING): Promise<string> {
  const { store } = await accessOf(BOSS);
  const byId = Object.entries(values).map(([key, value]) => [FIELD_IDS[typeId]?.[key], value]);
  const id = newId();
  await store.create(typeId, { id, values: Object.fromEntries(byId) });
  return id;
}

// ---------- a load ----------

const TEXT: Transform = { kind: 'text' };
const field = (
  fieldKey: string,
  column: string,
  transform: Transform = TEXT,
  onError: PlanField['onError'] = 'skip_value',
): PlanField => ({ to: { fieldKey }, from: { column }, transform, onError });
const object = (source: string, typeKey: string, fields: PlanField[]): PlanObject => ({
  source,
  target: { typeKey },
  sourceId: 'Id',
  match: { by: 'link' },
  fields,
});
const NUMBER: Transform = { kind: 'number', decimal: '.' };
const to = (source: string): Transform => ({ kind: 'reference', object: source, by: 'sourceId' });
const THINGS = object('things', 'x_thing', [
  field('x_name', 'Name'),
  field('x_note', 'Note'),
  field('x_score', 'Score', NUMBER),
  field('x_vip', 'Vip', { kind: 'boolean', trueValues: ['yes'], falseValues: ['no'] }),
]);
const COLUMNS = ['Id', 'Name', 'Note', 'Score', 'Vip'];
const FIRMS = object('firms', 'x_firm', [
  field('x_name', 'Name'),
  field('x_parent', 'Parent', to('firms')),
]);

type Table = { object: PlanObject; columns: string[]; rows: (string | null)[][] };
interface Load {
  run: BatchRun;
  objects: PlanObject[];
  /** By table and row: what the preview showed, and the record it chose. */
  seen: Map<string, { cells: Record<string, string>; recordId: string; outcome: string }>;
  projectId: string;
}
/** The record a row is linked to, by the source's id. */
type Links = Record<string, string>;

/** A project of `mail` with these tables, previewed, and a load of it that is at work. */
async function previewed(tables: Table[], links: Links = {}, mail = ME): Promise<Load> {
  const projectId = newId();
  await sql(
    ws,
    `insert into tenant.intake_projects (tenant_id, id, name, owner_user_id, source_kind)
     values ($1::uuid, $2::uuid, 'Old system', $3::uuid, 'files')`,
    [projectId, idOfUser(mail)],
  );
  for (const [i, { object: o, columns, rows }] of tables.entries()) {
    await sql(
      ws,
      `with rows as (
         insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
         select $1::uuid, $2::uuid, $3::int, r.n, r.cells
           from jsonb_array_elements($6::jsonb) with ordinality as r(cells, n))
       insert into tenant.intake_objects
         (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, profiles, state)
       values ($1::uuid, $2::uuid, $3::int, $4, $4, $5::jsonb, '', 0, '[]', 'ready')`,
      [projectId, i + 1, o.source, JSON.stringify(columns), JSON.stringify(rows)],
    );
  }
  for (const [id, recordId] of Object.entries(links)) {
    await sql(
      ws,
      `insert into tenant.intake_links
         (tenant_id, project_id, source_object, source_key, type_id, record_id, record_version, run_id)
       values ($1::uuid, $2::uuid, 'things', $3, $4::uuid, $5::uuid, 1, $5::uuid)`,
      [projectId, `i:${id}`, THING, recordId],
    );
  }
  const objects = tables.map((table) => table.object);
  const plan: IntakePlan = { version: 1, objects };
  const opts = { defaultCountry: 'SE' };
  const ctx = await rowContext({
    db: ws.db,
    projectId,
    plan,
    options: opts,
    access: await accessOf(mail),
  });
  const seen: Load['seen'] = new Map();
  for (const [i, o] of objects.entries()) {
    const page = { after: 0, limit: 5_000 };
    await inChange(ws, (tx) => writeKeys(tx, ctx, o, page));
    await inChange(ws, (tx) => markDuplicates(tx, ctx, o, page));
    // The preview gives every new row its record id before it prepares one that refers to it.
    await sql(
      ws,
      `update tenant.intake_rows r
          set outcome = case when l.record_id is null then 'create' else 'update' end,
              record_id = coalesce(l.record_id, gen_random_uuid())
         from tenant.intake_rows s
         left join tenant.intake_links l on l.tenant_id = s.tenant_id
          and l.project_id = s.project_id and l.source_key = s.source_key and l.source_object = $4
        where s.tenant_id = $1::uuid and s.project_id = $2::uuid and s.object_no = $3::int
          and (r.tenant_id, r.project_id, r.object_no, r.row_no)
              = (s.tenant_id, s.project_id, s.object_no, s.row_no) and r.outcome is null`,
      [projectId, i + 1, o.source],
    );
    const rows = await sql<IntakeRow & { recordId: string; outcome: 'create' | 'update' }>(
      ws,
      `select row_no as "rowNo", source_key as "sourceKey", cells, reason, outcome,
              record_id::text as "recordId"
         from tenant.intake_rows
        where tenant_id = $1::uuid and project_id = $2::uuid and object_no = $3::int order by row_no`,
      [projectId, i + 1],
    );
    await loadRows(ctx, o, rows);
    for (const row of rows) {
      const { cells } = prepareRow(ctx, o, row, 1, row.outcome);
      const { recordId, outcome } = row;
      expect(linkedOf(ctx, o, row).link !== null).toBe(outcome === 'update');
      seen.set(`${o.source} ${row.rowNo}`, { cells, recordId, outcome });
    }
  }
  const runId = await addRun(ws, {
    projectId,
    kind: 'load',
    plan: { plan: JSON.parse(JSON.stringify(plan)), version: 1 },
    state: 'running',
  });
  return { projectId, objects, seen, run: { projectId, runId, plan, options: opts, after: 0 } };
}
/** One table of things. */
const things = (rows: (string | null)[][], links: Links = {}, mail = ME): Promise<Load> =>
  previewed([{ object: THINGS, columns: COLUMNS, rows }], links, mail);

/** The next batch, as the load will ask for it: `after` goes along. */
async function nextBatch({ run }: Load, o = THINGS, pass: 1 | 2 = 1): Promise<Batch | null> {
  const ctx = { db: ws.db, tenantId: ws.tenantId, idempotencyKey: `intake.load:${newId()}` };
  const batch = await prepareBatch(ctx, run, o, pass);
  if (batch) run.after = batch.after;
  return batch;
}
const someBatch = async (load: Load, o = THINGS, pass: 1 | 2 = 1): Promise<Batch> => {
  const batch = await nextBatch(load, o, pass);
  if (!batch) throw new Error('no batch');
  return batch;
};
const hand = async ({ run }: Load, batch: Batch): Promise<string> =>
  (await inChange(ws, (tx) => handOver(tx, run, batch))).importId;

interface ImportRow {
  mode: string;
  header: string[];
  rows: number;
  status: string;
  created: number;
  updated: number;
  failed: number;
  errors: { row: number; field: string | null; message: string }[];
  createdBy: string;
  staff: string | null;
}
async function importOf(importId: string): Promise<ImportRow> {
  const [row] = await sql<ImportRow>(
    ws,
    `select mode, header, rows, status, created, updated, failed, errors,
            created_by::text as "createdBy", started_by_staff::text as staff
       from tenant.imports where tenant_id = $1::uuid and id = $2::uuid`,
    [importId],
  );
  return row as ImportRow;
}
/** T06C's real job, until nothing is left to do; what became of the import. */
async function written(importId: string): Promise<ImportRow> {
  const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  expect(ran.filter(({ outcome }) => outcome === 'failed')).toEqual([]);
  return importOf(importId);
}
const settle = ({ run }: Load) => settleRun(ws.db, actor, run.runId);
/** Every batch of a pass handed over and written, one after the other, with its import. */
async function loadAll(load: Load, o = THINGS, pass: 1 | 2 = 1) {
  const done: { batch: Batch; made: ImportRow }[] = [];
  load.run.after = 0;
  for (let batch = await nextBatch(load, o, pass); batch; batch = await nextBatch(load, o, pass)) {
    done.push({ batch, made: await written(await hand(load, batch)) });
    await settle(load);
  }
  return done;
}
/** The rows of the ledger a batch that came back leaves (C9): `open`, with the ids they have. */
const comeBack = ({ run }: Load, commandIds: readonly string[]) =>
  sql(
    ws,
    `update tenant.intake_writes set state = 'open'
      where tenant_id = $1::uuid and run_id = $2::uuid and command_id = any($3::uuid[])`,
    [run.runId, commandIds],
  );
const versionsOf = (recordIds: readonly string[]) =>
  sql<{ recordId: string; version: number; commandId: string | null }>(
    ws,
    `select record_id::text as "recordId", version, command_id::text as "commandId"
       from tenant.record_versions
      where tenant_id = $1::uuid and record_id = any($2::uuid[]) order by record_id, version`,
    [recordIds],
  );
/** What a hand-over writes, counted over the whole workspace. */
async function writes(): Promise<Record<string, number>> {
  const [row] = await sql<Record<string, number>>(
    ws,
    `select (select count(*)::int from tenant.imports where tenant_id = $1::uuid) as imports,
            (select count(*)::int from tenant.import_chunks where tenant_id = $1::uuid) as chunks,
            (select count(*)::int from tenant.intake_writes where tenant_id = $1::uuid) as ledger,
            (select count(*)::int from ${OUTBOX_SOURCE} o
              where o.tenant_id = $1::uuid and o.topic = $2) as events`,
    [`job.${RECORDS_IMPORT_JOB}`],
  );
  return row as Record<string, number>;
}
const recordIdsOf = ({ rows }: Batch) => rows.map(({ recordId }) => recordId);
const cellsOf = ({ header, lines }: Batch) =>
  lines.map(({ cells }) => Object.fromEntries(header.map((column, i) => [column, cells[i]])));

/** An import a test only looked at must not run in the next one. */
afterEach(async () => {
  for (const [table, id] of Object.entries({ import_chunks: 'import_id', imports: 'id' })) {
    await sql(
      ws,
      `delete from tenant.${table} where tenant_id = $1::uuid and ${id} in (
         select id from tenant.imports where tenant_id = $1::uuid and status = 'queued')`,
    );
  }
});

// ---------- what is handed over ----------

describe('a batch', () => {
  it('hands over every kind of value cell for cell as the preview showed it, and T06C writes it', async () => {
    const map = { Won: { optionId: 'won' }, Lost: { optionId: 'lost' } };
    const all = object('things', 'x_thing', [
      field('x_name', 'Name'),
      field('x_note', 'Note'),
      field('x_mail', 'Mail', { kind: 'email' }),
      field('x_web', 'Web', { kind: 'url' }),
      field('x_tel', 'Tel', { kind: 'phone' }),
      field('x_size', 'Size', NUMBER),
      field('x_price', 'Price', { kind: 'money', decimal: '.', currency: { fixed: 'SEK' } }),
      field('x_day', 'Day', { kind: 'date', format: 'dd/MM/yyyy' }),
      field('x_moment', 'Moment', {
        kind: 'dateTime',
        format: 'yyyy-MM-dd HH:mm',
        zone: 'Europe/Stockholm',
      }),
      field('x_paid', 'Paid', { kind: 'boolean', trueValues: ['ja'], falseValues: ['nej'] }),
      field('x_stage', 'Stage', { kind: 'choice', map, other: 'error' }),
      field('x_tags', 'Tags', { kind: 'multiChoice', separator: ',', map, other: 'error' }),
      field('x_firm', 'Firm', to('firms')),
      field('x_seller', 'Seller', { kind: 'user', by: 'email' }),
    ]);
    const load = await previewed([
      { object: FIRMS, columns: ['Id', 'Name', 'Parent'], rows: [['f1', 'Acme', null]] },
      {
        object: all,
        columns: ['Id', ...all.fields.map(({ from }) => ('column' in from ? from.column : ''))],
        rows: [
          [
            '1',
            '=1+1',
            'one\n-two;@x "q"',
            'Ada@Example.test',
            'example.com/a',
            '08-12 34 56',
            '-1234.50',
          ].concat([
            '-10.5',
            '24/12/2026',
            '2026-07-01 12:00',
            'nej',
            'Won',
            'Lost, Won',
            'f1',
            BOSS,
          ]),
        ],
      },
    ]);
    await loadAll(load, FIRMS);
    load.run.after = 0;
    const batch = await someBatch(load, all);

    const shown = load.seen.get('things 1');
    expect(cellsOf(batch)).toEqual([{ id: shown?.recordId, ...shown?.cells }]);
    expect(Object.keys(shown?.cells ?? {})).toHaveLength(all.fields.length + 1);
    expect(batch).toMatchObject({ mode: 'create', typeId: THING, skipped: [] });
    expect(batch.header[0]).toBe('id');

    const importId = await hand(load, batch);
    const [chunk] = await sql<{ lines: unknown; first: number }>(
      ws,
      `select lines, first_row as first from tenant.import_chunks
        where tenant_id = $1::uuid and import_id = $2::uuid`,
      [importId],
    );
    // Nothing but the two: no version, for `written_version` is never an expected one.
    expect(chunk).toEqual({ first: 0, lines: batch.lines });
    expect(batch.lines.map((line) => Object.keys(line).sort())).toEqual([['cells', 'commandId']]);
    expect(await importOf(importId)).toMatchObject({
      createdBy: idOfUser(ME),
      staff: null,
      status: 'queued',
      rows: 1,
    });
    expect(await ledgerOf(ws.db, load.run.runId)).toMatchObject([
      { seq: 1, pass: 1, sourceObject: 'firms', state: 'written' },
      {
        seq: 2,
        pass: 1,
        importId,
        line: 0,
        objectNo: 2,
        rowNo: 1,
        typeId: THING,
        recordId: shown?.recordId,
        sourceObject: 'things',
        sourceKey: 'i:1',
        state: 'handed',
        action: null,
        version: null,
      },
    ]);

    expect(await written(importId)).toMatchObject({ status: 'done', created: 1, failed: 0 });
    expect(await recordsOf(THING, recordIdsOf(batch))).toEqual([
      {
        version: 1,
        values: {
          x_name: '=1+1',
          x_note: 'one\n-two;@x "q"',
          x_mail: 'ada@example.test',
          x_web: 'https://example.com/a',
          x_tel: '+468123456',
          x_size: -1234.5,
          x_price: { amount: -1050, currency: 'SEK' },
          x_day: '2026-12-24',
          x_moment: '2026-07-01T10:00:00.000Z',
          x_paid: false,
          x_stage: 'won',
          // The store keeps several options in the order of the field.
          x_tags: ['won', 'lost'],
          x_firm: load.seen.get('firms 1')?.recordId,
          x_seller: idOfUser(BOSS),
          x_vip: false,
          x_score: 7,
        },
      },
    ]);
  });

  it('gives a new record the default of a field whose cell was empty or dropped', async () => {
    const load = await things([
      ['1', 'Empty', 'n', null, ''],
      ['2', 'Dropped', 'n', 'many', 'perhaps'],
      ['3', 'Given', 'n', '0', 'yes'],
    ]);
    const done = await loadAll(load);
    expect(done.map(({ batch }) => [batch.mode, batch.header, batch.lines.length])).toEqual([
      ['create', ['id', 'x_name', 'x_note'], 2],
      ['create', ['id', 'x_name', 'x_note', 'x_score', 'x_vip'], 1],
    ]);
    expect(done[0]?.batch.rows.map(({ issues }) => issues.length)).toEqual([0, 2]);
    const ids = done.flatMap(({ batch }) => recordIdsOf(batch));
    expect((await recordsOf(THING, ids)).map((r) => r?.values)).toEqual([
      { x_name: 'Empty', x_note: 'n', x_score: 7, x_vip: false },
      { x_name: 'Dropped', x_note: 'n', x_score: 7, x_vip: false },
      { x_name: 'Given', x_note: 'n', x_score: 0, x_vip: true },
    ]);
    expect(await nextBatch(load)).toBeNull();
  });

  it('empties the field of an update whose cell is empty, and keeps it when the value was dropped', async () => {
    const before = { x_name: 'Before', x_note: 'kept?', x_score: 3, x_vip: true };
    const [cleared, kept] = [await madeThing(before), await madeThing(before)];
    const load = await things(
      [
        ['1', 'After', null, '', 'yes'],
        ['2', 'After', 'new', 'many', 'yes'],
      ],
      { 1: cleared, 2: kept },
    );
    // What was written last is known; without a hash the field with a default would stay.
    await sql(
      ws,
      `update tenant.intake_links set content_hash = 'of the file before'
        where tenant_id = $1::uuid and project_id = $2::uuid`,
      [load.projectId],
    );
    const done = await loadAll(load);
    expect(done.map(({ batch, made }) => [batch.mode, batch.header, made.updated])).toEqual([
      ['upsert', ['id', 'x_name', 'x_note', 'x_score', 'x_vip'], 1],
      ['upsert', ['id', 'x_name', 'x_note', 'x_vip'], 1],
    ]);
    expect(await recordsOf(THING, [cleared, kept])).toEqual([
      { version: 2, values: { x_name: 'After', x_vip: true } },
      { version: 2, values: { x_name: 'After', x_note: 'new', x_score: 3, x_vip: true } },
    ]);
  });

  it('has one action: a new row and an update with the same columns go one after the other', async () => {
    const linked = await madeThing({ x_name: 'Before' });
    const load = await things(
      [
        ['1', 'New', 'n', '1', 'no'],
        ['2', 'Linked', 'n', '1', 'no'],
        ['3', 'New too', 'n', '1', 'no'],
      ],
      { 2: linked },
    );
    const done = await loadAll(load);
    expect(
      done.map(({ batch, made }) => [made.mode, batch.rows.map(({ rowNo }) => rowNo), made.failed]),
    ).toEqual([
      ['create', [1, 3], 0],
      ['upsert', [2], 0],
    ]);
    expect(new Set(done.map(({ batch }) => batch.header.join()))).toHaveLength(1);
    expect((await ledgerOf(ws.db, load.run.runId)).map((w) => [w.seq, w.line, w.action])).toEqual([
      [1, 0, 'create'],
      [2, 1, 'create'],
      [3, 0, 'update'],
    ]);
  });

  it('holds no more bytes than an import: what passes them waits for the next one', async () => {
    const half = 'å'.repeat(IMPORT_MAX_BYTES / 4);
    const load = await things([
      ['1', '', half, '1', 'no'],
      ['2', 'x', half, '1', 'no'],
      ['3', 'x', 'small', '1', 'no'],
    ]);
    const batches: number[][] = [];
    for (let batch = await nextBatch(load); batch; batch = await nextBatch(load)) {
      batches.push(batch.rows.map(({ rowNo }) => rowNo));
      await hand(load, batch);
    }
    expect(batches).toEqual([[1], [2, 3]]);
  });

  it('holds at most 1,000 rows, and the rows of the next go on where it ended', async () => {
    // Every other row of the first 1,000 has other columns: the batch is filled from the next page.
    const load = await things(
      Array.from({ length: 2_300 }, (_, i) => [
        `${i}`,
        'n',
        'n',
        i < 1_000 && i % 2 ? '' : '1',
        'no',
      ]),
    );
    const sizes: [number, number | undefined, number][] = [];
    const commandIds = new Set<string>();
    for (let batch = await nextBatch(load); batch; batch = await nextBatch(load)) {
      sizes.push([batch.lines.length, batch.rows[0]?.rowNo, batch.after]);
      for (const { commandId } of batch.lines) commandIds.add(commandId);
      const importId = await hand(load, batch);
      const [stored] = await sql<{ chunks: number; lines: number }>(
        ws,
        `select count(*)::int as chunks, sum(jsonb_array_length(lines))::int as lines
           from tenant.import_chunks where tenant_id = $1::uuid and import_id = $2::uuid`,
        [importId],
      );
      expect(stored).toEqual({
        chunks: Math.ceil(batch.lines.length / 500),
        lines: batch.lines.length,
      });
    }
    expect(sizes).toEqual([
      [1_000, 1, 1],
      [500, 2, 1_500],
      [800, 1_501, 2_300],
    ]);
    expect(commandIds).toHaveLength(2_300);
    const [ledger] = await sql<{ n: number; last: number }>(
      ws,
      `select count(distinct seq)::int as n, max(seq)::int as last from tenant.intake_writes
        where tenant_id = $1::uuid and run_id = $2::uuid`,
      [load.run.runId],
    );
    expect(ledger).toEqual({ n: 2_300, last: 2_300 });
  }, 60_000);

  it('writes the new rows of a person who may create but not read, each under the id given', async () => {
    await giveRole('writer');
    try {
      const load = await things([
        ['1', 'Unseen', 'n', '1', 'no'],
        ['2', 'Unseen too', 'n', '1', 'no'],
      ]);
      const [done, ...more] = await loadAll(load);
      expect(more).toEqual([]);
      expect(done?.made).toMatchObject({ mode: 'create', created: 2, failed: 0, errors: [] });
      const ids = ['things 1', 'things 2'].map((at) => load.seen.get(at)?.recordId as string);
      expect(done && recordIdsOf(done.batch)).toEqual(ids);
      expect((await recordsOf(THING, ids)).map((r) => r?.values.x_name)).toEqual([
        'Unseen',
        'Unseen too',
      ]);
    } finally {
      await giveRole('all');
    }
  });

  it('writes the references to the own table in a second pass, as updates, and only where there is one', async () => {
    const load = await previewed([
      {
        object: FIRMS,
        columns: ['Id', 'Name', 'Parent'],
        rows: [
          ['a', 'Child', 'c'],
          ['b', 'Orphan', 'gone'],
          ['c', 'Parent', null],
        ],
      },
    ]);
    expect(await nextBatch(load, FIRMS, 2), 'before the rows are written').toBeNull();
    const [first] = await loadAll(load, FIRMS);
    expect(first?.batch.header).toEqual(['id', 'x_name']);
    const [second, ...more] = await loadAll(load, FIRMS, 2);
    expect(more).toEqual([]);
    const [child, orphan, parent] = first ? recordIdsOf(first.batch) : [];
    expect(second?.batch).toMatchObject({ mode: 'upsert', pass: 2, header: ['id', 'x_parent'] });
    expect(second?.batch.lines.map(({ cells }) => cells)).toEqual([[child, parent]]);
    expect(await recordsOf(FIRM, [child, orphan, parent] as string[])).toEqual([
      { version: 2, values: { x_name: 'Child', x_parent: parent } },
      { version: 1, values: { x_name: 'Orphan' } },
      { version: 1, values: { x_name: 'Parent' } },
    ]);
    expect((await ledgerOf(ws.db, load.run.runId)).map((w) => [w.pass, w.state])).toEqual([
      [1, 'written'],
      [1, 'written'],
      [1, 'written'],
      [2, 'written'],
    ]);
  });

  it('tells each reference to the own table that was lost at the load once, in the second pass', async () => {
    const twice = object('firms', 'x_firm', [
      field('x_name', 'Name'),
      field('x_parent', 'Parent', to('firms')),
      field('x_owner', 'Owner', to('firms')),
    ]);
    const load = await previewed([
      {
        object: twice,
        columns: ['Id', 'Name', 'Parent', 'Owner'],
        rows: [
          ['a', 'Refused', null, null],
          ['b', 'One left', 'a', 'e'],
          ['c', 'Both', 'e', 'e'],
          ['d', 'None left', 'a', null],
          ['e', 'Parent', null, null],
        ],
      },
    ]);
    // The store refused the first row: the preview had promised its record.
    const first = await someBatch(load, twice);
    const rest = { ...first, lines: first.lines.slice(1), rows: first.rows.slice(1) };
    await written(await hand(load, rest));
    await settle(load);
    await sql(
      ws,
      `update tenant.intake_rows set result = 'skipped'
        where tenant_id = $1::uuid and project_id = $2::uuid and row_no = 1`,
      [load.projectId],
    );
    const done = await loadAll(load, twice, 2);
    expect(done.map(({ batch }) => [batch.header, batch.rows.map(({ rowNo }) => rowNo)])).toEqual([
      [['id', 'x_owner'], [2]],
      [['id', 'x_parent', 'x_owner'], [3]],
    ]);
    const issues = [{ field: 'x_parent', column: 'Parent', code: 'reference_not_imported' }];
    expect(done[0]?.batch.rows[0]?.issues).toEqual(issues);
    expect(done.flatMap(({ batch }) => batch.skipped)).toEqual([
      { rowNo: 4, sourceKey: 'i:d', reason: 'reference_not_imported', issues, commandId: null },
    ]);
  });

  it('leaves a record alone that was changed here since the preview, unless the project overwrites it', async () => {
    const linked = await madeThing({ x_name: 'Before' });
    const load = await things([['1', 'Of the file', 'n', '1', 'no']], { 1: linked });
    const { store } = await accessOf(BOSS);
    const values = { [FIELD_IDS[THING]?.x_name as string]: 'Of a person' };
    await store.update(THING, linked, { expectedVersion: 1, values });
    expect(await someBatch(load)).toMatchObject({
      lines: [],
      skipped: [{ rowNo: 1, reason: 'changed_here', commandId: null }],
    });
    await sql(
      ws,
      `update tenant.intake_projects set options = options || '{"onChangedHere":"overwrite"}'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [load.projectId],
    );
    const [done] = await loadAll(load);
    expect(done?.made).toMatchObject({ updated: 1, failed: 0 });
    expect((await recordsOf(THING, [linked]))[0]).toMatchObject({
      version: 3,
      values: { x_name: 'Of the file' },
    });
  });

  it('names a row that is left out now, and one whose record is gone, and hands neither over', async () => {
    const gone = await madeThing({ x_name: 'Before' });
    const strict = object('things', 'x_thing', [
      field('x_name', 'Name'),
      field('x_firm', 'Firm', to('firms'), 'skip_row'),
    ]);
    const load = await previewed(
      [
        { object: FIRMS, columns: ['Id', 'Name', 'Parent'], rows: [['f', 'Refused', null]] },
        {
          object: strict,
          columns: ['Id', 'Name', 'Firm'],
          rows: [
            ['1', 'Of a firm', 'f'],
            ['2', 'Linked', null],
          ],
        },
      ],
      { 2: gone },
    );
    await sql(
      ws,
      `update tenant.intake_rows set result = 'skipped'
        where tenant_id = $1::uuid and project_id = $2::uuid and object_no = 1`,
      [load.projectId],
    );
    const { store } = await accessOf(BOSS);
    await store.remove(THING, gone, { expectedVersion: 1 });
    const batch = await someBatch(load, strict);
    expect(batch.lines).toEqual([]);
    expect(batch.skipped).toEqual([
      {
        rowNo: 1,
        sourceKey: 'i:1',
        reason: 'reference_not_imported',
        issues: [{ field: 'x_firm', column: 'Firm', code: 'reference_not_imported' }],
        commandId: null,
      },
      { rowNo: 2, sourceKey: 'i:2', reason: 'record_gone', issues: [], commandId: null },
    ]);
    const before = await writes();
    await expect(hand(load, batch)).rejects.toThrow('a batch without rows');
    expect(await writes()).toEqual(before);
  });
});

// ---------- once ----------

describe('the same rows again', () => {
  const ROWS = [
    ['1', 'One', 'n', '1', 'no'],
    ['2', 'Two', 'n', '1', 'no'],
    ['3', 'Three', 'n', '1', 'no'],
  ];

  it('a row that comes back goes first, under the ids it has, and is written once', async () => {
    const load = await things(ROWS);
    const { runId } = load.run;
    const first = await someBatch(load);
    // As a batch T06C did not get to the end of: its job never ran, and one row came back.
    const lost = await hand(load, {
      ...first,
      lines: first.lines.slice(1),
      rows: first.rows.slice(1),
    });
    await sql(ws, 'delete from tenant.imports where tenant_id = $1::uuid and id = $2::uuid', [
      lost,
    ]);
    const [, second, third] = first.rows.map(({ commandId }) => commandId) as [
      string,
      string,
      string,
    ];
    await comeBack(load, [third, second]);

    load.run.after = 0;
    const again = await someBatch(load);
    expect(again.rows.map(({ rowNo }) => rowNo)).toEqual([2, 3, 1]);
    expect(again.rows.slice(0, 2)).toEqual(first.rows.slice(1));
    expect(again.rows[2]?.commandId).not.toBe(first.rows[0]?.commandId);
    expect(again.rows[2]?.recordId).toBe(first.rows[0]?.recordId);
    const importId = await hand(load, again);
    expect(await ledgerOf(ws.db, runId)).toMatchObject(
      again.rows.map(({ commandId }, line) => ({ commandId, line, importId, state: 'handed' })),
    );
    expect(await written(importId)).toMatchObject({ created: 3, failed: 0, errors: [] });
    expect((await versionsOf(recordIdsOf(again))).map(({ version }) => version)).toEqual([1, 1, 1]);
    expect(await nextBatch(load)).toBeNull();
  });

  it('a batch written whole and handed over again makes no error and one row of the history a record', async () => {
    const linked = await madeThing({ x_name: 'Before' });
    const load = await things([...ROWS, ['4', 'Four', 'n', '1', 'no']], { 4: linked });
    for (const mode of ['create', 'upsert'] as const) {
      const batch = await someBatch(load);
      expect(batch.mode).toBe(mode);
      await written(await hand(load, batch));
      const before = await versionsOf(recordIdsOf(batch));
      await comeBack(
        load,
        batch.rows.map(({ commandId }) => commandId),
      );
      const { after } = load.run;
      // An update that was written is prepared no second time: its record has another version by now.
      const again = mode === 'create' ? await someBatch(load) : batch;
      expect(again.rows).toEqual(batch.rows);
      expect(await written(await hand(load, again))).toMatchObject({
        status: 'done',
        failed: 0,
        errors: [],
      });
      expect(await versionsOf(recordIdsOf(batch))).toEqual(before);
      load.run.after = after;
      await settle(load);
    }
    expect((await ledgerOf(ws.db, load.run.runId)).map(({ state }) => state)).toEqual(
      Array(4).fill('written'),
    );
  });

  it('is `id_taken` once the command log forgot the claims, and for the id of a deleted record; nothing changes', async () => {
    const load = await things(ROWS);
    const batch = await someBatch(load);
    await written(await hand(load, batch));
    const ids = recordIdsOf(batch) as [string, string, string];
    const { store } = await accessOf(BOSS);
    await store.remove(THING, ids[2], { expectedVersion: 1 });
    const commandIds = batch.rows.map(({ commandId }) => commandId);
    await sql(
      ws,
      'delete from tenant.command_log where tenant_id = $1::uuid and command_id = any($2::uuid[])',
      [commandIds],
    );
    const [history, records] = [await versionsOf(ids), await recordsOf(THING, ids)];
    expect(records[2]).toBeNull();
    await comeBack(load, commandIds);
    const taken = { field: 'id', message: 'id_taken' };
    expect(await written(await hand(load, await someBatch(load)))).toMatchObject({
      status: 'done',
      created: 0,
      updated: 0,
      failed: 3,
      errors: [2, 3, 4].map((row) => ({ row, ...taken })),
    });
    expect(await versionsOf(ids)).toEqual(history);
    expect(await recordsOf(THING, ids)).toEqual(records);
  });

  it('is refused whole while a row of it is at work or has its end', async () => {
    const load = await things(ROWS);
    const batch = await someBatch(load);
    const importId = await hand(load, batch);
    const before = await writes();
    await expect(hand(load, batch)).rejects.toThrow('not open any more');
    await comeBack(
      load,
      batch.rows.slice(1).map(({ commandId }) => commandId),
    );
    await expect(hand(load, batch)).rejects.toThrow('not open any more');
    expect(await writes()).toEqual(before);
    // Those at work are no new rows either.
    load.run.after = 0;
    expect((await someBatch(load)).rows).toEqual(batch.rows.slice(1));
    await written(importId);
  });

  it('a row that came back and is not in staging any more is told with its command id', async () => {
    const load = await things(ROWS.slice(0, 1));
    const batch = await someBatch(load);
    await hand(load, batch);
    const commandId = batch.rows[0]?.commandId as string;
    await comeBack(load, [commandId]);
    await sql(
      ws,
      `update tenant.intake_rows set source_key = 'i:other', result = 'created'
        where tenant_id = $1::uuid and project_id = $2::uuid`,
      [load.projectId],
    );
    expect(await someBatch(load)).toMatchObject({
      lines: [],
      skipped: [{ rowNo: 1, sourceKey: 'i:1', reason: 'not_reached', commandId }],
    });
    await written(newId());
  });

  it('a new row that has a record by now is not made a second time', async () => {
    const load = await things(ROWS.slice(0, 1));
    await sql(
      ws,
      `insert into tenant.intake_links
         (tenant_id, project_id, source_object, source_key, type_id, record_id, record_version, run_id)
       values ($1::uuid, $2::uuid, 'things', 'i:1', $3::uuid, $4::uuid, 1, $4::uuid)`,
      [load.projectId, THING, newId()],
    );
    await expect(nextBatch(load)).rejects.toMatchObject({ code: 'outdated' });
  });

  it('the history holds the command ids of the ledger', async () => {
    const linked = await madeThing({ x_name: 'Before' });
    const load = await things(ROWS, { 2: linked });
    await loadAll(load);
    const ledger = await ledgerOf(ws.db, load.run.runId);
    expect(ledger).toHaveLength(3);
    const found = await writtenBy(ws.db, THING, ledger);
    expect(ledger.map(({ commandId }) => found.get(commandId))).toEqual([
      { version: 1, action: 'create' },
      { version: 1, action: 'create' },
      { version: 2, action: 'update' },
    ]);
  });
});

// ---------- all or nothing ----------

describe('the rights of now', () => {
  it.each([
    ['the right to create, while update stays', 'updater'],
    ['a field that is read-only', 'noteless'],
    ['a field that is hidden', 'blind'],
  ] as const)('refuse what was taken away since the preview: %s', async (_, role) => {
    const load = await things([['1', 'New', 'n', '1', 'no']]);
    // The caches of the server know the old role now.
    expect((await someBatch(load)).lines).toHaveLength(1);
    const before = await writes();
    await giveRole(role);
    try {
      load.run.after = 0;
      await expect(nextBatch(load)).rejects.toMatchObject({ code: 'plan_refused' });
    } finally {
      await giveRole('all');
    }
    expect(await writes()).toEqual(before);
  });

  it('refuse an update to a role that may only create', async () => {
    const linked = await madeThing({ x_name: 'Before' });
    const load = await things([['1', 'Linked', 'n', '1', 'no']], { 1: linked });
    const batch = await someBatch(load);
    expect(batch.mode).toBe('upsert');
    await giveRole('reader');
    try {
      load.run.after = 0;
      await expect(nextBatch(load)).rejects.toMatchObject({ code: 'plan_refused' });
      // To one who may not read it either the record is as unknown as one that is gone.
      await giveRole('writer');
      expect(await someBatch(load)).toMatchObject({
        lines: [],
        skipped: [{ reason: 'record_gone' }],
      });
    } finally {
      await giveRole('all');
    }
  });

  it('refuse a person who left the workspace', async () => {
    const load = await things([['1', 'New', 'n', '1', 'no']], {}, LEAVER);
    expect((await someBatch(load)).lines).toHaveLength(1);
    expect(await removeOrganizationMember(ws.tenantId, idOfUser(LEAVER))).not.toBeNull();
    load.run.after = 0;
    await expect(nextBatch(load)).rejects.toMatchObject({ code: 'no_access' });
  });
});

describe('the four writes', () => {
  it('are one: a throw after any of them leaves none', async () => {
    const load = await things([['1', 'New', 'n', '1', 'no']]);
    const batch = await someBatch(load);
    const before = await writes();
    const tables = ['tenant.imports ', 'tenant.import_chunks', 'tenant.intake_writes', 'outbox'];
    for (const table of tables) {
      let reached = false;
      const failing = inChange(ws, (tx) => {
        const query: TenantWriteTx['query'] = async (text, params) => {
          const rows = await tx.query(text, params);
          if (/^\s*(insert|with)/i.test(text) && text.includes(table)) {
            reached = true;
            throw new Error('cut off');
          }
          return rows as never;
        };
        const cut = new Proxy(tx, {
          get: (target, name) => (name === 'query' ? query : Reflect.get(target, name, target)),
        });
        return handOver(cut, load.run, batch);
      });
      await expect(failing, table).rejects.toThrow('cut off');
      expect(reached, table).toBe(true);
      expect(await writes(), table).toEqual(before);
    }
    expect(await written(await hand(load, batch))).toMatchObject({ created: 1, failed: 0 });
    expect(await writes()).toMatchObject({
      imports: (before.imports ?? 0) + 1,
      ledger: (before.ledger ?? 0) + 1,
      events: (before.events ?? 0) + 1,
    });
  });
});
