// What a load tells (TIMPSS09; docs/design/part-40-core.md 4.4, 5.4 "verify", 5.5; autobuild/SPEC.md
// Q40.140, Q40.141): the sums read back, the counts, the file of skipped rows and the notices, on rows
// that `startLoad`, `handOver`, the real job of T06C and `settleImport` wrote. The job `intake.load`,
// which calls these parts, is a later step: `loaded` does what its turns do.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import { type IntakePlan, loadOrder, type PlanObject } from '@erp/intake';
import { createRoleCache } from '@erp/permissions/server';
import { NotFoundError } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { accessFor } from '../../src/context.ts';
import { PROBLEM_COLUMN } from '../../src/intake/collect.ts';
import { handOver, prepareBatch } from '../../src/intake/hand-over.ts';
import { knownOf, markOf } from '../../src/intake/known.ts';
import { startLoad } from '../../src/intake/load-start.ts';
import {
  loadNotice,
  reportOf,
  SKIPPED_ROWS_MAX,
  skippedPage,
  type VerifyCursor,
  verifySlice,
} from '../../src/intake/report.ts';
import { settleImport } from '../../src/intake/settle.ts';
import {
  IntakeConflictError,
  type IntakeRun,
  moveRun,
  type RunCounts,
  type RunEnd,
  runAtWork,
} from '../../src/intake/store.ts';
import { unusedOf } from '../../src/intake/unused.ts';
import { runIntakePreview } from '../../src/jobs/intake-preview.ts';
import { runIntakeSweep } from '../../src/jobs/intake-sweep.ts';
import { runImport } from '../../src/jobs/records-import.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { parseCsv, restore } from '../../src/procedures/csv-import.ts';
import { testApp } from '../../src/testing.ts';
import { contextOf as jobContext } from '../files/jobs-support.ts';
import { bytesOf } from '../files/support.ts';
import {
  ALL,
  COLUMNS,
  type Desk,
  holdJobs,
  OWN,
  openDesk,
  type Project,
  planned,
  type Tables,
  useJobs,
  type Who,
} from '../isolation/intake-cases/preview.ts';
import { okOf } from '../isolation/intake-cases/support.ts';
import { inChange, upload } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});
useJobs();

