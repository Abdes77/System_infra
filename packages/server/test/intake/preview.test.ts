// The preview (TIMPSS04; docs/design/part-40-core.md C8 to C14 and 5.3; autobuild/SPEC.md Q40.133,
// Q40.137, Q40.145): the outcome, reason and counts of every row, what has no home, that nothing but
// staging and the run is written, and that the run counts the same wherever it is cut off. A load in
// between is the real one as far as it is built: `handOver`, T06C's own job and `settleImport`.
//
// Slices are cut by `sliceMs: 0` (a page a run); nothing here waits.
import type { ConfigDoc } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb, type JsonObject, type TenantDb, type TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature } from '@erp/db/testing';
import { type IntakePlan, loadOrder, type PlanField, type Transform } from '@erp/intake';
import type { JobResult } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { ensureDefaultEntity } from '@erp/records/entities';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { INVOICE_IDS } from '../../../records/test/documents/support.ts';
import { handOver, prepareBatch } from '../../src/intake/hand-over.ts';
import { knownOf, LOAD_MARK, loadMark } from '../../src/intake/known.ts';
import { previewCursorOf } from '../../src/intake/preview.ts';
import { settleImport } from '../../src/intake/settle.ts';
import { PREVIEW_JOB, type RunCounts } from '../../src/intake/store.ts';
import { filledOf, unusedOf } from '../../src/intake/unused.ts';
import {
  type IntakePreviewOptions,
  PREVIEW_WAIT_SECONDS,
  runIntakePreview,
} from '../../src/jobs/intake-preview.ts';
import { registerRecordsImportJob } from '../../src/jobs/records-import.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { IMPORT_MAX_BYTES, rowErrors } from '../../src/procedures/csv-import.ts';
import { seedTenant } from '../../src/testing.ts';
import { contextOf } from '../files/jobs-support.ts';
import { invoiceWorkspace } from '../finance/invoice-template.ts';
import { addRun, inChange, logOf, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
  await closeConnections();
  vi.resetModules();
}, 30_000);

// ---------- the workspace ----------

