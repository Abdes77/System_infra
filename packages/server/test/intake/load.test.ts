// The load (TIMPSS08; docs/design/part-40-core.md 5.4 "One turn", C9 to C11; autobuild/SPEC.md Q40.135
// to Q40.139): the job `intake.load` with the real preview, `startLoad` and T06C's real job, through
// the real runner where the order of the jobs matters and turn by turn where a load is stopped.
//
// `commitChange` is watched (`commits`): a test breaks a job off right after a commit, as a process
// that dies there, or lets something happen just before one.
import type { ConfigDoc } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { type Change, getTenantDb, type JsonObject, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import type { IntakePlan, PlanField, Transform } from '@erp/intake';
import { defineJob, enqueueJob, type JobResult } from '@erp/jobs';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { recordTables } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addOrganizationMember, removeOrganizationMember } from '../../src/auth/index.ts';
import { accessFor } from '../../src/context.ts';
import { cancelImport } from '../../src/imports/start.ts';
import { registerServerJobs } from '../../src/index.ts';
import { commitTurn, Overtaken } from '../../src/intake/load.ts';
import { finishLoad } from '../../src/intake/load-end.ts';
import { startLoad as start } from '../../src/intake/load-start.ts';
import { closeLoad, VERIFY } from '../../src/intake/report.ts';
import { ledgerOf, settleRun } from '../../src/intake/settle.ts';
import {
  cancelRun,
  ENDING,
  LOAD_JOB,
  PREVIEW_JOB,
  type RunCounts,
  runAtWork,
} from '../../src/intake/store.ts';
import { unusedOf } from '../../src/intake/unused.ts';
import {
  type IntakeLoadOptions,
  registerIntakeLoadJob,
  runIntakeLoad,
} from '../../src/jobs/intake-load.ts';
import { runIntakePreview } from '../../src/jobs/intake-preview.ts';
import { runIntakeSweep } from '../../src/jobs/intake-sweep.ts';
import { registerRecordsImportJob, runImport } from '../../src/jobs/records-import.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { seedTenant } from '../../src/testing.ts';
import { contextOf } from '../files/jobs-support.ts';
import { sendEvent } from '../isolation/intake-cases/support.ts';
import { addRun, inChange, sql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const commits = vi.hoisted(() => ({
  /** The actions committed since the last `watch`. */
  seen: [] as string[],
  /** Throws right after the commit with this number, once. */
  stopAfter: 0,
  /** Throws instead of every commit of this action. */
  refuse: null as string | null,
  /** Runs once, before the next commit of `action`. */
  before: null as { action: string; run: () => Promise<unknown> } | null,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    commitChange: async <T>(db: TenantDb, change: Change<T>): Promise<T> => {
      if (commits.refuse === change.action) throw new Error('refused by the test');
      const { before } = commits;
      if (before?.action === change.action) {
        commits.before = null;
        await before.run();
      }
      const result = await real.commitChange(db, change);
      commits.seen.push(change.action);
      if (commits.seen.length === commits.stopAfter) throw new Error('stopped by the test');
      return result;
    },
  };
});
const watch = (stopAfter = 0): void => {
  commits.seen = [];
  commits.stopAfter = stopAfter;
};

// ---------- the workspace ----------

const [FIRM, PERSON, DEAL] = [newId(), newId(), newId()];
const FIELDS: Record<string, Record<string, object>> = {
  [FIRM]: {
    x_name: { type: 'text' },
    x_code: { type: 'text', unique: true },
    x_parent: { type: 'reference', targetTypeId: FIRM },
  },
  [PERSON]: {
    x_name: { type: 'text' },
    x_level: { type: 'number', defaultValue: { formula: '7' } },
    x_tel: { type: 'phone' },
    x_firm: { type: 'reference', targetTypeId: FIRM },
  },
  [DEAL]: {
    x_name: { type: 'text' },
    x_value: { type: 'money' },
    x_person: { type: 'reference', targetTypeId: PERSON },
  },
};
const FIELD_IDS = Object.fromEntries(
  Object.entries(FIELDS).map(([type, fields]) => [
    type,
    Object.fromEntries(Object.keys(fields).map((key) => [key, newId()])),
  ]),
) as Record<string, Record<string, string>>;
const KEYS = new Map(
  Object.values(FIELD_IDS).flatMap((fields) =>
    Object.entries(fields).map(([key, id]) => [id, key]),
  ),
);

const yes = { allow: true };
const ALL = { read: yes, create: yes, update: yes, delete: yes };
/** What a role may do with people; with firms and deals each may do all. */
const ROLES = {
  all: { ...ALL, fields: {} },
  writer: { create: yes, fields: {} },
  updater: { read: yes, update: yes, fields: {} },
  telless: { ...ALL, fields: { [FIELD_IDS[PERSON]?.x_tel as string]: 'readonly' } },
};
type RoleName = keyof typeof ROLES;
const ROLE_IDS = Object.fromEntries(Object.keys(ROLES).map((key) => [key, newId()])) as Record<
  RoleName,
  string
>;
const en = (name: string) => ({ en: name });
const doc = {
  schemaVersion: 1,
  objects: [
    ...Object.entries({ x_firm: FIRM, x_person: PERSON, x_deal: DEAL }).map(([key, id]) => ({
      ...{ id, kind: 'record_type', key, rev: 1 },
      body: { name: en(key), pluralName: en(key), storage: 'json' },
    })),
    ...Object.entries(FIELDS).flatMap(([typeId, fields]) =>
      Object.entries(fields).map(([key, body], i) => ({
        ...{ id: FIELD_IDS[typeId]?.[key], kind: 'field', key, rev: 1 },
        body: { typeId, name: en(key), order: 10 * (i + 1), ...body },
      })),
    ),
    ...Object.entries(ROLES).map(([key, rule]) => ({
      ...{ id: ROLE_IDS[key as RoleName], kind: 'role', key: `x_${key}`, rev: 1 },
      body: {
        name: en(key),
        grants: {},
        rules: { [FIRM]: { ...ALL, fields: {} }, [DEAL]: { ...ALL, fields: {} }, [PERSON]: rule },
      },
    })),
  ],
} as unknown as ConfigDoc;

const actor = { userId: null, staffId: null, requestId: 'load-test' };
const FEATURES = ['intake.core', 'records.csv', 'notifications.inbox'];
const [ME, OTHER] = ['me', 'other'].map((who) => `${who}.${newId()}@example.test`) as [
  string,
  string,
];
let ws: { tenantId: string; db: TenantDb; me: string; other: string };
const giveRole = (role: RoleName) => setUserRoles(ws.db, actor, ws.me, [ROLE_IDS[role]]);
const EXPORT_JOB = 'loadtest.export';

beforeAll(async () => {
  const subdomain = `load${newId().replaceAll('-', '').slice(-12)}`;
  const { tenantId, users } = await seedTenant({ subdomain, plan: 'standard', users: [ME, OTHER] });
  const db = getTenantDb(tenantId);
  ws = { tenantId, db, me: users[ME] as string, other: users[OTHER] as string };
  for (const feature of FEATURES) await grantTenantFeature(tenantId, feature);
  await commitVersion(db, actor, {
    ...{ source: 'provision', expectedVersion: null, pins: [], doc },
  });
  await setUserRoles(db, actor, ws.other, [ROLE_IDS.all]);
  // Only the jobs a load needs: every other one waits for the same place of the workspace.
  resetJobs();
  registerServerJobs();
  // The index that keeps the codes of firms apart.
  await runJobsUntilIdle({ tenantIds: [tenantId] });
  resetJobs();
  registerRecordsImportJob();
  registerIntakeLoadJob();
  defineJob({
    ...{ name: EXPORT_JOB, queue: 'bulk', feature: 'intake.core' },
    handler: async () => undefined,
  });
}, 120_000);
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
  await closeConnections();
  vi.resetModules();
}, 30_000);
beforeEach(() => giveRole('all'));
afterEach(async () => {
  watch();
  Object.assign(commits, { refuse: null, before: null });
  await setCsv(true);
  // An import or a run a test only looked at must not go on in the next one.
  await sql(
    ws,
    `update tenant.intake_runs set state = 'cancelled', finished_at = now()
      where tenant_id = $1::uuid and state in ('queued', 'running', 'paused')`,
  );
  await sql(
    ws,
    `update tenant.imports set status = 'cancelled', finished_at = now() - interval '1 minute'
      where tenant_id = $1::uuid and status in ('queued', 'running')`,
  );
  await hold();
});

