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
import { VERIFY } from '../../src/intake/report.ts';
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
import { sweepImports } from '../../src/jobs/records-import-sweep.ts';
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
    x_other: { type: 'reference', targetTypeId: FIRM },
    x_parent: {
      type: 'reference',
      targetTypeId: FIRM,
      defaultValue: { formula: 'x_other' },
    },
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
  field('x_other', 'Other', to('bases')),
]);
const BASES = table('bases', 'x_firm', [field('x_name', 'Name')]);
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
  bases: BASES,
  people: PEOPLE,
  deals: DEALS,
};
const COLUMNS: Record<string, string[]> = {
  firms: ['Id', 'Name', 'Code', 'Parent', 'Other'],
  bases: ['Id', 'Name'],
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

describe('review', () => {
  it('off and on: how long', async () => {
    const load = await begun({ bases: [['1', 'Base']], ...TWO });
    await until(async () => (await runOf(load.runId)).importId !== null);
    await setCsv(false);
    await idle();
    await setCsv(true);
    console.log(
      (await (await import('@erp/db')).platformApi().tenant_runtime(ws.tenantId))?.features,
    );
    await idle();
    const days = async () => {
      for (const [t, cols] of [
        ['intake_runs', ['created_at', 'started_at', 'progress_at', 'asked_at', 'finished_at']],
        ['imports', ['created_at', 'finished_at']],
      ] as const)
        await sql(
          ws,
          `update tenant.${t} set ${cols.map((c) => `${c} = ${c} - interval '1 day'`).join(', ')} where tenant_id = $1::uuid`,
        );
    };
    for (let d = 1; d <= 12; d += 1) {
      await days();
      await sweepImports(contextOf('records.import.sweep', ws.db, {}));
      await runIntakeSweep(contextOf('intake.sweep', ws.db, {}));
      await idle();
      const r = await runOf(load.runId);
      console.log(
        'day',
        d,
        r.state,
        r.error,
        (await importsOf(load)).map((i) => i.status),
        await namesOf(load),
      );
      if (r.state !== 'running') break;
    }
  }, 60_000);
  it('off and on: a person cancels', async () => {
    const load = await begun({ bases: [['1', 'Base']], ...TWO });
    await until(async () => (await runOf(load.runId)).importId !== null);
    await setCsv(false);
    await idle();
    await setCsv(true);
    await cancelRun(ws.db, actor, ws.me, load.projectId, load.runId);
    await run();
    await age(load);
    await turn(load);
    console.log(
      'cancel',
      await endOf(load),
      (await importsOf(load)).map((i) => i.status),
      (await runOf(load.runId)).counts.objects,
    );
  }, 60_000);
  it('self reference with a default', async () => {
    const load = await begun({
      bases: [['1', 'Base']],
      firms: [
        ['1', 'Firm one', '', '2', ''],
        ['2', 'Firm two', '', '', ''],
        ['3', 'Firm three', '', '', '1'],
      ],
    });
    await idle();
    console.log(await recordsOf(load));
    await sql(
      ws,
      `update tenant.intake_links set content_hash = null where tenant_id = $1::uuid and project_id = $2::uuid`,
      [load.projectId],
    );
    const p = await previewed(load);
    console.log(JSON.stringify((await runOf(p)).counts.objects));
    await toEnd(await startOf(load, p));
    console.log(
      await recordsOf(load),
      await sql(
        ws,
        `select source_key, content_hash is null as nohash, record_version from tenant.intake_links where tenant_id=$1::uuid and project_id=$2::uuid order by 1`,
        [load.projectId],
      ),
    );
  }, 60_000);
});
describe('at once', () => {
  it('two sweeps, a preview beside', async () => {
    for (let n = 0; n < 8; n += 1) {
      const load = await begun({ bases: [['1', 'Base']], ...TWO });
      await turn(load);
      await write(load);
      await sql(
        ws,
        `update tenant.intake_runs set state = 'failed', error_code = 'restored', finished_at = now() where tenant_id = $1::uuid and id = $2::uuid`,
        [load.runId],
      );
      await sql(
        ws,
        `update tenant.imports set finished_at = now() - interval '1 hour' where tenant_id = $1::uuid`,
      );
      watch();
      const sweep = () => runIntakeSweep(contextOf('intake.sweep', ws.db, {}));
      const all = await Promise.allSettled([sweep(), sweep(), ...(n % 2 ? [previewed(load)] : [])]);
      const { counts, importId } = await runOf(load.runId);
      const o = counts.objects;
      console.log(
        n,
        all.map((a) => (a.status === 'rejected' ? String(a.reason) : 'ok')),
        importId,
        o.bases?.created,
        o.firms?.created,
        o.people?.created,
        o.firms?.rows,
        commits.seen.join(' '),
      );
      expect(o.bases?.created).toBe(1);
      expect(importId).toBeNull();
    }
  }, 60_000);
});