const FEATURES = ['intake.core', 'records.csv', 'notifications.inbox'];
let d: Desk;
beforeAll(async () => {
  const app = testApp();
  d = await openDesk(() => ({ app }));
  for (const feature of FEATURES) await grantTenantFeature(d.tenantId, feature);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set limits = '{"intake.projects": 1000}'
        where tenant_id = $1::uuid`,
      [d.tenantId],
    ),
  );
}, 120_000);
beforeEach(() => d.publish('me', {}));
// What the records of a test set off is not waited for by the next one.
afterEach(() => holdJobs(d));

const sql = <T>(text: string, params: unknown[] = []) => d.sql<T>(text, [d.tenantId, ...params]);

/** The context of a request, with the access of this moment. */
async function contextOf(who: Who = 'me'): Promise<TenantContext> {
  const { tenantId, db } = d;
  const user = { id: d.users[who] };
  const actor = { userId: user.id, staffId: null, requestId: 'report-parts' };
  const access = await accessFor(
    { tenantId, user, features: FEATURES, db, actor },
    { roles: createRoleCache({ ttlMs: 0 }) },
  );
  return {
    ...access,
    ...{ tenant: { id: tenantId }, session: { supportStaffId: null }, limits: {} },
    ...{ user, db, actor, features: FEATURES },
  } as unknown as TenantContext;
}

// ---------- a load ----------

interface Loaded extends Project {
  runId: string;
  plan: IntakePlan;
}
const at = ({ projectId, runId }: Loaded) => ({ projectId, runId });
/** The plan with the currency of `Pay` in the column `Note`, and each amount needed. */
const MONEY = {
  ...{ kind: 'money', decimal: '.' },
  currency: { column: 'Note' },
};
const byFirm = { kind: 'reference', object: 'firms', by: 'sourceId' };
const table = (source: string, typeKey: string, fields: object[]) => ({
  ...{ source, target: { typeKey }, sourceId: 'Id', match: { by: 'link' }, fields },
});
const OBJECTS = [
  table('firms', 'x_firm', [planned('x_name', 'Name'), planned('x_code', 'Code')]),
  table('people', 'x_person', [
    planned('x_name', 'Name'),
    planned('x_salary', 'Pay', MONEY, 'skip_row'),
    planned('x_firm', 'Firm', byFirm),
  ]),
];

/** A project with these tables and `OBJECTS` as its plan, not previewed. */
async function made(tables: Tables, objects: object[] = OBJECTS): Promise<Project> {
  const { projectId, planVersion } = await d.project('me', tables);
  const plan = { version: 1, objects };
  const input = { projectId, expectedVersion: planVersion, plan };
  return {
    projectId,
    ...okOf<{ planVersion: number }>(await d.call('me', 'intake.plan.save', input), 'plan.save'),
  };
}

/** Previews and loads a project up to its last commit: every batch written and settled. */
async function atWork(project: Project, updates: string[] = []): Promise<Loaded> {
  const { projectId } = project;
  const previewRunId = await d.previewed('me', project);
  const unused = await d.db.read((tx) => unusedOf(tx, { id: projectId }));
  const { runId } = await startLoad(await contextOf(), {
    ...{ projectId, previewRunId },
    confirm: {
      ...{ updates, leaveOut: true, unusedColumns: unused.columns },
      unusedTables: unused.tables.map(({ object }) => object),
    },
  });
  const run = { projectId, runId };
  await inChange(d, (tx) => moveRun(tx, run, { state: 'running' }));
  const [row] = await sql<{ plan: IntakePlan }>(
    'select plan from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid',
    [runId],
  );
  const plan = row?.plan as IntakePlan;
  const work = await runAtWork(d.db, runId, 'load');
  const options = markOf(work?.cursor ?? {})?.options ?? {};
  const ctx = jobContext('intake.load', d.db, { runId });
  for (const source of loadOrder(plan).levels.flat()) {
    const object = plan.objects.find((one) => one.source === source) as PlanObject;
    for (let after = 0; ; ) {
      const batch = await prepareBatch(ctx, { ...run, plan, options, after }, object, 1);
      if (!batch) break;
      expect(batch.skipped).toEqual([]);
      after = batch.after;
      const importId = await inChange(d, async (tx) => {
        const handed = await handOver(tx, run, batch);
        await tx.query(
          `update tenant.intake_runs set batch_import_id = $3::uuid
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, runId, handed.importId],
        );
        return handed.importId;
      });
      while (await runImport(jobContext('records.import', d.db, { importId })));
      const settled = await settleImport(d.db, ctx.actor, runId, importId, {
        knownOf: await knownOf(ctx, run),
      });
      expect(settled).toMatchObject({ done: true, status: 'done', open: 0 });
    }
  }
  return { ...project, runId, plan };
}

/** The sums read back with the rights of now. */
async function verified({ runId, plan }: Loaded): Promise<VerifyCursor> {
  const access = await contextOf();
  const { cursor, done } = await verifySlice(
    { db: d.db, access: access as never },
    { runId, plan },
    null,
    { sliceMs: 60_000 },
  );
  expect(done).toBe(true);
  return cursor;
}