/** The person is a member again, with every right. */
const rejoin = () => addOrganizationMember(ws.tenantId, ws.me).then(() => giveRole('all'));
/** Switches the CSV import of the workspace, whose job writes the rows. */
const setCsv = (on: boolean) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides
          set features = coalesce(features, '{}'::jsonb) || jsonb_build_object('records.csv', $2::boolean)
        where tenant_id = $1::uuid`,
      [ws.tenantId, on],
    ),
  );
/** Takes the waiting events of the workspace away: nothing goes on by itself. */
const hold = () =>
  withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]),
  );

// ---------- a project ----------

const TEXT: Transform = { kind: 'text' };
const field = (
  fieldKey: string,
  column: string,
  transform: Transform = TEXT,
  onError: PlanField['onError'] = 'skip_value',
): PlanField => ({ to: { fieldKey }, from: { column }, transform, onError });
const to = (object: string): Transform => ({ kind: 'reference', object, by: 'sourceId' });
const table = (source: string, typeKey: string, fields: PlanField[]): IntakePlan['objects'][0] => ({
  ...{ source, target: { typeKey }, sourceId: 'Id', match: { by: 'link' }, fields },
});
const FIRMS = table('firms', 'x_firm', [
  field('x_name', 'Name'),
  field('x_code', 'Code'),
  field('x_parent', 'Parent', to('firms')),
]);
const PEOPLE = table('people', 'x_person', [
  field('x_name', 'Name'),
  field('x_level', 'Level', { kind: 'number', decimal: '.' }),
  field('x_tel', 'Tel', { kind: 'phone' }),
  field('x_firm', 'Firm', to('firms')),
]);
const DEALS = table('deals', 'x_deal', [
  field('x_name', 'Name'),
  field('x_value', 'Value', { kind: 'money', decimal: '.', currency: { fixed: 'EUR' } }),
  field('x_person', 'Person', to('people')),
]);
const OBJECTS: Record<string, IntakePlan['objects'][0]> = {
  firms: FIRMS,
  people: PEOPLE,
  deals: DEALS,
};
const COLUMNS: Record<string, string[]> = {
  firms: ['Id', 'Name', 'Code', 'Parent'],
  people: ['Id', 'Name', 'Level', 'Tel', 'Firm'],
  deals: ['Id', 'Name', 'Value', 'Person'],
};
type Sheets = Record<string, string[][]>;
/** Three tables; the last one first in the plan, a parent after its child. */
const THREE: Sheets = {
  deals: [['1', 'Deal one', '10.50', '1']],
  people: [
    ['1', 'Person one', '', '08-12 34 56', '2'],
    ['2', 'Person two', '3', '', '1'],
  ],
  firms: [
    ['1', 'Firm one', '', '2'],
    ['2', 'Firm two', '', ''],
  ],
};
const TWO: Sheets = {
  firms: [
    ['1', 'Firm one', '', ''],
    ['2', 'Firm two', '', ''],
  ],
  people: [
    ['1', 'Person one', '', '', '1'],
    ['2', 'Person two', '', '', '2'],
  ],
};

interface Project {
  projectId: string;
  /** Before every name, so that the records of a test are told from those of another. */
  tag: string;
  owner: string;
}
/** Puts these tables in the place of what is staged, as a new collect leaves them. */
async function stage({ projectId, tag }: Project, sheets: Sheets): Promise<void> {
  for (const part of ['keys', 'rows', 'objects']) {
    await sql(
      ws,
      `delete from tenant.intake_${part} where tenant_id = $1::uuid and project_id = $2::uuid`,
      [projectId],
    );
  }
  for (const [i, [name, rows]] of Object.entries(sheets).entries()) {
    const cells = rows.map(([id, called, ...more]) => [id, `${tag} ${called}`, ...more]);
    await sql(
      ws,
      `with rows as (
         insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
         select $1::uuid, $2::uuid, $3::int, r.n, r.cells
           from jsonb_array_elements($6::jsonb) with ordinality as r(cells, n))
       insert into tenant.intake_objects
         (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, bytes,
          profiles, state)
       values ($1::uuid, $2::uuid, $3::int, $4, $4, $5::jsonb, '', jsonb_array_length($6::jsonb),
               octet_length(($6::jsonb)::text), '[]', 'ready')`,
      [projectId, i + 1, name, JSON.stringify(COLUMNS[name]), JSON.stringify(cells)],
    );
  }
}
async function project(
  sheets: Sheets,
  owner = ws.me,
  objects = Object.keys(sheets).map((key) => OBJECTS[key]),
): Promise<Project> {
  const made = { projectId: newId(), tag: `t${newId().slice(-8)}`, owner };
  const plan = { version: 1, objects };
  await sql(
    ws,
    `insert into tenant.intake_projects
       (tenant_id, id, name, owner_user_id, source_kind, plan, version, options)
     values ($1::uuid, $2::uuid, 'Old system', $3::uuid, 'files', $4::jsonb, 1,
             '{"defaultCountry": "SE"}')`,
    [made.projectId, owner, JSON.stringify(plan)],
  );
  await stage(made, sheets);
  return made;
}
/** A preview that ends well; its id. */
async function previewed({ projectId }: Project): Promise<string> {
  const runId = await addRun(ws, { projectId, kind: 'preview' });
  while (await runIntakePreview(contextOf(PREVIEW_JOB, ws.db, { runId })));
  expect(await runOf(runId)).toMatchObject({ state: 'done', error: null });
  return runId;
}

// ---------- a load ----------

interface Load extends Project {
  runId: string;
}
/** The context of a request of the project's owner, with the access of now. */
async function requestOf(userId: string): Promise<TenantContext> {
  const { tenantId, db } = ws;
  const by = { userId, staffId: null, requestId: 'load-test' };
  const access = await accessFor(
    { tenantId, user: { id: userId }, features: FEATURES, db, actor: by },
    { roles: createRoleCache({ ttlMs: 0 }) },
  );
  return {
    ...access,
    ...{ tenant: { id: tenantId }, session: { supportStaffId: null }, limits: {} },
    ...{ user: { id: userId }, db, actor: by, features: FEATURES },
  } as unknown as TenantContext;
}
/** Starts the load of the preview, with every consent. */
async function startOf(of: Project, previewRunId: string): Promise<Load> {
  const { projectId, owner } = of;
  const unused = await ws.db.read((tx) => unusedOf(tx, { id: projectId }));
  const confirm = {
    ...{ updates: Object.keys(OBJECTS), leaveOut: true, unusedColumns: unused.columns },
    unusedTables: unused.tables.map(({ object }) => object),
  };
  const { runId } = await start(await requestOf(owner), { projectId, previewRunId, confirm });
  return { ...of, runId };
}
const startLoad = async (of: Project): Promise<Load> => startOf(of, await previewed(of));
const begun = async (sheets: Sheets, owner?: string): Promise<Load> =>
  startLoad(await project(sheets, owner));

const run = (): Promise<RanJob[]> => runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 100 });
/** Every job until nothing is left to do, none of which failed. */
async function idle(): Promise<RanJob[]> {
  const ran = await run();
  expect(ran.filter(({ outcome }) => outcome === 'failed')).toEqual([]);
  return ran;
}
/** The jobs one pass after another until `reached`. */
async function until(reached: () => Promise<boolean>): Promise<void> {
  for (let pass = 0; pass < 100; pass += 1) {
    if (await reached()) return;
    await runJobsUntilIdle({ tenantIds: [ws.tenantId], maxPasses: 1 }).catch((error: Error) => {
      if (!error.message.includes('still busy')) throw error;
    });
  }
  throw new Error('the jobs do not get there');
}
/** One turn of the load, outside the runner. */
const turn = (
  { runId }: Load,
  options: IntakeLoadOptions = {},
  lastAttempt = false,
): Promise<JobResult> =>
  runIntakeLoad({ ...contextOf(LOAD_JOB, ws.db, { runId }), lastAttempt }, options);
/** T06C's real job for the batch at work: the whole import, or its next `rows` rows. */
async function write(load: Load, rows?: number): Promise<string> {
  const importId = (await runOf(load.runId)).importId as string;
  const slice = () =>
    runImport(
      contextOf('records.import', ws.db, { importId }),
      rows === undefined ? {} : { batchRows: rows },
    );
  if (rows !== undefined) await slice();
  else for (let n = 0; await slice(); n += 1) expect(n, 'the import does not end').toBeLessThan(50);
  return importId;
}
/** The import ended a minute ago: whoever cancelled it, it writes no row any more. */
const age = (load: Load) =>
  sql(
    ws,
    `update tenant.imports set finished_at = now() - interval '1 minute'
      where tenant_id = $1::uuid and finished_at is not null and id in (
        select import_id from tenant.intake_writes
         where tenant_id = $1::uuid and run_id = $2::uuid)`,
    [load.runId],
  );
/** Turns until the load is over; an import that was ended from outside is aged in between. */
async function toEnd(load: Load): Promise<void> {
  for (let n = 0; n < 50; n += 1) {
    await age(load);
    await turn(load);
    const { state, importId } = await runOf(load.runId);
    if (state !== 'running' && state !== 'queued') return;
    if (importId) await write(load);
  }
  throw new Error('the load does not end');
}

interface Run {
  state: string;
  error: string | null;
  phase: string;
  importId: string | null;
  asked: boolean;
  cursor: JsonObject;
  counts: RunCounts;
}
async function runOf(runId: string): Promise<Run> {
  const [found] = await sql<Run>(
    ws,
    `select state, error_code as error, phase, batch_import_id::text as "importId",
            asked_at is not null as asked, cursor, counts
       from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );
  return found as Run;
}
const endOf = async ({ runId }: Load) => {
  const { state, error } = await runOf(runId);
  return [state, error];
};
interface ImportRow {
  id: string;
  mode: string;
  status: string;
}
/** The imports the load made, oldest first. */
const importsOf = ({ runId }: Load) =>
  sql<ImportRow>(
    ws,
    `select i.id::text as id, i.mode, i.status from tenant.imports i
      where i.tenant_id = $1::uuid and i.id in (
        select w.import_id from tenant.intake_writes w
         where w.tenant_id = $1::uuid and w.run_id = $2::uuid)
      order by i.created_at, i.id`,
    [runId],
  );