const [FIRM, PERSON, BILL, VISIT] = [newId(), newId(), newId(), newId()];
/** One field of money more than a table's sums are made of. */
const AMOUNTS = Array.from({ length: 11 }, (_, i) => `x_m${i}`);
const options = ['won', 'lost'].map((id) => ({ id, label: { en: id } }));
const FIELDS: Record<string, Record<string, object>> = {
  [FIRM]: {
    x_name: { type: 'text', required: true },
    x_parent: { type: 'reference', targetTypeId: FIRM },
  },
  [PERSON]: {
    x_name: { type: 'text', required: true },
    x_note: { type: 'longText' },
    x_mail: { type: 'email' },
    x_tel: { type: 'phone' },
    x_score: { type: 'number', defaultValue: { formula: '7' } },
    // Required, and given by its default to whoever leaves it out.
    x_level: { type: 'number', required: true, defaultValue: { formula: '1' } },
    x_value: { type: 'money' },
    x_stage: { type: 'choice', options },
    x_firm: { type: 'reference', targetTypeId: FIRM },
  },
  [BILL]: Object.fromEntries(AMOUNTS.map((key) => [key, { type: 'money' }])),
  // A default reads what was sent, never another default.
  [VISIT]: {
    x_base: { type: 'number', defaultValue: { formula: '5' } },
    x_need: { type: 'number', required: true, defaultValue: { formula: 'x_base' } },
    x_contact: { type: 'text' },
    x_mail: { type: 'email', defaultValue: { formula: 'x_contact' } },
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
/** What a role may do with people, with firms, and with visits when it is not as with firms. */
const ROLES = {
  all: [ALL, ALL],
  /** Makes people it cannot read. */
  writer: [{ create: yes }, ALL],
  /** Changes nothing that is there. */
  adder: [
    { read: yes, create: yes },
    { read: yes, create: yes },
  ],
  reader: [{ read: yes }, { read: yes }],
  /** May not write a field that has a default; of `needless` it is a required one. */
  mailless: [ALL, ALL, { ...ALL, fields: { [FIELD_IDS[VISIT]?.x_mail as string]: 'readonly' } }],
  needless: [ALL, ALL, { ...ALL, fields: { [FIELD_IDS[VISIT]?.x_need as string]: 'readonly' } }],
} satisfies Record<string, [object, object, object?]>;
type RoleName = keyof typeof ROLES;
const ROLE_IDS = Object.fromEntries(Object.keys(ROLES).map((key) => [key, newId()])) as Record<
  RoleName,
  string
>;
const en = (name: string) => ({ en: name });
/** The configuration; `parent` adds to the field for the parent of a firm. */
const docOf = (parent: object = {}, rev = 1) =>
  ({
    schemaVersion: 1,
    objects: [
      ...Object.entries({ x_firm: FIRM, x_person: PERSON, x_bill: BILL, x_visit: VISIT }).map(
        ([key, id]) => ({
          ...{ id, kind: 'record_type', key, rev: 1 },
          body: { name: en(key), pluralName: en(key), storage: 'json' },
        }),
      ),
      ...Object.entries(FIELDS).flatMap(([typeId, fields]) =>
        Object.entries(fields).map(([key, body], i) => ({
          ...{ id: FIELD_IDS[typeId]?.[key], kind: 'field', key },
          rev: key === 'x_parent' ? rev : 1,
          body: {
            ...{ typeId, name: en(key), order: 10 * (i + 1), ...body },
            ...(key === 'x_parent' ? parent : {}),
          },
        })),
      ),
      ...Object.entries<[object, object, object?]>(ROLES).map(([key, [people, firms, visits]]) => ({
        ...{ id: ROLE_IDS[key as RoleName], kind: 'role', key: `x_${key}`, rev: 1 },
        body: {
          name: en(key),
          grants: {},
          rules: {
            [PERSON]: { fields: {}, ...people },
            [FIRM]: { fields: {}, ...firms },
            [BILL]: { fields: {}, ...firms },
            [VISIT]: { fields: {}, ...(visits ?? firms) },
          },
        },
      })),
    ],
  }) as unknown as ConfigDoc;

const actor = { userId: null, staffId: null, requestId: 'preview-test' };
const [ME, OTHER] = ['me', 'other'].map((who) => `${who}.${newId()}@example.test`) as [
  string,
  string,
];
interface World {
  tenantId: string;
  db: TenantDb;
  /** Whose the projects are. */
  me: string;
}
let ws: World;
let other: string;
const giveRole = (role: RoleName) => setUserRoles(ws.db, actor, ws.me, [ROLE_IDS[role]]);

beforeAll(async () => {
  const subdomain = `prev${newId().replaceAll('-', '').slice(-12)}`;
  const { tenantId, users } = await seedTenant({ subdomain, plan: 'standard', users: [ME, OTHER] });
  ws = { tenantId, db: getTenantDb(tenantId), me: users[ME] as string };
  other = users[OTHER] as string;
  for (const feature of ['records.csv', 'intake.core']) await grantTenantFeature(tenantId, feature);
  await commitVersion(ws.db, actor, {
    ...{ source: 'provision', expectedVersion: null, pins: [], doc: docOf() },
  });
  await setUserRoles(ws.db, actor, other, [ROLE_IDS.all]);
  // Only the job a load needs: every other one waits for the same place of the workspace.
  resetJobs();
  registerRecordsImportJob();
}, 120_000);
beforeEach(() => giveRole('all'));

const storeOf = async (userId: string, w = ws) => {
  // The roles of this moment, as the jobs read them.
  const found = await recipientAccess(w.db, w.tenantId, userId, 'preview-test', null, {
    roles: createRoleCache(),
  });
  if (!found) throw new Error('no member');
  return found.access.store;
};
/** A record of `typeId` changed by hand by the other person. */
async function edit(typeId: string, id: string, values: Record<string, unknown>): Promise<void> {
  const store = await storeOf(other);
  const now = await store.get(typeId, id);
  await store.update(typeId, id, {
    expectedVersion: now?.version ?? 0,
    values: Object.fromEntries(
      Object.entries(values).map(([key, value]) => [FIELD_IDS[typeId]?.[key], value]),
    ) as never,
  });
}
/** The value of a field of a record, as the other person reads it. */
const fieldOf = async (typeId: string, id: string, key: string) =>
  (await (await storeOf(other)).get(typeId, id))?.values[FIELD_IDS[typeId]?.[key] as string];

// ---------- a project ----------

const TEXT: Transform = { kind: 'text' };
const field = (
  fieldKey: string,
  column: string,
  transform: Transform = TEXT,
  onError: PlanField['onError'] = 'skip_value',
): PlanField => ({ to: { fieldKey }, from: { column }, transform, onError });
const object = (
  source: string,
  typeKey: string,
  fields: PlanField[],
  sourceId = 'Id',
): IntakePlan['objects'][0] => ({
  ...{ source, target: { typeKey }, sourceId, match: { by: 'link' }, fields },
});
const to = (source: string, by: 'sourceId' | { column: string } = 'sourceId'): Transform => ({
  ...{ kind: 'reference', object: source, by },
});
const NAME = field('x_name', 'Name');
const SCORE = field('x_score', 'Score', { kind: 'number', decimal: '.' });
const PEOPLE = object('people', 'x_person', [NAME, field('x_note', 'Note')]);
const FIRMS = object('firms', 'x_firm', [NAME, field('x_parent', 'Parent', to('firms'))]);

/** A table: its columns, then its rows. */
type Sheet = [columns: string[], ...rows: (string | null)[][]];
type Sheets = Record<string, Sheet>;

/** Puts these tables in the place of what the project had staged, as a new collect leaves them. */
async function stage(projectId: string, sheets: Sheets, w = ws): Promise<void> {
  for (const table of ['keys', 'rows', 'objects']) {
    await sql(
      w,
      `delete from tenant.intake_${table} where tenant_id = $1::uuid and project_id = $2::uuid`,
      [projectId],
    );
  }
  for (const [i, [name, [columns, ...rows]]] of Object.entries(sheets).entries()) {
    await sql(
      w,
      `with rows as (
         insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
         select $1::uuid, $2::uuid, $3::int, r.n, r.cells
           from jsonb_array_elements($6::jsonb) with ordinality as r(cells, n))
       insert into tenant.intake_objects
         (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, bytes,
          profiles, state)
       values ($1::uuid, $2::uuid, $3::int, $4, $4, $5::jsonb, '', jsonb_array_length($6::jsonb),
               octet_length(($6::jsonb)::text), '[]', 'ready')`,
      [projectId, i + 1, name, JSON.stringify(columns), JSON.stringify(rows)],
    );
  }
}
const planOf = (objects: IntakePlan['objects']): IntakePlan => ({ version: 1, objects });
async function project(
  objects: IntakePlan['objects'],
  sheets: Sheets,
  options: JsonObject = {},
  w = ws,
): Promise<string> {
  const projectId = newId();
  await sql(
    w,
    `insert into tenant.intake_projects
       (tenant_id, id, name, owner_user_id, source_kind, plan, version, options)
     values ($1::uuid, $2::uuid, 'Old system', $3::uuid, 'files', $4::jsonb, 1, $5::jsonb)`,
    [projectId, w.me, JSON.stringify(planOf(objects)), JSON.stringify(options)],
  );
  await stage(projectId, sheets, w);
  return projectId;
}
const setProject = (projectId: string, what: string, value: unknown) =>
  sql(
    ws,
    `update tenant.intake_projects set ${what} where tenant_id = $1::uuid and id = $2::uuid`,
    [projectId, JSON.stringify(value)],
  );
const setPlan = (projectId: string, objects: IntakePlan['objects']) =>
  setProject(projectId, 'plan = $3::jsonb, version = version + 1', planOf(objects));
const setOptions = (projectId: string, options: JsonObject) =>
  setProject(projectId, 'options = $3::jsonb', options);

// ---------- a preview ----------

const newRun = (projectId: string, w = ws) => addRun(w, { projectId, kind: 'preview' });
/** One slice of the run. */
const slice = (runId: string, options: IntakePreviewOptions = {}, w = ws): Promise<JobResult> =>
  runIntakePreview(contextOf(PREVIEW_JOB, w.db, { runId }), options);
/** Slices until the run has ended; `between` is asked after each. Answers how many there were. */
async function toEnd(
  runId: string,
  options: IntakePreviewOptions = {},
  between: (n: number) => Promise<unknown> = async () => {},
  w = ws,
): Promise<number> {
  for (let n = 1; n < 500; n++) {
    const answer = await slice(runId, options, w);
    if (!answer) return n;
    expect(answer).toEqual({ again: { afterSeconds: 0 } });
    await between(n);
  }
  throw new Error('the preview does not end');
}
interface Run {
  state: string;
  error: string | null;
  phase: string;
  cursor: JsonObject;
  counts: RunCounts;
  version: number | null;
}
const runOf = async (runId: string, w = ws): Promise<Run> => {
  const [run] = await sql<Run>(
    w,
    `select state, error_code as error, phase, cursor, counts, plan_version as version
       from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );
  return run as Run;
};
const previewOf = async (projectId: string): Promise<string | null> => {
  const [row] = await sql<{ id: string | null }>(
    ws,
    `select preview_run_id::text as id from tenant.intake_projects
      where tenant_id = $1::uuid and id = $2::uuid`,
    [projectId],
  );
  return row?.id ?? null;
};
/** A preview that ends well; its counts. */
async function preview(
  projectId: string,
  options: IntakePreviewOptions = {},
  w = ws,
): Promise<RunCounts> {
  const runId = await newRun(projectId, w);
  await toEnd(runId, options, undefined, w);
  const run = await runOf(runId, w);
  expect([run.state, run.error]).toEqual(['done', null]);
  return run.counts;
}
interface Staged {
  key: string;
  outcome: string | null;
  reason: string | null;
  issues: { field: string; code: string }[];
  recordId: string | null;
  result: string | null;
}
const staged = (projectId: string, table: string, w = ws) =>
  sql<Staged>(
    w,
    `select r.source_key as key, r.outcome, r.reason, r.issues, r.record_id::text as "recordId",
            r.result
       from tenant.intake_rows r
       join tenant.intake_objects o using (tenant_id, project_id, object_no)
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid and o.object_key = $3
      order by r.row_no`,
    [projectId, table],
  );
/** Each row in a line: its key, the outcome, the reason, and its issues as `field:code`. */
const told = async (projectId: string, table: string, w = ws) =>
  (await staged(projectId, table, w)).map(({ key, outcome, reason, issues }) =>
    [
      ...[key.replace('i:', ''), outcome, reason],
      ...issues.map(({ field: of, code }) => `${of}:${code}`),
    ]
      .filter((part) => part !== null)
      .join(' '),
  );
/** The numbers of a table that are not 0. */
const numbers = (counts: RunCounts, table: string) =>
  Object.fromEntries(
    Object.entries(counts.objects[table] ?? {}).filter(
      ([, n]) => n !== 0 && (typeof n === 'number' || Object.keys(n).length > 0),
    ),
  );

// ---------- a load ----------

const jobOf = (w: World) => ({
  ...{ db: w.db, tenantId: w.tenantId, idempotencyKey: `intake.load:${newId()}` },
});
/** A load of what is previewed, at work, with its mark. */
async function startLoad(projectId: string, w = ws): Promise<string> {
  const [row] = await sql<{ plan: JsonObject }>(
    w,
    'select plan from tenant.intake_projects where tenant_id = $1::uuid and id = $2::uuid',
    [projectId],
  );
  const mark = await w.db.read((tx) => loadMark(tx, projectId));
  return addRun(w, {
    ...{ projectId, kind: 'load', state: 'running' },
    plan: { plan: row?.plan as JsonObject, version: 1 },
    cursor: { [LOAD_MARK]: mark },
  });
}
/** Hands over the next batch of a table; null when its pass has nothing left. */
async function handNext(
  at: { projectId: string; runId: string; source: string; pass: 1 | 2; after: number },
  w = ws,
): Promise<{ importId: string | null; after: number } | null> {
  const { projectId, runId } = at;
  const [row] = await sql<{ plan: IntakePlan; options: JsonObject }>(
    w,
    'select plan, options from tenant.intake_projects where tenant_id = $1::uuid and id = $2::uuid',
    [projectId],
  );
  if (!row) throw new Error('no project');
  const run = { projectId, runId, ...row, after: at.after };
  const source = row.plan.objects.find((one) => one.source === at.source);
  if (!source) throw new Error('no such table');
  const batch = await prepareBatch(jobOf(w), run, source, at.pass);
  if (!batch) return null;
  if (batch.lines.length === 0) return { importId: null, after: batch.after };
  const importId = await inChange(w, async (tx) => {
    const made = await handOver(tx, run, batch);
    await tx.query(
      `update tenant.intake_runs set batch_import_id = $3::uuid
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, runId, made.importId],
    );
    return made.importId;
  });
  return { importId, after: batch.after };
}
/** T06C's real job until nothing is left to do. */
async function write(w = ws): Promise<void> {
  const ran = await runJobsUntilIdle({ tenantIds: [w.tenantId] });
  expect(ran.filter(({ outcome }) => outcome === 'failed')).toEqual([]);
}
const endLoad = (runId: string, w = ws) =>
  sql(
    w,
    `update tenant.intake_runs set state = 'done', finished_at = now(), batch_import_id = null
      where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );
/** Loads what is previewed: each table in its order, then the references to the own table. */
async function load(projectId: string, plan: IntakePlan['objects'], w = ws): Promise<void> {
  const runId = await startLoad(projectId, w);
  const { levels, later } = loadOrder(planOf(plan));
  const passes = [
    ...levels.flat().map((source) => ({ source, pass: 1 as const })),
    ...[...new Set(later.map((l) => l.object))].map((source) => ({ source, pass: 2 as const })),
  ];
  for (const { source, pass } of passes) {
    let after = 0;
    for (;;) {
      const next = await handNext({ projectId, runId, source, pass, after }, w);
      if (!next) break;
      after = next.after;
      if (next.importId === null) continue;
      await write(w);
      const at = { projectId, runId };
      const knownNow = await knownOf(jobOf(w), at);
      const settled = await settleImport(w.db, actor, runId, next.importId, { knownOf: knownNow });
      expect(settled.done).toBe(true);
    }
  }
  await endLoad(runId, w);
}
/** A project whose tables were previewed and loaded. */
async function loaded(
  objects: IntakePlan['objects'],
  sheets: Sheets,
  options: JsonObject = {},
): Promise<string> {
  const projectId = await project(objects, sheets, options);
  await preview(projectId);
  await load(projectId, objects);
  return projectId;
}
const recordOf = async (projectId: string, table: string, key: string): Promise<string> => {
  const [link] = await sql<{ id: string }>(
    ws,
    `select record_id::text as id from tenant.intake_links
      where tenant_id = $1::uuid and project_id = $2::uuid and source_object = $3
        and source_key = $4`,
    [projectId, table, `i:${key}`],
  );
  if (!link) throw new Error(`no link of ${key}`);
  return link.id;
};

// ---------- what a workbook comes to ----------

const COLUMNS = ['Id', 'Name', 'Note', 'Mail', 'Firm', 'Value', 'Currency', 'Stage'];
const ALL_PEOPLE = object('people', 'x_person', [
  NAME,
  field('x_note', 'Note'),
  field('x_mail', 'Mail', { kind: 'email' }),
  field('x_firm', 'Firm', to('firms')),
  field('x_value', 'Value', { kind: 'money', decimal: '.', currency: { column: 'Currency' } }),
  field('x_stage', 'Stage', {
    ...{ kind: 'choice', other: 'empty' },
    map: { Won: { optionId: 'won' }, Hot: { newOption: 'Hot' }, Warm: { newOption: 'Warm' } },
  }),
]);
const person = (id: string, name: string, more: Record<string, string> = {}): string[] =>
  COLUMNS.map((column) => ({ Id: id, Name: name, ...more })[column] ?? '');
const SAME = person('p1', 'Same', { Firm: 'f1', Value: '10.50', Currency: 'EUR' });
const BOOK: Sheets = {
  people: [
    COLUMNS,
    SAME,
    person('p2', 'Before', { Note: 'Old note' }),
    person('p3', 'Theirs'),
    person('p4', 'Gone'),
  ],
  firms: [
    ['Id', 'Name', 'Parent'],
    ['f1', 'Acme', ''],
    ['f2', 'Beta', 'f1'],
  ],
};
const NEW_BOOK: Sheets = {
  people: [
    COLUMNS,
    SAME,
    person('p2', 'After'),
    person('p3', 'Ours'),
    person('p4', 'Gone too'),
    person('p5', 'First of two', { Value: '1000', Currency: 'EUR' }),
    person('p5', 'New', { Firm: 'f3', Value: '1.25', Currency: 'EUR' }),
    person('p6', 'Bad', { Mail: 'no address', Firm: 'f9', Value: 'much', Currency: 'EUR' }),
    person('p7', ''),
    person('p8', 'Foreign', { Value: '7', Currency: 'USD', Stage: 'Hot' }),
    person('p9', 'Warm', { Stage: 'Warm' }),
    person('p10', 'Hot', { Stage: 'Hot' }),
    person('p11', 'Won', { Stage: 'Won' }),
  ],
  firms: [
    ['Id', 'Name', 'Parent'],
    ['f1', 'Acme', ''],
    ['f2', 'Beta', 'f3'],
    ['f3', 'Gamma', 'f1'],
  ],
};
const BOTH = [ALL_PEOPLE, FIRMS];

describe('a workbook', () => {
  it('says of every row what an import does and why, and counts it', async () => {
    const projectId = await loaded(BOTH, BOOK);
    await edit(PERSON, await recordOf(projectId, 'people', 'p3'), { x_name: 'By hand' });
    const gone = await recordOf(projectId, 'people', 'p4');
    const store = await storeOf(other);
    await store.remove(PERSON, gone, { expectedVersion: 1 });
    await stage(projectId, NEW_BOOK);

    const counts = await preview(projectId);
    expect(await told(projectId, 'people')).toEqual([
      'p1 unchanged',
      'p2 update',
      'p3 skip changed_here',
      'p4 skip record_gone',
      'p5 skip duplicate_source_id',
      'p5 create',
      'p6 create x_mail:invalid_email x_firm:reference_not_found x_value:invalid_money',
      'p7 skip required x_name:required',
      'p8 create x_stage:needs_option',
      'p9 create x_stage:needs_option',
      'p10 create x_stage:needs_option',
      'p11 create',
    ]);
    // Only the parent of Beta is another.
    expect(await told(projectId, 'firms')).toEqual(['f1 unchanged', 'f2 update', 'f3 create']);
    expect(numbers(counts, 'people')).toEqual({
      ...{ rows: 12, create: 6, update: 1, unchanged: 1, skip: 4 },
      reasons: { changed_here: 1, record_gone: 1, duplicate_source_id: 1, required: 1 },
      issues: { invalid_email: 1, invalid_money: 1, reference_not_found: 1, needs_option: 3 },
      clears: { x_note: 1, x_mail: 1, x_firm: 1, x_value: 1, x_stage: 1 },
    });
    expect(numbers(counts, 'firms')).toEqual({ rows: 3, create: 1, update: 1, unchanged: 1 });
    const sum = { object: 'people', fieldKey: 'x_value', written: null };
    expect(counts.totals).toEqual([
      { ...sum, currency: 'EUR', source: 1050 + 125 },
      { ...sum, currency: 'USD', source: 700 },
    ]);
    expect(counts.noHome).toEqual({
      ...{ objects: [], columns: [] },
      options: [{ object: 'people', column: 'Stage', distinct: 2, count: 3 }],
    });
    // Each row to be written has its record, and the changed one of the other option too.
    for (const { outcome, recordId } of await staged(projectId, 'people')) {
      expect(recordId === null).toBe(outcome === 'skip');
    }

    await setOptions(projectId, { onChangedHere: 'overwrite' });
    const over = await preview(projectId);
    expect((await told(projectId, 'people'))[2]).toBe('p3 update');
    expect(over.objects.people).toMatchObject({ update: 2, skip: 3 });
  });

  it('counts rows without an id that say the same as identical, not as duplicates', async () => {
    const projectId = await project([PEOPLE], {
      people: [
        ['Id', 'Name', 'Note'],
        ['', 'Twin', ''],
        ['', 'Twin', ''],
        ['', 'Else', ''],
      ],
    });
    const counts = await preview(projectId);
    expect(numbers(counts, 'people')).toEqual({ rows: 3, create: 3, identicalRows: 1 });
  });

  it('skips a row whose cells are more than one import takes', async () => {
    const long = 'x'.repeat(IMPORT_MAX_BYTES);
    const projectId = await project([PEOPLE], {
      people: [
        ['Id', 'Name', 'Note'],
        ['1', 'Long', long],
        ['2', 'Short', ''],
      ],
    });
    const counts = await preview(projectId);
    expect(await told(projectId, 'people')).toEqual(['1 skip row_too_large', '2 create']);
    expect(numbers(counts, 'people')).toEqual({
      ...{ rows: 2, create: 1, skip: 1, reasons: { row_too_large: 1 } },
    });
  });

  it('sums at most ten fields of money of a table', async () => {
    const amount: Transform = { kind: 'money', decimal: '.', currency: { fixed: 'EUR' } };
    const projectId = await project(
      [
        object(
          'bills',
          'x_bill',
          AMOUNTS.map((key) => field(key, key, amount)),
        ),
      ],
      {
        bills: [
          ['Id', ...AMOUNTS],
          ['1', ...AMOUNTS.map((_, i) => `${i + 1}`)],
        ],
      },
    );
    const { totals } = await preview(projectId);
    expect(totals).toEqual(
      AMOUNTS.slice(0, 10).map((fieldKey, i) => ({
        ...{ object: 'bills', fieldKey, currency: 'EUR', source: 100 * (i + 1), written: null },
      })),
    );
  });

  it('writes nothing outside staging, its run and the log', async () => {
    const projectId = await loaded(BOTH, BOOK);
    await stage(projectId, NEW_BOOK);
    const runId = await newRun(projectId);
    const before = await rowsOutside();
    expect(Object.keys(before).length).toBeGreaterThan(50);
    await toEnd(runId, { pageRows: 3, sliceMs: 0 });
    expect((await runOf(runId)).state).toBe('done');
    expect(await rowsOutside()).toEqual(before);
  });

  it('keeps names, numbers and codes in the cursor, the counts and the log, never a value', async () => {
    const mark = `v${newId().slice(-8)}`;
    const projectId = await project([ALL_PEOPLE, FIRMS], {
      people: [
        COLUMNS,
        person(`${mark}1`, `${mark} name`, { Note: mark, Firm: `${mark}f`, Mail: mark }),
        person(`${mark}1`, `${mark} name`, { Value: mark, Currency: mark, Stage: mark }),
      ],
      firms: [
        ['Id', 'Name', 'Parent'],
        [`${mark}f`, mark, `${mark}g`],
      ],
    });
    const runId = await newRun(projectId);
    const seen: unknown[] = [];
    await toEnd(runId, { sliceMs: 0, pageRows: 1 }, async () => seen.push(await runOf(runId)));
    seen.push(await runOf(runId), await logOf(ws, runId));
    const [{ rows } = { rows: '' }] = await sql<{ rows: string }>(
      ws,
      `select jsonb_agg(r.issues)::text as rows from tenant.intake_rows r
        where r.tenant_id = $1::uuid and r.project_id = $2::uuid`,
      [projectId],
    );
    expect(seen.length).toBeGreaterThan(10);
    expect(`${JSON.stringify(seen)}${rows}`).not.toContain(mark);
  });
});

/** The rows of every tenant table but the staged ones, the run and the log; of records and links whole. */
async function rowsOutside(): Promise<Record<string, unknown>> {
  const tables = await sql<{ name: string }>(
    ws,
    `select c.relname as name from pg_class c
       join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id'
      where $1::uuid is not null and c.relnamespace = 'tenant'::regnamespace
        and c.relkind in ('r', 'p') and not c.relispartition
        and c.relname not in ('intake_rows', 'intake_keys', 'intake_runs')
        and c.relname !~ '^(audit_log|outbox)'
      order by 1`,
  );
  const whole = /^(records|record_versions|intake_links|intake_writes|imports|import_chunks)$/;
  const found: Record<string, unknown> = {};
  for (const { name } of tables) {
    const what = whole.test(name)
      ? `md5(coalesce(string_agg(t::text, '' order by t::text), ''))`
      : '0';
    const [row] = await sql(
      ws,
      `select count(*)::int as n, ${what} as hash from tenant."${name}" t where tenant_id = $1::uuid`,
    );
    found[name] = row;
  }
  return found;
}

// ---------- after a load ----------

describe('the same source again', () => {
  const SCORED = [object('people', 'x_person', [NAME, SCORE])];
  const rows = (name: string, score: string): Sheets => ({
    people: [
      ['Id', 'Name', 'Score'],
      ['1', name, score],
    ],
  });

  it('is unchanged, and an empty cell leaves the default until another cell changes', async () => {
    const projectId = await loaded(SCORED, rows('Ann', ''));
    const id = await recordOf(projectId, 'people', '1');
    expect(await fieldOf(PERSON, id, 'x_score')).toBe(7);

    const same = await preview(projectId);
    expect(numbers(same, 'people')).toEqual({ rows: 1, unchanged: 1 });
    await load(projectId, SCORED);
    expect(await fieldOf(PERSON, id, 'x_score')).toBe(7);

    await stage(projectId, rows('Anna', ''));
    const other = await preview(projectId);
    expect(numbers(other, 'people')).toEqual({ rows: 1, update: 1, clears: { x_score: 1 } });
    await load(projectId, SCORED);
    expect(await fieldOf(PERSON, id, 'x_name')).toBe('Anna');
    expect((await fieldOf(PERSON, id, 'x_score')) ?? null).toBeNull();
  });

  it('is judged anew though the load left a result on each row, and can be loaded again', async () => {
    const projectId = await loaded(SCORED, rows('Ann', '1'));
    expect((await staged(projectId, 'people'))[0]?.result).toBe('created');
    // Only the plan is another, so the rows of the load are still there.
    await setPlan(projectId, [object('people', 'x_person', [NAME])]);
    await preview(projectId);
    expect(await staged(projectId, 'people')).toEqual([
      expect.objectContaining({ outcome: 'update', result: null }),
    ]);
    const runId = await startLoad(projectId);
    const next = await handNext({ projectId, runId, source: 'people', pass: 1, after: 0 });
    expect(next?.importId).toBeTypeOf('string');
    await write();
    await endLoad(runId);
  });

  it('a value that was dropped is an update once it can be read, and once it is empty', async () => {
    const plan = [object('people', 'x_person', [NAME, field('x_mail', 'Mail', { kind: 'email' })])];
    const people = (mail: string): Sheets => ({
      people: [
        ['Id', 'Name', 'Mail'],
        ['1', 'Ann', mail],
      ],
    });
    const projectId = await loaded(plan, people('no address'));
    const [same, valid, empty] = [
      await preview(projectId),
      await stage(projectId, people('ann@example.test')).then(() => preview(projectId)),
      await stage(projectId, people('')).then(() => preview(projectId)),
    ];
    expect(numbers(same, 'people')).toEqual({
      ...{ rows: 1, unchanged: 1, issues: { invalid_email: 1 } },
    });
    expect(numbers(valid, 'people')).toEqual({ rows: 1, update: 1 });
    expect(numbers(empty, 'people')).toEqual({ rows: 1, update: 1, clears: { x_mail: 1 } });
  });

  it('is an update when the plan or an option makes something else of a row', async () => {
    const plan = [
      object('people', 'x_person', [NAME, field('x_tel', 'Tel', { kind: 'phone' })]),
      FIRMS,
    ];
    const sheets: Sheets = {
      people: [
        ['Id', 'Name', 'Tel', 'Else'],
        ['1', 'Ann', '020 123 45 67', 'Bea'],
      ],
      firms: [
        ['Id', 'Name', 'Parent'],
        ['f1', 'Acme', ''],
      ],
    };
    const projectId = await loaded(plan, sheets, { defaultCountry: 'NL' });
    expect((await preview(projectId)).objects.people).toMatchObject({ unchanged: 1 });
    await setOptions(projectId, { defaultCountry: 'BE' });
    expect((await preview(projectId)).objects.people).toMatchObject({ update: 1, unchanged: 0 });
    await setOptions(projectId, { defaultCountry: 'NL' });
    expect((await preview(projectId)).objects.people).toMatchObject({ unchanged: 1 });
    const renamed = object('people', 'x_person', [
      field('x_name', 'Else'),
      field('x_tel', 'Tel', { kind: 'phone' }),
    ]);
    await setPlan(projectId, [renamed, FIRMS]);
    const counts = await preview(projectId);
    expect(counts.objects.people).toMatchObject({ update: 1, unchanged: 0 });
    expect(counts.objects.firms).toMatchObject({ unchanged: 1 });
  });

  it('a parent that only came in a later file makes its child an update', async () => {
    const firms = (...rows: string[][]): Sheets => ({ firms: [['Id', 'Name', 'Parent'], ...rows] });
    const projectId = await loaded([FIRMS], firms(['f1', 'Child', 'f2']));
    const same = await preview(projectId);
    expect(numbers(same, 'firms')).toEqual({
      ...{ rows: 1, update: 1, issues: { reference_not_found: 1 } },
    });
    await stage(projectId, firms(['f1', 'Child', 'f2'], ['f2', 'Parent', '']));
    const counts = await preview(projectId);
    expect(await told(projectId, 'firms')).toEqual(['f1 update', 'f2 create']);
    expect(numbers(counts, 'firms')).toEqual({ rows: 2, create: 1, update: 1 });
    await load(projectId, [FIRMS]);
    expect(await fieldOf(FIRM, await recordOf(projectId, 'firms', 'f1'), 'x_parent')).toBe(
      await recordOf(projectId, 'firms', 'f2'),
    );
    expect(numbers(await preview(projectId), 'firms')).toEqual({ rows: 2, unchanged: 2 });
  });
});

// ---------- a table that refers to itself ----------

describe('references to the own table', () => {
  it('a row left out because of its parent takes those with it whose parent it is', async () => {
    const strict = [
      object('firms', 'x_firm', [NAME, field('x_parent', 'Parent', to('firms'), 'skip_row')]),
    ];
    const projectId = await project(strict, {
      firms: [
        ['Id', 'Name', 'Parent'],
        // Each stands before the one it needs, so each falls out in a round of its own.
        ['f1', 'Grandchild', 'f2'],
        ['f2', 'Child', 'f3'],
        ['f3', 'Orphan', 'f9'],
        ['f4', 'Fine', 'f5'],
        ['f5', 'Its parent', ''],
      ],
    });
    const counts = await preview(projectId);
    expect(await told(projectId, 'firms')).toEqual([
      'f1 skip reference_not_imported x_parent:reference_not_imported',
      'f2 skip reference_not_imported x_parent:reference_not_imported',
      'f3 skip reference_not_found x_parent:reference_not_found',
      'f4 create',
      'f5 create',
    ]);
    expect(numbers(counts, 'firms')).toEqual({
      ...{ rows: 5, create: 2, skip: 3 },
      reasons: { reference_not_imported: 2, reference_not_found: 1 },
    });
  });

  it('are left out by a person who may not change what is there', async () => {
    await giveRole('adder');
    const projectId = await project([FIRMS], {
      firms: [
        ['Id', 'Name', 'Parent'],
        ['f1', 'Child', 'f2'],
        ['f2', 'Parent', ''],
      ],
    });
    const counts = await preview(projectId);
    expect(await told(projectId, 'firms')).toEqual(['f1 create x_parent:forbidden', 'f2 create']);
    expect(numbers(counts, 'firms')).toEqual({ rows: 2, create: 2, issues: { forbidden: 1 } });
  });
});

// ---------- rights ----------

describe('the rights of the person', () => {
  const sheets = (name: string): Sheets => ({
    people: [
      ['Id', 'Name', 'Note'],
      ['1', name, ''],
      ['2', 'New', ''],
    ],
  });

  it('who may create and not read makes new rows; a linked one is gone for them', async () => {
    const projectId = await loaded([PEOPLE], {
      people: [
        ['Id', 'Name', 'Note'],
        ['1', 'Ann', ''],
      ],
    });
    await stage(projectId, sheets('Anna'));
    await giveRole('writer');
    await preview(projectId);
    expect(await told(projectId, 'people')).toEqual(['1 skip record_gone', '2 create']);
    await giveRole('adder');
    await preview(projectId);
    expect(await told(projectId, 'people')).toEqual(['1 skip forbidden :forbidden', '2 create']);
  });

  it('a plan the person may not import by ends the run, at the start and in the last slice', async () => {
    const projectId = await project([PEOPLE], sheets('Ann'));
    await giveRole('reader');
    const first = await newRun(projectId);
    expect(await toEnd(first, { sliceMs: 0 })).toBe(1);
    expect(await runOf(first)).toMatchObject({ state: 'failed', error: 'plan_refused' });

    await giveRole('all');
    const second = await newRun(projectId);
    await toEnd(second, { sliceMs: 0 }, async () => {
      if ((await runOf(second)).phase === 'sum') await giveRole('reader');
    });
    expect(await runOf(second)).toMatchObject({ state: 'failed', error: 'plan_refused' });
    expect(await previewOf(projectId)).toBeNull();
  });
});

// ---------- defaults ----------

describe('the defaults of a new row', () => {
  const NUMBER: Transform = { kind: 'number', decimal: '.' };
  const VISITS = object('visits', 'x_visit', [
    field('x_base', 'Base', NUMBER),
    field('x_contact', 'Contact'),
  ]);
  const ROWS = [
    ['1', '3', 'ann@example.test'],
    // No base: its default is no value the default of the required field could read.
    ['2', '', 'bob@example.test'],
    // What the default makes of this contact is no address.
    ['3', '3', 'by phone'],
  ];
  /** What the store says when the person makes a record of each row, in the words of `told`. */
  const stored = async (): Promise<string[]> => {
    const store = await storeOf(ws.me);
    const ids = FIELD_IDS[VISIT] ?? {};
    const keyOf = new Map(Object.entries(ids).map(([key, id]) => [id, key]));
    const said: string[] = [];
    for (const [key, base, contact] of ROWS) {
      const values = {
        ...(base !== '' && { [ids.x_base as string]: Number(base) }),
        [ids.x_contact as string]: contact,
      };
      const line = await store.create(VISIT, { values }).then(
        () => `${key} create`,
        (error: unknown) => {
          const errors = rowErrors(error, keyOf);
          const issues = errors.map(({ field: of, message }) => `${of ?? ''}:${message}`);
          return [key, 'skip', errors[0]?.message, ...issues].join(' ');
        },
      );
      said.push(line);
    }
    return said;
  };

  it.each<[RoleName, string[]]>([
    [
      'all',
      [
        '1 create',
        '2 skip required x_need:required',
        '3 skip invalid_format x_mail:invalid_format',
      ],
    ],
    [
      'mailless',
      [
        '1 create',
        '2 skip required x_need:required',
        '3 skip invalid_format x_mail:invalid_format',
      ],
    ],
    ['needless', ['1', '2', '3'].map((key) => `${key} skip forbidden :forbidden`)],
  ])(
    'are judged as the store gives them, also where the person may not write: %s',
    async (role, says) => {
      const projectId = await project([VISITS], { visits: [['Id', 'Base', 'Contact'], ...ROWS] });
      await giveRole(role);
      await preview(projectId);
      expect(await told(projectId, 'visits')).toEqual(says);
      expect(await stored()).toEqual(says);
    },
  );
});

// ---------- documents and legal entities ----------

describe('documents', () => {
  it('lines are judged against the documents of the same import, which need no entity named', async () => {
    const rules = { [INVOICE_IDS.invoice]: ALL, [INVOICE_IDS.line]: ALL };
    const made = await invoiceWorkspace({
      roles: { all: { rules } },
      features: ['records.csv', 'intake.core'],
    });
    const w: World = { ...made, me: made.members.all.userId };
    await ensureDefaultEntity(w.db, actor, { name: 'Main' });
    const plan = [
      object('lines', 'invoice_line', [
        field('description', 'Text'),
        field('quantity', 'Quantity', { kind: 'number', decimal: '.' }),
        field('unit_price', 'Price', { kind: 'money', decimal: '.', currency: { fixed: 'EUR' } }),
        field('invoice', 'Invoice', to('invoices')),
      ]),
      object('invoices', 'invoice', [field('buyer_reference', 'Reference')]),
    ];
    const projectId = await project(
      plan,
      {
        invoices: [
          ['Id', 'Reference'],
          ['i1', 'First'],
        ],
        lines: [
          ['Id', 'Text', 'Quantity', 'Price', 'Invoice'],
          ['l1', 'Work', '2', '10.00', 'i1'],
          ['l2', 'Lost', '1', '5.00', 'i9'],
        ],
      },
      {},
      w,
    );
    const counts = await preview(projectId, {}, w);
    expect(await told(projectId, 'invoices', w)).toEqual(['i1 create']);
    const [first, second] = await told(projectId, 'lines', w);
    expect(first).toBe('l1 create');
    expect(second).toMatch(/^l2 skip /);
    expect(counts.objects.lines).toMatchObject({ rows: 2, create: 1, skip: 1 });
  }, 60_000);
});

// ---------- what has no home (Q40.145) ----------

describe('what has no home', () => {
  const LEADS: Sheets = {
    leads: [
      ['Id', 'Name', 'Company', 'Status', 'Source', 'Empty', 'Amount', 'Money', 'First', 'Last'],
      ['1', 'Ann', 'Acme', 'Open', 'Web', ' ', '1', 'EUR', 'A', 'N'],
      ['2', 'Bob', '', 'Open', '\u00a0', '', '2', 'EUR', 'B', ''],
      ['3', 'Cat', 'Beta', 'Lost', '', null, '', '', '', ''],
    ],
    products: [
      ['Id', 'Name'],
      ['x', 'Bolt'],
      ['y', 'Nut'],
    ],
    empty: [['Id', 'Name']],
  };
  const plan = [
    object('leads', 'x_person', [
      NAME,
      {
        ...{ to: { fieldKey: 'x_note' }, from: { columns: ['First', 'Last'], join: ' ' } },
        ...{ transform: TEXT, onError: 'skip_value' },
      },
      field('x_value', 'Amount', { kind: 'money', decimal: '.', currency: { column: 'Money' } }),
      {
        to: { newField: { key: 'x_status', type: 'text', label: 'Status' } },
        ...{ from: { column: 'Status' }, transform: TEXT, onError: 'skip_value' },
      } as PlanField,
    ]),
  ];

  it('is counted by table and column, and the plan leaves it until a person settles it', async () => {
    const projectId = await project(plan, LEADS);
    const { noHome } = await preview(projectId, { pageRows: 2 });
    const column = { object: 'leads', reason: 'not_in_plan' };
    expect(noHome).toEqual({
      objects: [{ object: 'products', rows: 2, reason: 'not_in_plan' }],
      columns: [
        { ...column, column: 'Company', filled: 2 },
        { ...column, column: 'Status', filled: 3, reason: 'needs_new' },
        { ...column, column: 'Source', filled: 1 },
      ],
      options: [],
    });

    const unused = () => ws.db.read((tx) => unusedOf(tx, { id: projectId }));
    const columns = [
      { object: 'leads', column: 'Company', filled: 2 },
      { object: 'leads', column: 'Source', filled: 1 },
    ];
    const tables = [{ object: 'products', rows: 2 }];
    expect(await unused()).toEqual({ columns, tables });
    const settled = (table: string, name: string | null) => ({
      ...{ table, column: name, by: ws.me, at: '2026-12-01T00:00:00.000Z' },
    });
    const settle = (...parts: ReturnType<typeof settled>[]) =>
      setProject(projectId, 'plan_settled = $3::jsonb', parts);
    await settle(settled('leads', 'Source'));
    expect(await unused()).toEqual({ columns: columns.slice(0, 1), tables });
    await settle(settled('leads', 'Source'), settled('products', null));
    expect(await unused()).toEqual({ columns: columns.slice(0, 1), tables: [] });
    // The table with all its columns.
    await settle(settled('leads', null));
    expect(await unused()).toEqual({ columns: [], tables });
  });

  it('does not name a column by which another table finds its rows', async () => {
    const people = object('people', 'x_person', [
      NAME,
      field('x_firm', 'Firm', to('firms', { column: 'Code' })),
    ]);
    const projectId = await project([people, object('firms', 'x_firm', [NAME])], {
      people: [
        ['Id', 'Name', 'Firm'],
        ['1', 'Ann', 'ac'],
      ],
      firms: [
        ['Id', 'Name', 'Code', 'Town'],
        ['f1', 'Acme', 'AC', 'Breda'],
      ],
    });
    const { noHome } = await preview(projectId);
    expect(await told(projectId, 'people')).toEqual(['1 create']);
    const town = { object: 'firms', column: 'Town', filled: 1 };
    expect(noHome.columns).toEqual([{ ...town, reason: 'not_in_plan' }]);
    const left = await ws.db.read((tx) => unusedOf(tx, { id: projectId }));
    expect(left.columns).toEqual([town]);
  });

  it('is counted with the cells of a row read once, however many columns there are', async () => {
    const columns = Array.from({ length: 200 }, (_, i) => `C${i}`);
    // Long enough, and too mixed to be pressed small, for the cells to be stored apart from their row.
    const rows = Array.from({ length: 20 }, () => columns.map((_, i) => (i % 2 ? newId() : ' ')));
    const projectId = await project([], { wide: [columns, ...rows] });
    const at = { projectId, objectNo: 1 };
    const places = columns.map((_, place) => place);
    const filled = await ws.db.read((tx) => filledOf(tx, at, places));
    expect(filled).toEqual(new Map(places.filter((i) => i % 2).map((place) => [place, 20])));

    /** The pages of the database the statement of `filledOf` asks for. */
    const pagesRead = (of: number[]): Promise<number> =>
      ws.db.read(async (tx) => {
        let pages = 0;
        const explained = {
          tenantId: tx.tenantId,
          query: async (text: string, params: unknown[]) => {
            const [row] = await tx.query<Record<string, unknown>>(
              `explain (analyze, buffers, format json) ${text}`,
              params,
            );
            const told = row?.['QUERY PLAN'];
            const [{ Plan }] = typeof told === 'string' ? JSON.parse(told) : told;
            pages = Plan['Shared Hit Blocks'] + Plan['Shared Read Blocks'];
            return [];
          },
        } as unknown as TenantReadTx;
        await filledOf(explained, at, of);
        return pages;
      });
    const [few, many] = [await pagesRead([1]), await pagesRead(places)];
    // More than one page a row: the cells do stand apart.
    expect(few).toBeGreaterThan(rows.length);
    expect(many).toBeLessThan(2 * few);
  });

  it('names a table of a new type, whose rows are skipped', async () => {
    const products = {
      ...object('products', 'x', [
        {
          to: { newField: { key: 'x_name', type: 'text', label: 'Name' } },
          ...{ from: { column: 'Name' }, transform: TEXT, onError: 'skip_value' },
        } as PlanField,
      ]),
      target: { newType: { key: 'x_product', label: 'Product' } },
    } as unknown as IntakePlan['objects'][0];
    const projectId = await project([...plan, products], LEADS);
    const { noHome, objects } = await preview(projectId);
    expect(noHome.objects).toEqual([{ object: 'products', rows: 2, reason: 'needs_new' }]);
    expect(noHome.columns.filter((c) => c.object === 'products')).toEqual([
      { object: 'products', column: 'Name', filled: 2, reason: 'needs_new' },
    ]);
    expect(objects.products).toMatchObject({ rows: 2, skip: 2, reasons: { needs_new: 2 } });
    const left = await ws.db.read((tx) => unusedOf(tx, { id: projectId }));
    expect(left.tables).toEqual([]);
  });
});

// ---------- the run ----------

describe('the run', () => {
  it('waits while an import of an earlier run may still write, then finds what it wrote', async () => {
    const sheets: Sheets = {
      people: [
        ['Id', 'Name', 'Note'],
        ['1', 'Ann', ''],
      ],
    };
    const projectId = await project([PEOPLE], sheets);
    await preview(projectId);
    const loadRun = await startLoad(projectId);
    await handNext({ projectId, runId: loadRun, source: 'people', pass: 1, after: 0 });
    // The load was ended while its import was still at work.
    await sql(
      ws,
      `update tenant.intake_runs set state = 'cancelled', finished_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [loadRun],
    );
    const runId = await newRun(projectId);
    for (let i = 0; i < 2; i++) {
      expect(await slice(runId)).toEqual({ again: { afterSeconds: PREVIEW_WAIT_SECONDS } });
    }
    expect(await runOf(runId)).toMatchObject({ state: 'running', cursor: {} });
    expect((await staged(projectId, 'people'))[0]?.outcome).toBe('create');
    await write();
    await toEnd(runId);
    // Not made a second time. What the import wrote of it nobody knows (`settleEarlier`).
    expect(await told(projectId, 'people')).toEqual(['1 update']);
  });

  /** A project of a few pages of 7, loaded before: every phase has something to do. */
  async function pages(): Promise<string> {
    const names = Array.from({ length: 23 }, (_, i) => `n${i}`);
    const sheets = (suffix: string): Sheets => ({
      people: [
        COLUMNS,
        ...names.map((name, i) =>
          person(name, i % 3 === 0 ? `${name}${suffix}` : name, {
            Firm: `f${i % 4}`,
            Value: `${i}.10`,
            Currency: i % 5 === 0 ? 'USD' : 'EUR',
            ...(i % 6 === 0 && { Stage: i % 12 === 0 ? 'Hot' : 'Warm' }),
          }),
        ),
        person('n1', 'Again'),
      ],
      firms: [
        ['Id', 'Name', 'Parent'],
        ...names.slice(0, 16).map((_, i) => [`f${i}`, `Firm ${i}`, i === 0 ? 'f15' : `f${i - 1}`]),
      ],
    });
    const projectId = await loaded(BOTH, sheets(''));
    await stage(projectId, sheets(' new'));
    // What an earlier run left on every row, for `clear`.
    await sql(
      ws,
      `update tenant.intake_rows set outcome = 'skip', reason = 'left', result = 'skipped',
              issues = '[{"field": "x", "code": "left"}]', record_id = gen_random_uuid(),
              source_key = 'left' where tenant_id = $1::uuid and project_id = $2::uuid`,
      [projectId],
    );
    await sql(
      ws,
      `insert into tenant.intake_keys (tenant_id, project_id, object_no, column_no, key_hash, row_no)
       select $1::uuid, $2::uuid, 1, 1, 'left', n from generate_series(1, 20) n`,
      [projectId],
    );
    return projectId;
  }

  it('counts the same in pages of 7 with a stop after each of them, also in `clear`', async () => {
    const projectId = await pages();
    const [cut, phases] = [await newRun(projectId), [] as string[]];
    const progress: number[] = [];
    const slices = await toEnd(cut, { pageRows: 7, sliceMs: 0 }, async () => {
      const { phase, cursor } = await runOf(cut);
      phases.push(phase);
      progress.push(previewCursorOf(cursor)?.done ?? -1);
    });
    const byPage = await runOf(cut);
    const decided = () => Promise.all(['people', 'firms'].map((table) => told(projectId, table)));
    const rows = await decided();
    // 40 rows: the pages of `clear` are cut after 7, 14, 21, 28 and 35 of them.
    expect(phases.filter((phase) => phase === 'clear')).toHaveLength(5);
    expect([...new Set(phases)]).toEqual([
      ...['clear', 'clear_keys', 'keys', 'duplicates', 'check', 'sum'],
    ]);
    expect(slices).toBeGreaterThan(20);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
    expect(progress.at(-1)).toBe(40);
    expect(byPage).toMatchObject({ state: 'done', version: 1, cursor: { done: 40, total: 40 } });
    expect(await previewOf(projectId)).toBe(cut);
    // A key that stays would lead a reference to whatever row stands in its place now.
    const old = await sql(
      ws,
      `select 1 from tenant.intake_keys
        where tenant_id = $1::uuid and project_id = $2::uuid and key_hash = 'left'`,
      [projectId],
    );
    expect(old).toEqual([]);

    expect(await preview(projectId)).toEqual(byPage.counts);
    expect(await decided()).toEqual(rows);
    expect(rows.flat().join()).not.toContain('left');
    expect(numbers(byPage.counts, 'people')).toMatchObject({
      ...{ rows: 24, update: 8, unchanged: 15, skip: 1 },
    });
  });

  it('a slice the runner cut off writes nothing once another one went on', async () => {
    const projectId = await pages();
    const runId = await newRun(projectId);
    const cut = { pageRows: 7, sliceMs: 0 };
    await slice(runId, cut);
    // It has read where the run stands, and only then the others write their pages.
    const read = ws.db.read;
    let wentOn: Run | null = null;
    const reads = vi.spyOn(ws.db, 'read').mockImplementationOnce(async (fn) => {
      const answer = await read(fn);
      for (let i = 0; i < 9; i++) await slice(runId, cut);
      wentOn = await runOf(runId);
      return answer;
    });
    const answer = await slice(runId, cut);
    reads.mockRestore();
    expect(wentOn).not.toBeNull();
    expect(answer).toEqual({ again: { afterSeconds: 0 } });
    expect(await runOf(runId)).toEqual(wentOn);
    await toEnd(runId, cut);
    const { counts } = await runOf(runId);
    expect(await preview(projectId)).toEqual(counts);
  });

  const SMALL: Sheets = {
    people: [
      ['Id', 'Name', 'Note'],
      ['1', 'Ann', ''],
      ['2', 'Bob', ''],
    ],
  };
  it.each<[string, (projectId: string) => Promise<unknown>]>([
    ['the plan', (id) => setPlan(id, [object('people', 'x_person', [NAME])])],
    ['the option for changed records', (id) => setOptions(id, { onChangedHere: 'overwrite' })],
    ['an option for cells', (id) => setOptions(id, { defaultCountry: 'BE' })],
    ['the staging', (id) => stage(id, { people: [...SMALL.people, ['3', 'Cat', '']] as Sheet })],
  ])('is outdated when %s is another by the end, and is no preview', async (_, turn) => {
    for (const at of ['clear', 'sum']) {
      const projectId = await project([PEOPLE], SMALL);
      await preview(projectId);
      expect(await previewOf(projectId)).not.toBeNull();
      const runId = await newRun(projectId);
      let turned = false;
      await toEnd(runId, { pageRows: 1, sliceMs: 0 }, async () => {
        // The rows of the earlier preview are being cleared: it counts no more.
        expect(await previewOf(projectId)).toBeNull();
        if (turned || (await runOf(runId)).phase !== at) return;
        turned = true;
        await turn(projectId);
      });
      expect(turned).toBe(true);
      expect(await runOf(runId)).toMatchObject({ state: 'failed', error: 'outdated' });
      expect(await previewOf(projectId)).toBeNull();
    }
  });

  it('is ended by whoever cancels it, and is no preview then', async () => {
    const ask = (runId: string) =>
      sql(
        ws,
        `update tenant.intake_runs set cancel_requested = true
          where tenant_id = $1::uuid and id = $2::uuid`,
        [runId],
      );
    const projectId = await project([PEOPLE], SMALL);
    const runId = await newRun(projectId);
    await slice(runId, { sliceMs: 0 });
    await ask(runId);
    expect(await toEnd(runId, { sliceMs: 0 })).toBe(1);
    expect(await runOf(runId)).toMatchObject({ state: 'cancelled' });
    expect(await previewOf(projectId)).toBeNull();
  });
});

// ---------- a refusal of the second pass ----------

describe('a reference to the own table that would be refused', () => {
  it('is a value that is not written, and the row stays what it is', async () => {
    const firms = (parent: string): Sheets => ({
      firms: [
        ['Id', 'Name', 'Parent'],
        ['f1', 'Top', ''],
        ['f2', 'Child', parent],
      ],
    });
    const projectId = await loaded([FIRMS], firms('f1'));
    // From now on a firm needs a parent, so none can be taken from it.
    const version = await sql<{ n: number }>(
      ws,
      'select max(version)::int as n from tenant.config_versions where tenant_id = $1::uuid',
    );
    await commitVersion(ws.db, actor, {
      ...{ source: 'upgrade', expectedVersion: version[0]?.n ?? 1, pins: [] },
      doc: docOf({ required: true }, 2),
    });
    await stage(projectId, firms(''));
    const counts = await preview(projectId);
    expect(await told(projectId, 'firms')).toEqual(['f1 unchanged', 'f2 update x_parent:required']);
    expect(numbers(counts, 'firms')).toEqual({
      ...{ rows: 2, update: 1, unchanged: 1, issues: { required: 1 } },
    });
  });
});