/** The last commit of the load, as its job makes it. */
const ending = (load: Loaded, counts: RunCounts, to: RunEnd = { state: 'done' }) =>
  inChange(d, async (tx): Promise<IntakeRun> => {
    await tx.query(
      `update tenant.intake_runs set counts = $3::jsonb
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, load.runId, JSON.stringify(counts)],
    );
    const run = await moveRun(tx, at(load), to);
    await loadNotice(tx, run);
    return run;
  });
async function ended(load: Loaded, to?: RunEnd): Promise<RunCounts> {
  const cursor = await verified(load);
  const counts = await d.db.read((tx) => reportOf(tx, load, cursor));
  await ending(load, counts, to);
  return counts;
}
const loaded = async (project: Project, updates?: string[]): Promise<Loaded> => {
  const load = await atWork(project, updates);
  await ended(load);
  return load;
};

const person = (id: string, name: string, currency: string, pay: string, firm = '') => [
  ...[id, name, currency, pay, firm, ''],
];
const FIRM = [['1', 'A firm', '']];
/** `rows` is the sum of the four ends, and the reasons are those of the skipped rows. */
function expectWhole(counts: RunCounts): void {
  for (const [key, table] of Object.entries(counts.objects)) {
    const { rows, created, updated, unchanged, skipped, reasons } = table;
    expect(created + updated + unchanged + skipped, key).toBe(rows);
    expect(
      Object.values(reasons).reduce((sum, n) => sum + n, 0),
      key,
    ).toBe(skipped);
  }
}

// ---------- the counts and the sums ----------

describe('the report of a load', () => {
  it('has every row in one count and the sums of two currencies beside those of the source', async () => {
    const kept = await d.create('me', 'person', {
      x_name: 'Stored',
      x_salary: { amount: 7, currency: 'EUR' },
    });
    const project = await made({
      // The second firm of a code is refused by the store, which the preview cannot know.
      firms: [
        ['1', 'A firm', 'C1'],
        ['2', 'B firm', 'C1'],
      ],
      people: [
        person('1', 'Ann', 'EUR', '10.00', '1'),
        person('2', 'Bo', 'USD', '5.50'),
        person('3', 'Cy', 'EUR', '2.25', '77'),
        person('4', 'Di', 'EUR', 'much'),
        person('5', 'Ed', 'USD', '-1.50'),
        person('5', 'Ed', 'USD', '9.00'),
      ],
    });
    await d.link(project, 'people', '5', 'person', kept);
    const load = await atWork(project, ['people']);
    const counts = await ended(load);

    expectWhole(counts);
    expect(counts.objects.firms).toMatchObject({ rows: 2, create: 2, created: 1, skipped: 1 });
    expect(counts.objects.people).toMatchObject({
      ...{ rows: 6, create: 3, update: 1, skip: 2 },
      ...{ created: 3, updated: 1, unchanged: 0, skipped: 2 },
      reasons: { duplicate_source_id: 1, invalid_money: 1 },
      issues: { reference_not_found: 1 },
    });
    expect(counts.totals).toEqual([
      { object: 'people', fieldKey: 'x_salary', currency: 'EUR', source: 1225, written: 1225 },
      { object: 'people', fieldKey: 'x_salary', currency: 'USD', source: 1450, written: 1450 },
    ]);

    // The run keeps them, and the person gets them.
    const { projectId, runId } = load;
    const answer = okOf<{ counts: RunCounts }>(
      await d.call('me', 'intake.runs.get', { projectId, runId }),
      'intake.runs.get',
    );
    expect(answer.counts).toEqual(counts);

    // The same file again: the rows are there already.
    const again = await loaded({ ...project }, ['people', 'firms']);
    const second = await d.db.read((tx) => reportOf(tx, again, null));
    expectWhole(second);
    expect(second.objects.people).toMatchObject({ rows: 6, created: 0, unchanged: 4, skipped: 2 });
  }, 120_000);

  it('keeps what has no home, and counts a row the load did not come to as skipped', async () => {
    const project = await made({ firms: FIRM, people: [person('1', 'Ann', 'EUR', '1.00', '1')] }, [
      table('firms', 'x_firm', [planned('x_name', 'Name')]),
    ]);
    const load = await atWork(project);
    const before = await d.db.read((tx) => reportOf(tx, load, null));
    expect(before.noHome.objects).toEqual([{ object: 'people', rows: 1, reason: 'not_in_plan' }]);
    // As a load that ends before this row was handed over.
    await sql(
      `update tenant.intake_rows set result = null
        where tenant_id = $1::uuid and project_id = $2::uuid`,
      [load.projectId],
    );
    const counts = await d.db.read((tx) => reportOf(tx, load, null));
    expectWhole(counts);
    expect(counts.objects.firms).toMatchObject({
      ...{ rows: 1, created: 0, skipped: 1, reasons: { not_reached: 1 } },
    });
  });
});

describe('the sums read back', () => {
  const PAY = [
    person('1', 'Ann', 'EUR', '10.00'),
    person('2', 'Bo', 'USD', '5.50'),
    person('3', 'Cy', 'EUR', '2.25'),
  ];
  const writtenOf = async (load: Loaded) => {
    const cursor = await verified(load);
    const { totals } = await d.db.read((tx) => reportOf(tx, load, cursor));
    expect(totals.map(({ source }) => source)).toEqual([1225, 550]);
    return totals.map(({ written }) => written);
  };

  it('are what the records hold now, or null: never smaller for what the person cannot read', async () => {
    // Row 2 is a record of the boss since before; the others are new, and so their own.
    const old = await d.create('boss', 'person', { x_name: 'Stored' });
    const project = await made({ firms: FIRM, people: PAY });
    await d.link(project, 'people', '2', 'person', old);
    const load = await atWork(project, ['people']);
    expect(await writtenOf(load)).toEqual([1225, 550]);

    await d.publish('me', { person: { ...ALL, fields: { x_salary: 'hidden' } } });
    expect(await writtenOf(load), 'the field is hidden').toEqual([null, null]);
    await d.publish('me', { person: { ...ALL, read: { allow: false } } });
    expect(await writtenOf(load), 'the type is not theirs').toEqual([null, null]);

    // The system would still find the record that is not theirs.
    await d.publish('me', { person: { ...ALL, read: OWN } });
    expect(await writtenOf(load), 'one record is not theirs').toEqual([null, null]);
    await d.publish('me', {});
    expect(await writtenOf(load), 'with every right again').toEqual([1225, 550]);
    await d.remove('me', 'person', old);
    expect(await writtenOf(load), 'a record is gone').toEqual([null, null]);
  }, 60_000);

  it('are told only while the person may read the records they were made of', async () => {
    const told = async (load: Loaded) => {
      const answer = await d.call('me', 'intake.runs.get', at(load));
      const { counts } = okOf<{ counts: RunCounts }>(answer, 'intake.runs.get');
      expect(JSON.stringify(counts)).not.toContain('readBy');
      expect(counts.totals.map(({ source }) => source)).toEqual([1225, 550]);
      return counts.totals.map(({ written }) => written);
    };
    const old = await d.create('boss', 'person', { x_name: 'Stored' });
    const project = await made({ firms: FIRM, people: PAY });
    await d.link(project, 'people', '2', 'person', old);
    const load = await loaded(project, ['people']);
    expect(await told(load)).toEqual([1225, 550]);
    await d.publish('me', { person: { ...ALL, read: OWN } });
    expect(await told(load), 'one record is not theirs any more').toEqual([null, null]);

    // Read with that right, the sum is theirs while they have it, or a wider one.
    const own = await loaded(await made({ firms: FIRM, people: PAY }));
    expect(await told(own)).toEqual([1225, 550]);
    const when = {
      ...{ v: 1, root: { op: 'eq', left: { field: 'createdBy' }, right: { var: 'user.id' } } },
    };
    await d.publish('me', { person: { ...ALL, read: { allow: true, when } as typeof OWN } });
    expect(await told(own), 'another right to some records').toEqual([null, null]);
    await d.publish('me', {});
    expect(await told(own)).toEqual([1225, 550]);
    expect(await told(load)).toEqual([1225, 550]);
  }, 60_000);

  it('count a record once that two rows became', async () => {
    const load = await atWork(await made({ firms: FIRM, people: PAY }));
    await sql(
      `insert into tenant.intake_writes
              (tenant_id, command_id, run_id, seq, object_no, row_no, pass, type_id, record_id,
               source_object, source_key, state, action, written_version)
       select tenant_id, gen_random_uuid(), run_id, seq + 100, object_no, row_no, 2, type_id, record_id,
              source_object, source_key, state, action, written_version
         from tenant.intake_writes
        where tenant_id = $1::uuid and run_id = $2::uuid and source_object = 'people'`,
      [load.runId],
    );
    expect(await writtenOf(load)).toEqual([1225, 550]);
  });

  it('go on from the cursor slice by slice, and stay null once a slice could not read', async () => {
    const people = Array.from({ length: 450 }, (_, i) =>
      person(String(i + 1), `P${i}`, 'EUR', '0.01'),
    );
    const load = await atWork(await made({ firms: FIRM, people }));
    const slices = async (before: (slice: number) => Promise<unknown>) => {
      let cursor: VerifyCursor | null = null;
      for (let slice = 0; slice < 10; slice += 1) {
        await before(slice);
        const access = (await contextOf()) as never;
        // As the run keeps it between two slices.
        const saved = cursor && (JSON.parse(JSON.stringify(cursor)) as VerifyCursor);
        const step = await verifySlice({ db: d.db, access }, load, saved, { sliceMs: 0 });
        cursor = step.cursor;
        if (step.done) return { cursor, slice };
        const half = await d.db.read((tx) => reportOf(tx, load, cursor));
        expect(half.totals[0]?.written, 'before all is read').toBeNull();
      }
      throw new Error('no end');
    };
    const whole = await slices(async () => {});
    expect(whole.slice).toBeGreaterThan(1);
    expect(whole.cursor.sums).toEqual([{}, { x_salary: { EUR: 450 } }]);

    // Of a right that became narrower on the way: the first slice read with the wider one.
    const narrowed = await slices((slice) =>
      d.publish('me', slice >= 1 ? { person: { ...ALL, read: OWN } } : {}),
    );
    expect(narrowed.cursor.readBy).toEqual(whole.cursor.readBy);
    await d.publish('me', {});

    const hidden = await slices(async (slice) => {
      const fields = { x_salary: 'hidden' as const };
      await d.publish('me', slice === 1 ? { person: { ...ALL, fields } } : {});
    });
    expect(hidden.cursor.sums).toEqual([{}, { x_salary: null }]);
  }, 120_000);
});

// ---------- the notices ----------

describe('the notice of a load', () => {
  const told = () =>
    sql<{ kind: string; user: string; subject: unknown; email: string; push: string }>(
      `select kind, user_id::text as user, subject, email_state as email, push_state as push
         from tenant.notifications
        where tenant_id = $1::uuid and kind like 'intake.%'`,
    );
  beforeEach(() => sql('delete from tenant.notifications where tenant_id = $1::uuid'));
  const small = async () => atWork(await made({ firms: FIRM, people: [] }));

  it('is written with the end and only with it, once however often that is tried', async () => {
    const load = await small();
    const counts = await d.db.read((tx) => reportOf(tx, load, null));
    const failing = inChange(d, async (tx) => {
      await loadNotice(tx, await moveRun(tx, at(load), { state: 'done' }));
      throw new Error('the commit is lost');
    });
    await expect(failing).rejects.toThrow('the commit is lost');
    expect(await told(), 'of an end that was not written').toEqual([]);

    const run = await ending(load, counts);
    const one = {
      ...{ kind: 'intake.finished', user: d.users.me, subject: at(load) },
      ...{ email: 'none', push: 'none' },
    };
    expect(await told()).toEqual([one]);
    await inChange(d, (tx) => loadNotice(tx, run));
    expect(await told()).toEqual([one]);
  }, 60_000);

  it('says that a load failed, and nothing of one its person cancelled', async () => {
    const failed = await small();
    await ended(failed, { state: 'failed', code: 'plan_refused' });
    expect(await told()).toMatchObject([{ kind: 'intake.failed', subject: at(failed) }]);

    const cancelled = await small();
    const input = at(cancelled);
    okOf(await d.call('me', 'intake.runs.cancel', input), 'intake.runs.cancel');
    // The cancel wins over the end the job had in mind.
    const run = await ending(cancelled, { objects: {}, totals: [], noHome: NO_HOME });
    expect(run.state).toBe('cancelled');
    expect(await told()).toHaveLength(1);
  }, 60_000);
});
const NO_HOME = { objects: [], columns: [], options: [] };

// ---------- the skipped rows ----------

const SIGNS = ['=1+1', '+46', '-5', '@SUM(A1)', '\t=1+1', '\u200b=1+1', '\uff1d1', "\u200b'=1+1"];
const reasonOf = (load: Loaded, cursor?: string) =>
  skippedPage(d.db, d.users.me, { ...at(load), cursor }).then(
    ({ rows }) => `${rows} rows`,
    (error: unknown) => {
      if (error instanceof IntakeConflictError) return error.reason;
      throw error;
    },
  );

describe('the file of skipped rows', () => {
  it('holds the cells and headers of the source, none of which a spreadsheet runs', async () => {
    const project = await made({ firms: FIRM, people: [] });
    const people = SIGNS.map((sign, i) => person(String(i + 1), sign, 'EUR', sign));
    // The table as a source may hold it: the reader of files has rules of its own for names.
    const columns = ['Id', '=Name', '+Note', '-Pay', '@Firm', PROBLEM_COLUMN];
    await sql(
      `with rows as (
         insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
         select $1::uuid, $2::uuid, 9, r.n, r.cells
           from jsonb_array_elements($4::jsonb) with ordinality as r(cells, n))
       insert into tenant.intake_objects (tenant_id, project_id, object_no, object_key, name, columns,
              signature, rows, profiles, state)
       values ($1::uuid, $2::uuid, 9, 'signs', 'signs', $3::jsonb, '', $5::int, '[]', 'ready')`,
      [project.projectId, JSON.stringify(columns), JSON.stringify(people), people.length],
    );
    const money = { kind: 'money', decimal: '.', currency: { fixed: 'EUR' } };
    const plan = {
      version: 1,
      objects: [
        OBJECTS[0],
        table('signs', 'x_person', [
          planned('x_name', '=Name'),
          // Of `-5` this is an amount: that row is imported.
          planned('x_salary', '-Pay', money, 'skip_row'),
        ]),
      ],
    };
    const input = { projectId: project.projectId, expectedVersion: project.planVersion, plan };
    const saved = okOf<{ planVersion: number }>(
      await d.call('me', 'intake.plan.save', input),
      'plan.save',
    );
    const previewed = { projectId: project.projectId, ...saved };
    const load = await loaded(previewed);

    const { csv, rows, nextCursor } = await skippedPage(d.db, d.users.me, at(load));
    const [header = [], ...lines] = parseCsv(csv);
    expect(nextCursor).toBeNull();
    expect(lines).toHaveLength(rows);
    expect(rows).toBeGreaterThan(2);
    expect(csv).toMatch(/\r\n$/);
    for (const cell of [header, ...lines].flat()) {
      expect(cell).not.toMatch(/^(?:[\t\r]|[\s\u200b]*[=+\-@\uff1d])/);
    }
    // The column a file sent again already has is not there twice, and the last one is ours.
    expect(header.map(restore)).toEqual([...columns.slice(0, -1), PROBLEM_COLUMN]);
    for (const line of lines) expect(line.at(-1)).toBe('invalid_money');
    const skipped = people.filter(([id]) => lines.some(([first]) => first === id));
    expect(lines.map((line) => line.slice(0, -1).map(restore))).toEqual(
      skipped.map((row) => row.slice(0, -1)),
    );
  }, 60_000);

  it('has 5,000 rows a page, each page with its header, and every row once', async () => {
    const people = Array.from({ length: SKIPPED_ROWS_MAX + 3 }, (_, i) =>
      person(String(i + 1), `P${i}`, 'EUR', 'much'),
    );
    const load = await loaded(await made({ firms: FIRM, people }));
    const first = await skippedPage(d.db, d.users.me, at(load));
    expect(first.rows).toBe(5_000);
    const cursor = first.nextCursor ?? undefined;
    const second = await skippedPage(d.db, d.users.me, { ...at(load), cursor });
    expect([second.rows, second.nextCursor]).toEqual([3, null]);
    const pages = [first, second].map(({ csv }) => parseCsv(csv));
    for (const [header] of pages)
      expect(header).toEqual([...(COLUMNS.people ?? []), PROBLEM_COLUMN]);
    expect(pages.flatMap(([, ...lines]) => lines.map(([id]) => id))).toEqual(
      people.map(([id]) => id),
    );
  }, 120_000);

  it('begins a page with each table, and ends one before its cells are too many', async () => {
    const firms = [
      ['1', 'A firm', ''],
      ['1', 'A firm', ''],
    ];
    const people = ['1', '2', '3'].map((id) => person(id, `Name ${id}`, 'EUR', 'much'));
    const load = await loaded(await made({ firms, people }));
    const pagesOf = async (limits: { maxRows?: number; maxBytes?: number }) => {
      const pages: string[][][] = [];
      let cursor: string | undefined;
      do {
        const page = await skippedPage(d.db, d.users.me, { ...at(load), cursor }, limits);
        pages.push(parseCsv(page.csv));
        cursor = page.nextCursor ?? undefined;
      } while (cursor !== undefined && pages.length < 10);
      return pages.map(([header, ...lines]) => [header?.length, lines.length]);
    };
    // One of the two equal rows is the duplicate.
    expect(await pagesOf({})).toEqual([
      [4, 1],
      [7, 3],
    ]);
    expect(await pagesOf({ maxRows: 2 })).toEqual([
      [4, 1],
      [7, 2],
      [7, 1],
    ]);
    expect(await pagesOf({ maxBytes: 1 })).toEqual([
      [4, 1],
      [7, 1],
      [7, 1],
      [7, 1],
    ]);
  }, 60_000);

  it('is for the owner of the project only', async () => {
    const load = await loaded(await made({ firms: FIRM, people: [] }));
    expect(await skippedPage(d.db, d.users.me, at(load))).toEqual({
      ...{ csv: '', rows: 0, nextCursor: null },
    });
    for (const [user, run] of [
      [d.users.boss, at(load)],
      [d.users.me, { ...at(load), runId: newId() }],
    ] as const) {
      await expect(skippedPage(d.db, user, run)).rejects.toThrow(NotFoundError);
    }
  });
});

describe('rows that are another run’s by now', () => {
  const PEOPLE = [person('1', 'Ann', 'EUR', 'much'), person('2', 'Bo', 'EUR', 'much')];
  let load: Loaded;
  beforeEach(async () => {
    load = await loaded(await made({ firms: FIRM, people: PEOPLE }));
    expect(await reasonOf(load)).toBe('2 rows');
  }, 60_000);
  const startPreview = async () => {
    const { projectId, planVersion } = load;
    const answer = await d.call('me', 'intake.preview.start', { projectId, planVersion });
    return okOf<{ runId: string }>(answer, 'intake.preview.start').runId;
  };
  const cancel = async (runId: string) =>
    okOf(
      await d.call('me', 'intake.runs.cancel', { projectId: load.projectId, runId }),
      'intake.runs.cancel',
    );

  it('are gone after a newer preview that was cancelled half way, not after one that never began', async () => {
    await cancel(await startPreview());
    await d.runJobs();
    expect(await reasonOf(load), 'cancelled before it began').toBe('2 rows');

    const runId = await startPreview();
    const slice = () =>
      runIntakePreview(jobContext('intake.preview', d.db, { runId }), { sliceMs: 0, pageRows: 1 });
    expect(await slice()).toMatchObject({ again: {} });
    await cancel(runId);
    await slice();
    expect(await d.run(runId)).toMatchObject({ state: 'cancelled' });
    expect(await reasonOf(load)).toBe('rows_gone');
  }, 60_000);

  it('are gone after a new collect', async () => {
    const more = bytesOf('Id,Name\n1,New\n');
    await upload(d, d.sessions.me, load.projectId, 'more.csv', more);
    await d.collect('me', load.projectId);
    expect(await reasonOf(load)).toBe('rows_gone');
  });

  it('are gone after a file was removed', async () => {
    const { projectId } = load;
    const { sources } = okOf<{ sources: { id: string; name: string }[] }>(
      await d.call('me', 'intake.projects.get', { projectId }),
      'intake.projects.get',
    );
    const sourceId = sources.find(({ name }) => name === 'people.csv')?.id;
    okOf(await d.call('me', 'intake.files.remove', { projectId, sourceId }), 'intake.files.remove');
    expect(await reasonOf(load)).toBe('rows_gone');
  });

  it('are gone after the sweep, and once it has taken a part of them', async () => {
    await sql(
      `delete from tenant.intake_rows r using tenant.intake_objects o
        where r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.row_no = 1
          and (o.tenant_id, o.project_id, o.object_no) = (r.tenant_id, r.project_id, r.object_no)
          and o.object_key = 'people'`,
      [load.projectId],
    );
    expect(await reasonOf(load), 'half swept').toBe('rows_gone');

    await sql(
      `update tenant.intake_projects set touched_at = now() - interval '31 days'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [load.projectId],
    );
    while (await runIntakeSweep(jobContext('intake.sweep', getTenantDb(d.tenantId), undefined)));
    expect(
      await sql(
        'select 1 from tenant.intake_rows where tenant_id = $1::uuid and project_id = $2::uuid',
        [load.projectId],
      ),
    ).toEqual([]);
    expect(await reasonOf(load)).toBe('rows_gone');
  }, 60_000);
});