/** The records of the project by name: their values by key, a reference as the name it leads to. */
async function recordsOf({ tag }: Project): Promise<Record<string, Record<string, unknown>>> {
  const rows = await ws.db.read((tx) =>
    tx.query<{ id: string; data: Record<string, unknown> }>(
      `select id::text as id, data from ${recordTables()[0]}
        where tenant_id = $1::uuid and deleted_at is null and data::text like $2`,
      [tx.tenantId, `%${tag}%`],
    ),
  );
  const named = rows.map(({ id, data }) => {
    const values = Object.fromEntries(
      Object.entries(data).flatMap(([key, value]) =>
        value === null ? [] : [[KEYS.get(key) ?? key, value]],
      ),
    );
    return { id, values, name: String(values.x_name).replace(`${tag} `, '') };
  });
  const names = new Map(named.map(({ id, name }) => [id, name]));
  // Two records of one name would be one here.
  expect(names.size).toBe(new Set(names.values()).size);
  return Object.fromEntries(
    named.map(({ name, values: { x_name: _, ...values } }) => [
      name,
      Object.fromEntries(
        Object.entries(values).map(([key, value]) => [key, names.get(value as string) ?? value]),
      ),
    ]),
  );
}
/** What the load told, by kind and person. */
const toldOf = async ({ runId }: Load): Promise<[string, string][]> =>
  (
    await sql<{ kind: string; userId: string }>(
      ws,
      `select kind, user_id::text as "userId" from tenant.notifications
        where tenant_id = $1::uuid and subject->>'runId' = $2`,
      [runId],
    )
  ).map(({ kind, userId }) => [kind, userId]);
const namesOf = async (of: Project) => Object.keys(await recordsOf(of)).sort();
const linksOf = async ({ projectId }: Project) =>
  (
    await sql<{ key: string }>(
      ws,
      `select source_object || ' ' || source_key as key from tenant.intake_links
        where tenant_id = $1::uuid and project_id = $2::uuid order by 1`,
      [projectId],
    )
  ).map(({ key }) => key);
/** Every written row of the ledger has one row in the history of its record, every other one none. */
async function expectOnce({ runId }: Load): Promise<void> {
  const rows = await sql<{ state: string; n: number }>(
    ws,
    `select w.state, (select count(*)::int from tenant.record_versions v
                       where v.tenant_id = w.tenant_id and v.command_id = w.command_id) as n
       from tenant.intake_writes w where w.tenant_id = $1::uuid and w.run_id = $2::uuid`,
    [runId],
  );
  for (const { state, n } of rows) expect([state, n]).toEqual([state, state === 'written' ? 1 : 0]);
}
const THREE_THERE = {
  'Firm one': { x_parent: 'Firm two' },
  'Firm two': {},
  'Person one': { x_level: 7, x_tel: '+468123456', x_firm: 'Firm two' },
  'Person two': { x_level: 3, x_firm: 'Firm one' },
  'Deal one': { x_value: { amount: 1050, currency: 'EUR' }, x_person: 'Person one' },
};
const NAMES = ['Firm one', 'Firm two', 'Person one', 'Person two'];
/** The load is done and everything of `TWO` is there once, with its link. */
async function expectTwo(load: Load): Promise<void> {
  expect(await endOf(load)).toEqual(['done', null]);
  await expectOnce(load);
  expect(await recordsOf(load)).toEqual({
    'Firm one': {},
    'Firm two': {},
    'Person one': { x_level: 7, x_firm: 'Firm one' },
    'Person two': { x_level: 7, x_firm: 'Firm two' },
  });
  expect(await linksOf(load)).toEqual(['firms i:1', 'firms i:2', 'people i:1', 'people i:2']);
}
/** A load of `TWO` whose firms are written and settled only by the next turn. */
async function betweenBatches(sheets: Sheets = TWO): Promise<Load> {
  const load = await begun(sheets);
  await turn(load);
  await write(load);
  await hold();
  expect(await namesOf(load)).toEqual(['Firm one', 'Firm two']);
  return load;
}
/** The first batch was the last one, and what it wrote has its links. */
async function expectNoLater(load: Load, code: string): Promise<void> {
  expect(await endOf(load)).toEqual(['failed', code]);
  expect(await importsOf(load)).toHaveLength(1);
  expect(await namesOf(load)).toEqual(['Firm one', 'Firm two']);
  expect(await linksOf(load)).toEqual(['firms i:1', 'firms i:2']);
  const { objects } = (await runOf(load.runId)).counts;
  expect(objects.people).toMatchObject({ rows: 2, created: 0, skipped: 2 });
}

// ---------- the whole way ----------

describe('a load', () => {
  it('writes three tables in the order references need, a reference to the own table last', async () => {
    const load = await begun(THREE);
    await idle();
    expect(await endOf(load)).toEqual(['done', null]);
    expect(await recordsOf(load)).toEqual(THREE_THERE);
    await expectOnce(load);
    const modes = (await importsOf(load)).map(({ mode, status }) => [mode, status]);
    // Firms, people twice (one without its empty level), deals, then the parent.
    expect(modes).toEqual([...Array(4).fill(['create', 'done']), ['upsert', 'done']]);
    const { counts, cursor, phase, importId } = await runOf(load.runId);
    expect(counts.objects.firms).toMatchObject({ rows: 2, created: 2, skipped: 0 });
    expect(counts.totals).toEqual([
      { object: 'deals', fieldKey: 'x_value', currency: 'EUR', source: 1050, written: 1050 },
    ]);
    expect(cursor).toMatchObject({ done: 5, total: 5 });
    expect([phase, importId]).toEqual(['verify', null]);
    expect(await toldOf(load)).toEqual([['intake.finished', ws.me]]);
  }, 60_000);

  it('writes new rows and updates of one table, each batch with one action', async () => {
    const first = await begun(TWO);
    await idle();
    await stage(first, {
      ...TWO,
      people: [
        ['1', 'Person one', '5', '', '1'],
        ['3', 'Person three', '', '', '1'],
        ['2', 'Person two', '', '', '2'],
      ],
    });
    const load = await startLoad(first);
    await idle();
    expect(await endOf(load)).toEqual(['done', null]);
    expect((await importsOf(load)).map(({ mode }) => mode).sort()).toEqual(['create', 'upsert']);
    expect(await recordsOf(load)).toMatchObject({
      'Person one': { x_level: 5 },
      'Person three': { x_level: 7, x_firm: 'Firm one' },
      'Person two': { x_level: 7 },
    });
    expect((await runOf(load.runId)).counts.objects.people).toMatchObject({
      ...{ rows: 3, created: 1, updated: 1, unchanged: 1, skipped: 0 },
    });
  }, 60_000);

  it('writes the new rows of a person who may create but not read', async () => {
    await giveRole('writer');
    const load = await begun(TWO);
    await idle();
    await expectTwo(load);
  }, 60_000);

  it('changes nothing with the same file again: no import, and the default stays', async () => {
    const first = await begun(THREE);
    await idle();
    const load = await startLoad(first);
    await idle();
    expect(await endOf(load)).toEqual(['done', null]);
    expect(await importsOf(load)).toEqual([]);
    expect(await recordsOf(load)).toEqual(THREE_THERE);
    const { objects } = (await runOf(load.runId)).counts;
    expect(Object.values(objects).map(({ rows, unchanged }) => rows - unchanged)).toEqual([
      0, 0, 0,
    ]);
  }, 60_000);

  it('gives a row the store refuses its reason, and what leads to it loses the reference', async () => {
    const load = await begun({
      firms: [
        ['1', 'Firm one', 'same', ''],
        ['2', 'Firm two', 'same', ''],
        ['3', 'Firm three', '', '2'],
      ],
      people: [['1', 'Person one', '', '', '2']],
    });
    // The code of a firm is unique in the workspace, whatever the project.
    await idle();
    expect(await endOf(load)).toEqual(['done', null]);
    expect(await namesOf(load)).toEqual(['Firm one', 'Firm three', 'Person one']);
    const { objects } = (await runOf(load.runId)).counts;
    expect(objects.firms).toMatchObject({
      ...{ rows: 3, created: 2, skipped: 1, reasons: { not_unique: 1 } },
      issues: { reference_not_imported: 1 },
    });
    expect(objects.people).toMatchObject({ created: 1, issues: { reference_not_imported: 1 } });
  }, 60_000);

  it('skips a row before it is written when its reference to the own table has to be there', async () => {
    const strict = {
      ...FIRMS,
      fields: [field('x_name', 'Name'), field('x_parent', 'Parent', to('firms'), 'skip_row')],
    };
    const firms = [
      ['1', 'Firm one', '', '9'],
      ['2', 'Firm two', '', ''],
    ];
    const made = await project({ firms }, ws.me, [strict]);
    const load = await startLoad(made);
    await idle();
    expect(await namesOf(load)).toEqual(['Firm two']);
    expect((await runOf(load.runId)).counts.objects.firms).toMatchObject({
      ...{ created: 1, skipped: 1, reasons: { reference_not_found: 1 } },
    });
  }, 60_000);
});

// ---------- exactly once ----------

describe('a load that is stopped', () => {
  it('after any commit, its own or one of the import it handed over, writes every row once', async () => {
    watch();
    const whole = await begun(THREE);
    watch();
    await idle();
    const seen = [...commits.seen];
    const at = (action: string) => seen.filter((one) => one === action).length;
    // Both commits of a turn, T06C's rows and its progress are among them.
    expect(at('intake.run.settle')).toBe(5);
    expect(at('intake.run.batch')).toBe(6);
    expect(at('record.create')).toBe(5);
    expect(at('record.update')).toBe(1);
    expect(await recordsOf(whole)).toEqual(THREE_THERE);

    for (let n = 1; n <= seen.length; n += 1) {
      const load = await begun(THREE);
      watch(n);
      await run();
      expect(commits.seen.length, `stopped after ${n}`).toBeGreaterThanOrEqual(n);
      const why = `after commit ${n}, ${seen[n - 1]}`;
      watch();
      expect(await endOf(load), why).toEqual(['done', null]);
      expect(await recordsOf(load), why).toEqual(THREE_THERE);
      expect(await linksOf(load), why).toHaveLength(5);
      await expectOnce(load);
      // No row was handed over a second time.
      expect(await importsOf(load), why).toHaveLength(5);
      const { objects } = (await runOf(load.runId)).counts;
      expect(objects.people, why).toMatchObject({ rows: 2, created: 2, skipped: 0 });
    }
  }, 400_000);

  it('between its two commits: the last batch of a level holds the target of the next one', async () => {
    const load = await betweenBatches();
    commits.before = {
      action: 'intake.run.batch',
      run: async () => {
        throw new Error('stopped by the test');
      },
    };
    await expect(turn(load)).rejects.toThrow('stopped');
    // The first commit stands: the firms have their end, the run still names their import.
    expect((await ledgerOf(ws.db, load.runId)).map(({ state }) => state)).toEqual([
      'written',
      'written',
    ]);
    expect((await runOf(load.runId)).importId).toBe((await importsOf(load))[0]?.id);
    await toEnd(load);
    await expectTwo(load);
    expect(await importsOf(load)).toHaveLength(2);
  }, 60_000);

  it.each(['create', 'upsert'] as const)(
    'between the write of a row and the progress of a %s batch: the row is written once',
    async (mode) => {
      const first = await project(TWO);
      let load = await startLoad(first);
      if (mode === 'upsert') {
        await toEnd(load);
        const people = TWO.people?.map(([id, name, , ...more]) => [id, name, '9', ...more]);
        await stage(first, { ...TWO, people } as Sheets);
        load = await startLoad(first);
      }
      await turn(load);
      watch();
      const importId = (await runOf(load.runId)).importId as string;
      const job = () => runImport(contextOf('records.import', ws.db, { importId }));
      commits.refuse = 'records.import.done';
      await expect(job()).rejects.toThrow('refused');
      commits.refuse = null;
      // Its sweep ends it before it says what it wrote: only the history knows.
      await inChange(ws, (tx) => cancelImport(tx, importId));
      await toEnd(load);
      expect(await endOf(load)).toEqual(['cancelled', null]);
      expect((await importsOf(load)).map((one) => [one.mode, one.status])).toEqual([
        [mode, 'cancelled'],
      ]);
      expect((await ledgerOf(ws.db, load.runId)).map(({ state }) => state)).toEqual([
        'written',
        'written',
      ]);
      await expectOnce(load);
    },
    60_000,
  );

  it('hands a row its import did not name over again with the two ids it has', async () => {
    const load = await begun({ firms: TWO.firms as string[][] });
    await turn(load);
    const before = await ledgerOf(ws.db, load.runId);
    const importId = await write(load, 1);
    // The import is gone with the rest of its rows, as after a restore to a moment before it.
    await sql(ws, 'delete from tenant.imports where tenant_id = $1::uuid and id = $2::uuid', [
      importId,
    ]);
    await turn(load);
    const after = await ledgerOf(ws.db, load.runId);
    const ids = (rows: typeof after) => rows.map((r) => [r.rowNo, r.commandId, r.recordId]).sort();
    expect(ids(after)).toEqual(ids(before));
    expect(after.map(({ state }) => state).sort()).toEqual(['handed', 'written']);
    await toEnd(load);
    expect(await namesOf(load)).toEqual(['Firm one', 'Firm two']);
    await expectOnce(load);
  }, 60_000);

  it('never tries a row named `id_taken` again', async () => {
    const load = await begun({ firms: TWO.firms as string[][] });
    await turn(load);
    const importId = await write(load);
    const [row] = await ledgerOf(ws.db, load.runId);
    // As if the id had been somebody else's: the history does not know the command.
    await sql(
      ws,
      `update tenant.record_versions set command_id = null
        where tenant_id = $1::uuid and command_id = $2::uuid`,
      [row?.commandId],
    );
    await sql(
      ws,
      `update tenant.imports set errors = $3::jsonb where tenant_id = $1::uuid and id = $2::uuid`,
      [importId, JSON.stringify([{ row: 2, field: null, message: 'id_taken' }])],
    );
    await toEnd(load);
    expect(await endOf(load)).toEqual(['done', null]);
    expect(await importsOf(load)).toHaveLength(1);
    expect((await runOf(load.runId)).counts.objects.firms).toMatchObject({
      ...{ created: 1, skipped: 1, reasons: { id_taken: 1 } },
    });
  }, 60_000);
});

// ---------- the turn ----------

describe('a turn', () => {
  it('answers the question of the sweep with every commit, and keeps the mark', async () => {
    const load = await begun(THREE);
    const mark = (await runOf(load.runId)).cursor.mark;
    const phases: string[] = [];
    for (let n = 0; n < 40; n += 1) {
      await sql(
        ws,
        `update tenant.intake_runs set asked_at = now()
          where tenant_id = $1::uuid and id = $2::uuid`,
        [load.runId],
      );
      await turn(load, { sliceMs: 0 });
      const now = await runOf(load.runId);
      expect(now.asked, `turn ${n}`).toBe(false);
      expect(now.cursor.mark).toEqual(mark);
      if (now.state !== 'running') break;
      phases.push(now.phase);
      // A turn without a batch comes again by itself.
      if (now.importId) await write(load);
      else {
        const [own] = await withConn('dispatch', 'tenant', (c) =>
          c.query<{ n: number }>(
            'select count(*)::int as n from jobs.due where tenant_id = $1::uuid and topic = $2',
            [ws.tenantId, `job.${LOAD_JOB}`],
          ),
        );
        expect(own?.n).toBeGreaterThan(0);
      }
      await hold();
    }
    expect(phases).toContain('verify');
    expect(await endOf(load)).toEqual(['done', null]);
    expect(await recordsOf(load)).toEqual(THREE_THERE);
  }, 60_000);

  it('hands nothing over once an end was decided on while it prepared', async () => {
    const load = await betweenBatches();
    commits.before = {
      action: 'intake.run.batch',
      run: async () => {
        const at = await runAtWork(ws.db, load.runId, 'load');
        if (!at) throw new Error('no run');
        const other = contextOf(LOAD_JOB, ws.db, null);
        await finishLoad(other, at, { state: 'failed', code: 'stalled' });
      },
    };
    expect(await turn(load)).toEqual({ again: { afterSeconds: 0 } });
    expect((await runOf(load.runId)).cursor[ENDING]).toEqual({ state: 'failed', code: 'stalled' });
    expect(await turn(load)).toBeUndefined();
    await expectNoLater(load, 'stalled');
  }, 60_000);

  it('commits nothing of a turn that has read the end that was decided', async () => {
    const load = await betweenBatches();
    const ctx = contextOf(LOAD_JOB, ws.db, { runId: load.runId });
    const at = async () => {
      const found = await runAtWork(ws.db, load.runId, 'load');
      if (!found) throw new Error('no run');
      return found;
    };
    await finishLoad(ctx, await at(), { state: 'failed', code: 'stalled' });
    const before = await runOf(load.runId);
    expect(before.cursor[ENDING]).toEqual({ state: 'failed', code: 'stalled' });
    const more = { phase: 'write', members: { place: { step: 1, after: 0 } } } as const;
    await expect(commitTurn(ctx, await at(), more)).rejects.toBeInstanceOf(Overtaken);
    expect(await runOf(load.runId)).toEqual(before);
  }, 60_000);

  it('hands nothing over once its person cancelled it while it prepared, and tells nobody', async () => {
    const load = await betweenBatches();
    commits.before = {
      action: 'intake.run.batch',
      run: () => cancelRun(ws.db, actor, ws.me, load.projectId, load.runId),
    };
    expect(await turn(load)).toEqual({ again: { afterSeconds: 0 } });
    expect(await turn(load)).toBeUndefined();
    expect(await endOf(load)).toEqual(['cancelled', null]);
    expect(await namesOf(load)).toEqual(['Firm one', 'Firm two']);
    expect(await toldOf(load)).toEqual([]);
  }, 60_000);

  it('beside another one of the same load hands one batch over', async () => {
    const load = await betweenBatches();
    const answers = await Promise.all([turn(load), turn(load), turn(load)]);
    expect(await importsOf(load)).toHaveLength(2);
    expect(answers.filter((answer) => answer === undefined).length).toBeGreaterThan(0);
    await toEnd(load);
    await expectTwo(load);
  }, 60_000);

  it('is overtaken by one that handed the same rows over again, where only the batch differs', async () => {
    const load = await begun({ firms: TWO.firms as string[][] });
    await turn(load);
    const { importId, cursor } = await runOf(load.runId);
    // Gone before it wrote a row: all of them go again, and the load stands where it stood.
    await sql(ws, 'delete from tenant.imports where tenant_id = $1::uuid and id = $2::uuid', [
      importId,
    ]);
    commits.before = { action: 'intake.run.batch', run: () => turn(load) };
    expect(await turn(load)).toEqual({ again: { afterSeconds: 0 } });
    const now = await runOf(load.runId);
    expect(now.cursor).toEqual(cursor);
    expect(now.importId).not.toBe(importId);
    await toEnd(load);
    expect(await namesOf(load)).toEqual(['Firm one', 'Firm two']);
    await expectOnce(load);
    expect(await importsOf(load)).toHaveLength(1);
  }, 60_000);

  it('ends without sums rather than fill the cursor, where its end has to fit', async () => {
    const alone = { ...DEALS, fields: DEALS.fields.slice(0, 2) };
    const deals = [['1', 'Deal one', '10.50', '']];
    const load = await startLoad(await project({ deals }, ws.me, [alone]));
    await turn(load);
    await write(load);
    await turn(load);
    const { cursor } = await runOf(load.runId);
    const filled = Object.fromEntries(Array.from({ length: 40_000 }, (_, i) => [`c${i}`, 1_000]));
    const full = { table: 0, after: null, sums: [{ x_value: filled }], readBy: [] };
    await sql(
      ws,
      `update tenant.intake_runs set cursor = $3::jsonb where tenant_id = $1::uuid and id = $2::uuid`,
      [load.runId, JSON.stringify({ ...cursor, [VERIFY]: full })],
    );
    await turn(load, { sliceMs: 0 });
    expect(await endOf(load)).toEqual(['done', null]);
    expect((await runOf(load.runId)).counts.totals).toMatchObject([
      { source: 1050, written: null },
    ]);
  }, 60_000);
});

// ---------- the rights and choices of the moment ----------

describe('between two batches', () => {
  it.each([
    ['a field it writes becomes read-only', 'telless'],
    ['the right to create goes while the one to update stays', 'updater'],
  ] as const)(
    '%s: `plan_refused`, and no later row',
    async (_, role) => {
      const load = await betweenBatches();
      await giveRole(role);
      expect(await turn(load)).toBeUndefined();
      await expectNoLater(load, 'plan_refused');
      // The right that comes back does not wake it; a new preview brings the rest.
      await giveRole('all');
      await idle();
      await expectNoLater(load, 'plan_refused');
      const next = await startLoad(load);
      await idle();
      await expectTwo(next);
    },
    60_000,
  );

  it('its person leaves: `no_access`, and no later row', async () => {
    const load = await betweenBatches();
    expect(await removeOrganizationMember(ws.tenantId, ws.me)).not.toBeNull();
    try {
      expect(await turn(load)).toBeUndefined();
      await expectNoLater(load, 'no_access');
    } finally {
      await rejoin();
    }
  }, 60_000);

  it('the CSV import is switched off: `imports_off`, nothing handed over', async () => {
    const load = await betweenBatches();
    await setCsv(false);
    expect(await turn(load)).toBeUndefined();
    await expectNoLater(load, 'imports_off');
  }, 60_000);

  it('the CSV import is switched off while a batch waits: the load does not wait for ever', async () => {
    const load = await begun(TWO);
    await turn(load);
    await setCsv(false);
    expect(await turn(load)).toEqual({ again: { afterSeconds: 10 } });
    await age(load);
    expect(await turn(load)).toBeUndefined();
    expect(await endOf(load)).toEqual(['failed', 'imports_off']);
    expect((await importsOf(load)).map(({ status }) => status)).toEqual(['cancelled']);
    expect(await namesOf(load)).toEqual([]);
  }, 60_000);

  it('the CSV import is switched off and nothing wakes the load: the sweep of the day does', async () => {
    const load = await begun(TWO);
    await turn(load);
    const { runId } = load;
    /** The daily sweep, `hours` from now, and what its events bring about. */
    const sweep = async (hours: number) => {
      const at = Date.now() + hours * 3_600_000;
      await runIntakeSweep(contextOf('intake.sweep', ws.db, {}), { clock: () => at });
      await idle();
    };
    // With the import on, the load of a waiting import is left alone, however long.
    await hold();
    for (const hours of [2, 9 * 24]) await sweep(hours);
    expect(await runOf(runId)).toMatchObject({ state: 'running', asked: false });

    await setCsv(false);
    await idle();
    expect(await runOf(runId), 'nothing wakes it').toMatchObject({ state: 'running' });
    await sweep(9 * 24);
    // The import it cancelled may write for some seconds; its own job comes back.
    expect((await importsOf(load)).map(({ status }) => status)).toEqual(['cancelled']);
    await age(load);
    await turn(load);
    expect(await endOf(load)).toEqual(['failed', 'imports_off']);
    expect((await ledgerOf(ws.db, runId)).map(({ state }) => state)).toEqual([
      'refused',
      'refused',
    ]);
    expect(await toldOf(load)).toEqual([['intake.failed', ws.me]]);
    expect(await namesOf(load)).toEqual([]);

    // The project is free: with the import back, a new preview brings every row, once.
    await setCsv(true);
    const next = await startLoad(load);
    await toEnd(next);
    await expectTwo(next);
  }, 60_000);

  it('the account is not open any more: nothing is written until it is again', async () => {
    const load = await betweenBatches();
    const billing = (text: string) =>
      withConn('migrator', 'platform', (c) => c.query(text, [ws.tenantId]));
    await billing(
      `insert into platform.tenant_billing (tenant_id, past_due_since)
       values ($1::uuid, now() - interval '40 days')
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since`,
    );
    try {
      watch();
      expect(await turn(load)).toEqual({ again: { afterSeconds: 900 } });
      expect(commits.seen).toEqual([]);
    } finally {
      await billing(
        'update platform.tenant_billing set past_due_since = null where tenant_id = $1::uuid',
      );
    }
    await toEnd(load);
    await expectTwo(load);
  }, 60_000);

  it('an option and the plan of the project change: the load writes what was shown', async () => {
    const people = [['1', 'Person one', '', '08-12 34 56', '1']];
    const load = await betweenBatches({ ...TWO, people });
    const swapped = { ...PEOPLE, fields: [field('x_name', 'Tel'), field('x_tel', 'Name')] };
    await sql(
      ws,
      `update tenant.intake_projects set options = '{"defaultCountry": "DE"}', plan = $3::jsonb
        where tenant_id = $1::uuid and id = $2::uuid`,
      [load.projectId, JSON.stringify({ version: 1, objects: [FIRMS, swapped] })],
    );
    await toEnd(load);
    expect(await endOf(load)).toEqual(['done', null]);
    expect(await recordsOf(load)).toMatchObject({
      'Person one': { x_tel: '+468123456', x_level: 7, x_firm: 'Firm one' },
    });
  }, 60_000);
});

// ---------- the ends ----------

describe('every end leaves what a new preview goes on from', () => {
  const endAs = (load: Load, status: string, message: string | null) =>
    sql(
      ws,
      `with gone as (delete from tenant.import_chunks where tenant_id = $1::uuid)
       update tenant.imports
          set status = $3, finished_at = now(),
              errors = case when $4::text is null then '[]'::jsonb
                            else jsonb_build_array(jsonb_build_object('row', 0, 'field', null, 'message', $4::text)) end
        where tenant_id = $1::uuid and id = (
          select batch_import_id from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid)`,
      [load.runId, status, message],
    );
  const ENDS: [
    what: string,
    end: [string, string | null],
    how: (load: Load) => Promise<unknown>,
    back?: () => Promise<unknown>,
  ][] = [
    [
      'its person cancels it',
      ['cancelled', null],
      (load) => cancelRun(ws.db, actor, ws.me, load.projectId, load.runId),
    ],
    [
      'its person leaves',
      ['failed', 'no_access'],
      () => removeOrganizationMember(ws.tenantId, ws.me),
      rejoin,
    ],
    [
      'its last attempt fails',
      ['failed', 'internal'],
      async (load) => {
        await write(load);
        commits.refuse = 'intake.run.batch';
        await expect(turn(load, {}, true)).rejects.toThrow('refused');
        commits.refuse = null;
      },
    ],
    ['the import is cancelled', ['cancelled', null], (load) => endAs(load, 'cancelled', null)],
    ...['no_access', 'forbidden', 'not_found', 'expired', 'restored'].map(
      (code): (typeof ENDS)[number] => [
        `the import fails with ${code}`,
        ['failed', code],
        (load) => endAs(load, 'failed', code),
      ],
    ),
    [
      'the import fails with a code nobody knows',
      ['failed', 'import_failed'],
      (load) => endAs(load, 'failed', 'match_unavailable'),
    ],
    [
      'it stands still for days',
      ['failed', 'stalled'],
      async (load) => {
        await endAs(load, 'failed', 'expired');
        await age(load);
        await sql(
          ws,
          `update tenant.intake_runs
              set progress_at = now() - interval '9 days', asked_at = now() - interval '1 day',
                  created_at = now() - interval '9 days', started_at = now() - interval '9 days'
            where tenant_id = $1::uuid and id = $2::uuid`,
          [load.runId],
        );
        const topic = 'intake.sweep';
        for (let n = 0; n < 50; n += 1) {
          await runIntakeSweep(contextOf(topic, ws.db, {}));
          if ((await runOf(load.runId)).state !== 'running') break;
        }
      },
    ],
  ];
  it.each(ENDS)(
    '%s',
    async (_, end, how, back = async () => {}) => {
      const load = await begun(TWO);
      await turn(load);
      await write(load, 1);
      expect(await namesOf(load)).toEqual(['Firm one']);
      await how(load);
      const { state } = await runOf(load.runId);
      if (state === 'running') await toEnd(load);
      expect(await endOf(load)).toEqual(end);
      await expectOnce(load);
      expect(await linksOf(load)).toHaveLength((await namesOf(load)).length);
      expect(await namesOf(load)).not.toContain('Person one');
      // A cancel tells nobody; the end the sweep makes is told as every other one.
      const tells = end[0] === 'failed';
      expect(await toldOf(load)).toEqual(tells ? [['intake.failed', ws.me]] : []);

      await back();
      const next = await startLoad(load);
      await toEnd(next);
      await expectTwo(next);
      expect(await namesOf(next)).toEqual(NAMES);
    },
    60_000,
  );
});

const sweepNow = () => runIntakeSweep(contextOf('intake.sweep', ws.db, {}));
/** The project has not moved for 9 days and its load was asked in vain: the sweep ends that. */
async function stall({ projectId, runId }: Load): Promise<void> {
  await sql(
    ws,
    `update tenant.intake_runs
        set created_at = created_at - interval '9 days', started_at = started_at - interval '9 days',
            progress_at = progress_at - interval '9 days',
            asked_at = case when id = $3::uuid then now() - interval '1 day' end
      where tenant_id = $1::uuid and project_id = $2::uuid`,
    [projectId, runId],
  );
  // The commit that ends a load closes it: no later one is needed.
  commits.refuse = 'intake.run.close';
  await sweepNow();
  commits.refuse = null;
}
const cancelled = ({ projectId, runId }: Load) => cancelRun(ws.db, actor, ws.me, projectId, runId);

/** As a restore leaves a load at work (`stopIntake` of server-admin). */
async function restored({ projectId, runId }: Load): Promise<void> {
  await sql(
    ws,
    `update tenant.intake_runs set state = 'failed', error_code = 'restored', finished_at = now(),
            asked_at = null where tenant_id = $1::uuid and id = $2::uuid`,
    [runId],
  );
  await sql(
    ws,
    `update tenant.intake_objects set state = 'stale'
      where tenant_id = $1::uuid and project_id = $2::uuid`,
    [projectId],
  );
}

describe('a load that is over and settled', () => {
  /** Counts for every table, no batch, and no row of the ledger without its end. */
  async function expectClosed(load: Load, firms: object, people: object = {}): Promise<void> {
    const none = { created: 0, updated: 0 };
    const { counts, importId } = await runOf(load.runId);
    expect(Object.keys(counts.objects).sort()).toEqual(['firms', 'people']);
    expect(counts.objects).toMatchObject({
      firms: { ...none, ...firms },
      people: { ...none, ...people },
    });
    expect(importId).toBeNull();
    const states = (await ledgerOf(ws.db, load.runId)).map(({ state }) => state);
    expect(states.filter((state) => state === 'open' || state === 'handed')).toEqual([]);
  }
  /** The import wrote, and the turn that settles it dies first. */
  async function cutOff(load: Load): Promise<void> {
    await turn(load);
    await write(load);
    commits.refuse = 'intake.run.settle';
    await expect(turn(load)).rejects.toThrow('refused');
    commits.refuse = null;
  }
  /** The first of two rows is written, and the import cancelled from outside. */
  async function halfWay(load: Load): Promise<void> {
    await turn(load);
    const importId = await write(load, 1);
    await inChange(ws, (tx) => cancelImport(tx, importId));
    await age(load);
  }
  const CANCELLED = ['cancelled', null];
  const STALLED = ['failed', 'stalled'];

  it.each<[string, (string | null)[], number, (load: Load) => Promise<unknown>]>([
    [
      'cancelled before its first turn',
      ...([CANCELLED, 0] as [string[], number]),
      async (load) => {
        await cancelled(load);
        await turn(load);
      },
    ],
    [
      'cancelled in the middle of a batch',
      ...([CANCELLED, 1] as [string[], number]),
      async (load) => {
        await turn(load);
        await write(load, 1);
        await cancelled(load);
        await turn(load);
        await age(load);
        await turn(load);
      },
    ],
    [
      'cancelled after a turn that was cut off before the settling',
      ...([CANCELLED, 2] as [string[], number]),
      async (load) => {
        await cutOff(load);
        await cancelled(load);
        await turn(load);
      },
    ],
    [
      'cancelled, and ended by the sweep since no turn came',
      ...([CANCELLED, 2] as [string[], number]),
      async (load) => {
        await cutOff(load);
        await cancelled(load);
        await stall(load);
      },
    ],
    [
      'ended by the sweep before it wrote anything',
      ...([STALLED, 0] as [string[], number]),
      async (load) => {
        await hold();
        await stall(load);
      },
    ],
    [
      'ended by the sweep in the middle of a batch',
      ...([STALLED, 1] as [string[], number]),
      async (load) => {
        await halfWay(load);
        await stall(load);
      },
    ],
    [
      'ended by the sweep after a turn that was cut off before the settling',
      ...([STALLED, 2] as [string[], number]),
      async (load) => {
        await cutOff(load);
        await stall(load);
      },
    ],
  ])(
    'tells of every table and names no batch: %s',
    async (_, end, created, how) => {
      const load = await begun(TWO);
      await how(load);
      expect(await endOf(load)).toEqual(end);
      await expectClosed(load, { rows: 2, created, skipped: 2 - created }, { rows: 2, skipped: 2 });
      expect(await namesOf(load)).toHaveLength(created);
    },
    60_000,
  );

  it('counts a record the sweep found changed as updated', async () => {
    const first = await begun(TWO);
    await toEnd(first);
    await stage(first, { ...TWO, firms: [['1', 'Firm new', '', '']] });
    const load = await startLoad(first);
    await cutOff(load);
    await stall(load);
    expect(await endOf(load)).toEqual(STALLED);
    await expectClosed(load, { rows: 1, updated: 1 }, { rows: 2, unchanged: 2 });
  }, 60_000);

  it('ended by a restore: claims nothing before its rows are settled, then what the ledger says', async () => {
    const load = await begun(TWO);
    await halfWay(load);
    const { importId } = await runOf(load.runId);
    await restored(load);
    // The import ended a moment ago and may still write: the sweep comes back for it.
    await sql(ws, `update tenant.imports set finished_at = now() where tenant_id = $1::uuid`);
    await sweepNow();
    const waiting = await runOf(load.runId);
    expect(waiting.importId).toBe(importId);
    expect(waiting.counts).not.toHaveProperty('objects');

    await sql(
      ws,
      `update tenant.imports set finished_at = now() - interval '1 hour' where tenant_id = $1::uuid`,
    );
    await sweepNow();
    expect(await endOf(load)).toEqual(['failed', 'restored']);
    await expectClosed(load, { created: 1 });
    // Once is enough: nothing is left to close.
    watch();
    await sweepNow();
    expect(commits.seen).toEqual([]);
  }, 60_000);

  it.each(['the sweep', 'the next preview'])(
    'is closed by %s when who settled its last row died before the counts',
    async (who) => {
      const load = await begun(TWO);
      await halfWay(load);
      await restored(load);
      commits.refuse = 'intake.run.close';
      await sql(
        ws,
        `update tenant.imports set finished_at = now() - interval '1 hour'
          where tenant_id = $1::uuid`,
      );
      await expect(sweepNow()).rejects.toThrow('refused');
      commits.refuse = null;
      const between = await runOf(load.runId);
      expect((await ledgerOf(ws.db, load.runId)).map(({ state }) => state)).toEqual([
        'written',
        'refused',
      ]);
      expect(between.importId).not.toBeNull();
      expect(between.counts).not.toHaveProperty('objects');

      if (who === 'the sweep') await sweepNow();
      else {
        // The staging belongs to somebody else by now.
        await stage(load, TWO);
        await previewed(load);
      }
      await expectClosed(load, { created: 1 });
    },
    60_000,
  );
});

describe('the counts of a load that is over', () => {
  it('stay as they are when a second one closes it after the staging went on to another run', async () => {
    const load = await begun(TWO);
    await cancelled(load);
    await turn(load);
    const { counts } = await runOf(load.runId);
    expect(counts.objects.firms).toMatchObject({ rows: 2, skipped: 2 });
    await previewed(load);
    // As a sweep that found the load before somebody else closed it.
    expect(await inChange(ws, (tx) => closeLoad(tx, load))).toBe(false);
    expect((await runOf(load.runId)).counts).toEqual(counts);
  }, 60_000);

  it('are not written while a row is without its end, whoever asks', async () => {
    const load = await betweenBatches();
    await turn(load);
    const close = () => inChange(ws, (tx) => closeLoad(tx, load));
    const before = await runOf(load.runId);
    expect(await close(), 'at work').toBe(false);
    await restored(load);
    // Found as settled by a sweep, say, and not so any more once it holds the project.
    expect(await close(), 'over').toBe(false);
    const { counts, importId } = await runOf(load.runId);
    expect({ counts, importId }).toEqual({ counts: before.counts, importId: before.importId });
    expect(importId).not.toBeNull();
  }, 60_000);

  it('tell every record though a row gets its end only after 30 days', async () => {
    const load = await betweenBatches();
    await turn(load);
    const { importId } = await runOf(load.runId);
    await restored(load);
    await sql(
      ws,
      `update tenant.intake_runs set finished_at = now() - interval '31 days'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [load.runId],
    );
    // The import of the people is still at work: the firms alone are settled.
    await sweepNow();
    const states = async () => (await ledgerOf(ws.db, load.runId)).map(({ state }) => state);
    expect(await states()).toEqual(['written', 'written', 'handed', 'handed']);

    await inChange(ws, (tx) => cancelImport(tx, importId as string));
    await sql(
      ws,
      `update tenant.imports set finished_at = now() - interval '1 hour' where tenant_id = $1::uuid`,
    );
    await sweepNow();
    const { counts, importId: batch } = await runOf(load.runId);
    expect(counts.objects).toMatchObject({
      firms: { created: 2, updated: 0 },
      people: { created: 0, updated: 0 },
    });
    expect(batch).toBeNull();
    expect(await states(), 'and then the ledger goes').toEqual([]);
  }, 60_000);
});

describe('a row settled without a hash', () => {
  const LEVELS = {
    'Firm one': {},
    'Firm two': {},
    'Person one': { x_level: 7, x_firm: 'Firm one' },
    'Person two': { x_level: 7, x_firm: 'Firm two' },
  };
  const peopleOf = async (runId: string) => (await runOf(runId)).counts.objects.people;
  const hashesOf = ({ projectId }: Project) =>
    sql<{ known: boolean }>(
      ws,
      `select content_hash is not null as known from tenant.intake_links
        where tenant_id = $1::uuid and project_id = $2::uuid and source_object = 'people'`,
      [projectId],
    );
  it.each(['stalled', 'no_access'])(
    'keeps its default after an end as `%s`; a cell emptied later still clears',
    async (code) => {
      const load = await betweenBatches();
      await turn(load);
      await write(load);
      await hold();
      if (code === 'no_access') {
        expect(await removeOrganizationMember(ws.tenantId, ws.me)).not.toBeNull();
        await turn(load);
        await rejoin();
      } else {
        await stall(load);
      }
      expect(await endOf(load)).toEqual(['failed', code]);
      expect(await recordsOf(load)).toEqual(LEVELS);
      expect(await hashesOf(load)).toEqual([{ known: false }, { known: false }]);

      // The same file again: written once more, since nobody knows what was written last.
      const again = await previewed(load);
      expect(await peopleOf(again)).toMatchObject({ rows: 2, update: 2, clears: {} });
      const second = await startOf(load, again);
      await toEnd(second);
      expect(await endOf(second)).toEqual(['done', null]);
      expect(await peopleOf(second.runId)).toMatchObject({ rows: 2, updated: 2 });
      expect(await recordsOf(load)).toEqual(LEVELS);
      expect(await hashesOf(load)).toEqual([{ known: true }, { known: true }]);
      expect(await peopleOf(await previewed(load))).toMatchObject({ rows: 2, unchanged: 2 });

      // The link has its hash again, and an empty cell means what it says.
      const level = (cell: string): Sheets => ({
        ...TWO,
        people: [['1', 'Person one', cell, '', '1'], TWO.people?.[1] as string[]],
      });
      for (const [cell, clears, want] of [
        ['3', {}, 3],
        ['', { x_level: 1 }, undefined],
      ] as const) {
        await stage(load, level(cell));
        const preview = await previewed(load);
        expect(await peopleOf(preview)).toMatchObject({ update: 1, unchanged: 1, clears });
        await toEnd(await startOf(load, preview));
        expect((await recordsOf(load))['Person one']?.x_level).toBe(want);
      }
    },
    60_000,
  );
});

// ---------- others in the workspace ----------

describe('beside others', () => {
  /** A load whose preview knows nothing of what an ended run handed over: its import still waits. */
  async function behindAnOlderOne(of: Project): Promise<{ old: Load; load: Load }> {
    const previewRunId = await previewed(of);
    const old = await startOf(of, previewRunId);
    await turn(old);
    await sql(
      ws,
      `update tenant.intake_runs set state = 'failed', error_code = 'stalled', finished_at = now()
        where tenant_id = $1::uuid and id = $2::uuid`,
      [old.runId],
    );
    await sql(
      ws,
      `update tenant.intake_projects set preview_run_id = $3::uuid
        where tenant_id = $1::uuid and id = $2::uuid`,
      [of.projectId, previewRunId],
    );
    return { old, load: await startOf(of, previewRunId) };
  }
  /** The same, and the load has waited. */
  async function overAnOlderOne(): Promise<{ old: Load; load: Load }> {
    const { old, load } = await behindAnOlderOne(await project(TWO));
    expect(await turn(load)).toEqual({ again: { afterSeconds: 10 } });
    expect((await runOf(load.runId)).cursor).toMatchObject({ mark: { options: {} } });
    expect(await turn(load), 'as long as it takes').toEqual({ again: { afterSeconds: 10 } });
    return { old, load };
  }

  it.each(['itself', 'somebody else'])(
    'an older import is at work: it waits, and is `outdated` once %s settled it',
    async (who) => {
      const { old, load } = await overAnOlderOne();
      await write(old);
      if (who === 'somebody else') await settleRun(ws.db, actor, old.runId);
      expect(await turn(load)).toBeUndefined();
      expect(await endOf(load)).toEqual(['failed', 'outdated']);
      expect(await importsOf(load)).toEqual([]);
      const next = await startLoad(load);
      await toEnd(next);
      await expectTwo(next);
    },
    60_000,
  );

  it('is `outdated` also when the turn that settled an older import stopped before the end', async () => {
    const first = await begun(TWO);
    await toEnd(first);
    // Updates: nothing but what the load has kept says that they were decided without the older run.
    const people = TWO.people?.map(([id, name, , ...more]) => [id, name, '9', ...more]);
    await stage(first, { ...TWO, people } as Sheets);
    const { old, load } = await behindAnOlderOne(first);
    await write(old);
    commits.refuse = 'intake.run.stop';
    await expect(turn(load)).rejects.toThrow('refused');
    commits.refuse = null;
    expect((await ledgerOf(ws.db, old.runId)).map(({ state }) => state)).toEqual([
      'written',
      'written',
    ]);
    await toEnd(load);
    expect(await endOf(load)).toEqual(['failed', 'outdated']);
    expect(await importsOf(load)).toEqual([]);
  }, 60_000);

  it('an ordinary import moves no run', async () => {
    const load = await begun(TWO);
    await turn(load);
    await hold();
    const before = await runOf(load.runId);
    const importId = newId();
    await inChange(ws, async (tx) => {
      const lines = [{ commandId: newId(), cells: ['Ordinary'] }];
      await tx.query(
        `insert into tenant.imports (tenant_id, id, type_id, mode, header, rows, created_by)
         values ($1::uuid, $2::uuid, $3::uuid, 'create', '["x_name"]', 1, $4::uuid)`,
        [tx.tenantId, importId, FIRM, ws.me],
      );
      await tx.query(
        `insert into tenant.import_chunks (tenant_id, import_id, seq, first_row, lines)
         values ($1::uuid, $2::uuid, 0, 0, $3::jsonb)`,
        [tx.tenantId, importId, JSON.stringify(lines)],
      );
      await enqueueJob(tx, 'records.import', { importId });
    });
    watch();
    const ran = await idle();
    expect(ran.map(({ job }) => job)).toContain(LOAD_JOB);
    expect(commits.seen.filter((action) => action.startsWith('intake.'))).toEqual([]);
    expect(await runOf(load.runId)).toEqual(before);
  }, 60_000);

  it('an export queued during a load ends before it', async () => {
    const load = await begun(TWO);
    await until(async () => (await importsOf(load)).length === 1);
    await inChange(ws, (tx) => enqueueJob(tx, EXPORT_JOB, {}));
    const order = (await idle()).map(({ job }) => job);
    expect(order).toContain(EXPORT_JOB);
    expect(order.indexOf(EXPORT_JOB)).toBeLessThan(order.lastIndexOf('records.import'));
    await expectTwo(load);
  }, 60_000);

  it('two members load into one type at once, each their own rows', async () => {
    const [mine, theirs] = [await begun(TWO), await begun(TWO, ws.other)];
    await until(async () => {
      const states = [await runOf(mine.runId), await runOf(theirs.runId)];
      return states.every(({ state }) => state === 'running');
    });
    await idle();
    await expectTwo(mine);
    await expectTwo(theirs);
    const by = await sql(
      ws,
      `select distinct w.run_id::text as run, i.created_by::text as by
         from tenant.intake_writes w
         join tenant.imports i on i.tenant_id = w.tenant_id and i.id = w.import_id
        where w.tenant_id = $1::uuid and w.run_id = any($2::uuid[])`,
      [[mine.runId, theirs.runId]],
    );
    expect(by).toHaveLength(2);
    expect(by).toContainEqual({ run: theirs.runId, by: ws.other });
  }, 60_000);

  it.each(['done', 'fail', 'cancel'])(
    'a forged `records.import.%s` ends nothing: how the import stands is read from its row',
    async (end) => {
      const load = await begun(TWO);
      await turn(load);
      await hold();
      const state = async () => [await runOf(load.runId), await ledgerOf(ws.db, load.runId)];
      const before = await state();
      const { importId } = await runOf(load.runId);
      for (const payload of [
        { importId: String(importId), status: 'done' },
        { importId: String(importId), status: 'cancelled' },
        { importId: newId(), status: 'done' },
        { importId: 'no id' },
        { runId: newId(), importId: String(importId) },
        {},
      ]) {
        await sendEvent(ws.tenantId, `records.import.${end}`, payload);
      }
      await idle();
      expect(await state()).toEqual(before);

      // Its import was cancelled, whatever the topic says.
      await inChange(ws, (tx) => cancelImport(tx, String(importId)));
      await age(load);
      await sendEvent(ws.tenantId, `records.import.${end}`, {
        ...{ importId: String(importId), status: 'done' },
      });
      await idle();
      expect(await endOf(load)).toEqual(['cancelled', null]);
      expect(await namesOf(load)).toEqual([]);
    },
    60_000,
  );

  it('a forged event of its own topic names no other run and no other kind', async () => {
    const load = await betweenBatches();
    const preview = await addRun(ws, {
      projectId: (await project(TWO)).projectId,
      kind: 'preview',
    });
    const before = [await runOf(load.runId), await runOf(preview)];
    for (const runId of [newId(), preview, 'no id', null]) {
      await sendEvent(ws.tenantId, `job.${LOAD_JOB}`, { runId });
    }
    await idle();
    expect([await runOf(load.runId), await runOf(preview)]).toEqual(before);
  }, 60_000);
});
