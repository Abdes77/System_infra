// The permission matrix of the preview and the load of an import: docs/design/part-40-core.md section
// 6 (autobuild/steps/TIMPSS02.md; KPI K2), written before their code. For roles with every mix of the
// rights to read, create and update a type, on every record or on their own, with a hidden or a
// read-only field, on both storage settings: what a preview says of a row and what a load makes of
// it is what `records.create` and `records.update` give that role. `part-40-load-oracle.ts` says what
// that is, and the first tests hold it against the two procedures.
//
// Everything goes through the API as a signed-in member, whose role is published anew for each
// test. The tables are staged by SQL: a role may not save a plan that names a field hidden from it,
// but a plan may have been saved before the right was lost.
//
// The switch, as in `packages/server/test/isolation/intake-cases/ready.ts`: a part is registered once a
// file of `part-40-load-ready/` names it (`["preview"]`, `["load"]`), or with TIMPS_CASES=all.
// TIMPSS12a removes both.
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { testApp } from '../../../server/src/testing.ts';
import {
  ALL,
  type Desk,
  holdJobs,
  OWN,
  openDesk,
  type Project,
  planned,
  type Rule,
  type Storage,
  useJobs,
} from '../../../server/test/isolation/intake-cases/preview.ts';
import { entriesOf, isReady } from '../../../server/test/isolation/intake-cases/ready.ts';
import { okOf } from '../../../server/test/isolation/intake-cases/support.ts';
import {
  type Fate,
  FIELDS,
  type FieldKey,
  fateOf,
  foretold,
  type LoadCase,
  loadCases,
  markedOf,
  mayPlan,
  ROWS,
  type RowName,
} from './part-40-load-oracle.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const STORAGES: readonly Storage[] = ['json', 'table'];
const PARTS = ['preview', 'load'] as const;
const entries = entriesOf(new URL('./part-40-load-ready/', import.meta.url));
const TEST_MS = 60_000;

for (const part of PARTS) {
  it(`the cases of ${part} are listed: ${STORAGES.length * loadCases.length}`, () => {
    expect(STORAGES.length * loadCases.length).toBeGreaterThanOrEqual(100);
    const unknown = entries.filter((entry) => !(PARTS as readonly string[]).includes(entry));
    expect(unknown, 'entries that name no part').toEqual([]);
  });
}

/** What the file gives each field, and what the record held before. */
const GIVEN: Record<FieldKey, unknown> = {
  x_name: 'Loaded name',
  x_note: 'Loaded note',
  x_salary: { amount: 12345, currency: 'EUR' },
};
const HELD: Record<FieldKey, unknown> = {
  x_name: 'Held name',
  x_note: 'Held note',
  x_salary: { amount: 100, currency: 'EUR' },
};
const CELLS = [GIVEN.x_name, GIVEN.x_note, '123.45'];

/** The plan of the one table, without the field `without`. */
const planOf = (without: FieldKey | null) => ({
  version: 1,
  objects: [
    {
      source: 'people',
      target: { typeKey: 'x_person' },
      sourceId: 'Id',
      match: { by: 'link' },
      fields: [
        planned('x_name', 'Name'),
        planned('x_note', 'Note'),
        planned('x_salary', 'Pay', { kind: 'money', decimal: '.', currency: { fixed: 'EUR' } }),
      ].filter(({ to }) => to.fieldKey !== without),
    },
  ],
});

/** The rule of the role of a case for the type of the import. */
function ruleOf(c: LoadCase): Rule {
  const right = { 'every record': ALL.read, 'own records': OWN, none: undefined };
  const [read, update] = [right[c.read], right[c.update]];
  const marked = markedOf(c);
  return {
    ...(read && { read }),
    ...(c.create && { create: ALL.create }),
    ...(update && { update }),
    ...(marked && { fields: { [marked]: c.marks === 'a hidden field' ? 'hidden' : 'readonly' } }),
  };
}

interface Stored {
  id: string;
  version: number;
  values: Partial<Record<FieldKey, unknown>>;
}
/** A record as the boss sees it, who may read all; null when there is none. */
async function stored(d: Desk, id: string): Promise<Stored | null> {
  const typeId = d.ids.types.person;
  const answer = await d.call('boss', 'records.get', { typeId, id });
  const row = okOf<{ id: string; version: number; values?: Record<string, unknown> }>(
    answer,
    'records.get',
  );
  // `callAs` answers the whole body where the output is null: there is no such record.
  if (!row.values) return null;
  const { values } = row;
  const own = FIELDS.map((key) => [key, values[d.ids.fields.person[key] as string] ?? null]);
  return { id: row.id, version: row.version, values: Object.fromEntries(own) };
}

/** The records the three linked rows of a test lead to, made anew for it. */
async function linkedRecords(d: Desk): Promise<Record<Exclude<RowName, 'new'>, string>> {
  await d.publish('me', {});
  const made = {
    mine: await d.create('me', 'person', HELD),
    theirs: await d.create('boss', 'person', HELD),
    gone: await d.create('boss', 'person', HELD),
  };
  await d.remove('boss', 'person', made.gone);
  // What else the workspace does about these records is not looked at here, and takes its time.
  await holdJobs(d);
  return made;
}

/** A project of `me` with the four rows in one table, the links of three, and `plan`. */
async function staged(
  d: Desk,
  records: Awaited<ReturnType<typeof linkedRecords>>,
  plan: object,
): Promise<Project> {
  const projectId = newId();
  const columns = ['Id', 'Name', 'Note', 'Pay', 'Row'];
  const rows = ROWS.map((name, i) => [`${i + 1}`, ...CELLS, name]);
  const at = [d.tenantId, projectId];
  await d.sql(
    `insert into tenant.intake_projects (tenant_id, id, name, owner_user_id, source_kind, plan, version,
                                         plan_settled)
     values ($1::uuid, $2::uuid, 'Matrix', $3::uuid, 'files', $4::jsonb, 1, $5::jsonb)`,
    [
      ...at,
      d.users.me,
      JSON.stringify(plan),
      // Nobody asks about the columns that no field reads.
      JSON.stringify(
        ['Note', 'Pay', 'Row'].map((column) => ({
          table: 'people',
          column,
          by: d.users.me,
          at: new Date().toISOString(),
        })),
      ),
    ],
  );
  await d.sql(
    `insert into tenant.intake_runs (tenant_id, id, project_id, kind, state, started_at, finished_at)
     values ($1::uuid, $3::uuid, $2::uuid, 'collect', 'done', now(), now())`,
    [...at, newId()],
  );
  await d.sql(
    `with rows as (
       insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
       select $1::uuid, $2::uuid, 1, r.n, r.cells
         from jsonb_array_elements($4::jsonb) with ordinality as r(cells, n))
     insert into tenant.intake_objects
       (tenant_id, project_id, object_no, object_key, name, columns, signature, rows, bytes, profiles, state)
     values ($1::uuid, $2::uuid, 1, 'people', 'people', $3::jsonb, '', jsonb_array_length($4::jsonb),
             octet_length(($4::jsonb)::text), '[]', 'ready')`,
    [...at, JSON.stringify(columns), JSON.stringify(rows)],
  );
  await d.sql(
    `insert into tenant.intake_links
       (tenant_id, project_id, source_object, source_key, type_id, record_id, record_version, run_id)
     select $1::uuid, $2::uuid, 'people', 'i:' || l.n, $3::uuid, l.id, 1, $5::uuid
       from unnest($4::uuid[]) with ordinality as l0(id, i), lateral (select l0.id, l0.i + 1 as n) l`,
    [...at, d.ids.types.person, [records.mine, records.theirs, records.gone], newId()],
  );
  return { projectId, planVersion: 1 };
}

/** The call is refused as a plan the role may not have, and no run starts by it. */
async function expectPlanRefused(d: Desk, path: string, input: object) {
  const runs = await d.runs();
  const answer = await d.call('me', path, input);
  expect(answer, `${path}: ${JSON.stringify(answer.data)}`).toMatchObject({
    status: 422,
    data: { code: 'VALIDATION' },
  });
  expect(await d.runs(), 'a run started').toEqual(runs);
}

interface StagedRow extends Record<string, unknown> {
  name: RowName;
  outcome: string;
  reason: string | null;
  result: string | null;
  id: string | null;
}
const rowsOf = (d: Desk, projectId: string) =>
  d.sql<StagedRow>(
    `select cells->>4 as name, outcome, reason, result, record_id::text as id from tenant.intake_rows
      where tenant_id = $1::uuid and project_id = $2::uuid order by row_no`,
    [d.tenantId, projectId],
  );

/** A preview says of each row what the oracle does, in its answer and in the rows it leaves. */
async function testPreview(d: Desk, c: LoadCase): Promise<void> {
  const records = await linkedRecords(d);
  const marked = markedOf(c);
  const rule = { person: ruleOf(c) };
  const project = await staged(d, records, planOf(marked));
  if (!mayPlan(c)) {
    // Valid for whoever may do all; then the role loses the rights.
    await d.previewed('me', project);
    await d.publish('me', rule);
    await expectPlanRefused(d, 'intake.preview.start', project);
    return;
  }
  await d.publish('me', rule);
  await d.previewed('me', project);
  const fates = (rows: { name: RowName; outcome: string; reason: string | null }[]) =>
    rows.map(({ name, outcome, reason }): [RowName, unknown] => [
      name,
      outcome === 'skip' ? reason : outcome,
    ]);
  const answer = okOf<{ examples: { rowNo: number; outcome: string; reason: string | null }[] }>(
    await d.call('me', 'intake.preview.get', { projectId: project.projectId }),
    'intake.preview.get',
  );
  const told = [...answer.examples]
    .sort((a, b) => a.rowNo - b.rowNo)
    .map(({ rowNo, outcome, reason }) => ({ name: ROWS[rowNo - 1] as RowName, outcome, reason }));
  for (const said of [fates(await rowsOf(d, project.projectId)), fates(told)]) {
    expect(said.map(([name]) => name)).toEqual(ROWS);
    for (const [name, fate] of said) expect(foretold(c, name), `the row ${name}`).toContain(fate);
  }
  if (marked) {
    // A plan of the time when the role could still fill the field.
    const named = await staged(d, records, planOf(null));
    await expectPlanRefused(d, 'intake.preview.start', named);
  }
}

/** A load makes of each row what the oracle says, in its records, its rows and its numbers. */
async function testLoad(d: Desk, c: LoadCase): Promise<void> {
  const records = await linkedRecords(d);
  const marked = markedOf(c);
  const rule = { person: ruleOf(c) };
  const untouched = async () => {
    for (const name of ['mine', 'theirs'] as const) {
      expect(await stored(d, records[name]), name).toMatchObject({ version: 1, values: HELD });
    }
  };
  if (marked || !mayPlan(c)) {
    // Previewed with every right; then the role loses them, and the load may not start.
    const before = await staged(d, records, planOf(null));
    const previewRunId = await d.previewed('me', before);
    await d.publish('me', rule);
    await expectPlanRefused(d, 'intake.load.start', {
      projectId: before.projectId,
      previewRunId,
      confirm: { updates: ['people'], leaveOut: false, unusedColumns: [], unusedTables: [] },
    });
    await d.runJobs();
    await untouched();
    if (!mayPlan(c)) return;
  }
  const project = await staged(d, records, planOf(marked));
  await d.publish('me', rule);
  const previewRunId = await d.previewed('me', project);
  const updates = (await rowsOf(d, project.projectId)).some(({ outcome }) => outcome === 'update');
  await untouched();
  /** Every version of every record of the workspace. */
  const versions = async () => {
    const [row] = await d.sql<{ n: number }>(
      'select count(*)::int as n from tenant.record_versions where tenant_id = $1::uuid',
      [d.tenantId],
    );
    return row?.n ?? 0;
  };
  const versionsBefore = await versions();
  const runId = await d.startLoad('me', project, previewRunId, {
    updates: updates ? ['people'] : [],
  });
  await d.runJobs();
  expect(await d.run(runId)).toMatchObject({ state: 'done', error: null });

  const rows = await rowsOf(d, project.projectId);
  expect(rows.map(({ name }) => name)).toEqual(ROWS);
  const ended = (row: StagedRow): unknown => {
    if (row.result === 'created') return 'create';
    if (row.result === 'updated') return 'update';
    return row.result === 'skipped' || row.outcome === 'skip' ? row.reason : `open: ${row.outcome}`;
  };
  expect(rows.map((row) => [row.name, ended(row)])).toEqual(
    ROWS.map((name) => [name, fateOf(c, name)]),
  );

  // The records themselves, as somebody sees them who may read all.
  const kept = (held: Record<FieldKey, unknown> | null) =>
    marked ? { ...GIVEN, [marked]: held?.[marked] ?? null } : GIVEN;
  const made = await d.sql<{ id: string; action: string }>(
    `select v.record_id::text as id, v.action from tenant.record_versions v
      where v.tenant_id = $1::uuid and v.command_id in
        (select command_id from tenant.intake_writes where tenant_id = $1::uuid and run_id = $2::uuid)`,
    [d.tenantId, runId],
  );
  const written: [string, Fate][] = [];
  for (const { name, id } of rows) {
    const fate = fateOf(c, name);
    if (name === 'gone') continue;
    if (name === 'new') {
      const record = id === null ? null : await stored(d, id);
      if (fate === 'create') {
        expect(record, 'the new record').toMatchObject({ version: 1, values: kept(null) });
        written.push([String(id), fate]);
      } else expect(record, 'no new record').toBeNull();
      continue;
    }
    const now = await stored(d, records[name]);
    if (fate === 'update') {
      expect(now, name).toMatchObject({ version: 2, values: kept(HELD) });
      written.push([records[name], fate]);
    } else expect(now, name).toMatchObject({ version: 1, values: HELD });
  }
  expect(made.map(({ id, action }) => [id, action]).sort(), 'every write of the run').toEqual(
    written.sort(),
  );
  // And none beside the ledger, where nothing would tell of it.
  expect(await versions(), 'the writes in the workspace').toBe(versionsBefore + written.length);

  const count = (of: (fate: Fate) => boolean) => ROWS.filter((name) => of(fateOf(c, name))).length;
  const report = okOf(
    await d.call('me', 'intake.report.get', { projectId: project.projectId, runId }),
    'intake.report.get',
  );
  expect(report).toMatchObject({
    counts: {
      objects: {
        people: {
          rows: ROWS.length,
          created: count((fate) => fate === 'create'),
          updated: count((fate) => fate === 'update'),
          skipped: count((fate) => fate !== 'create' && fate !== 'update'),
        },
      },
    },
  });
}

describe.each(STORAGES)('an import on %s storage', (storage) => {
  useJobs();
  let d: Desk;
  beforeAll(async () => {
    const app = testApp();
    d = await openDesk(() => ({ app }), undefined, storage);
    for (const feature of ['intake.core', 'records.csv']) {
      await grantTenantFeature(d.tenantId, feature);
    }
  }, 60_000);

  it(
    'the oracle says what `records.create` and `records.update` give each role',
    async () => {
      const typeId = d.ids.types.person;
      const values = Object.fromEntries(
        FIELDS.map((key) => [d.ids.fields.person[key], GIVEN[key]]),
      );
      const STATUS: Record<Fate, number> = {
        create: 200,
        update: 200,
        forbidden: 403,
        record_gone: 404,
      };
      for (const c of loadCases) {
        const records = await linkedRecords(d);
        await d.publish('me', { person: ruleOf(c) });
        const marked = markedOf(c);
        for (const name of ROWS) {
          const what = `${JSON.stringify(c)}: ${name}`;
          const id = name === 'new' ? newId() : records[name];
          const answer =
            name === 'new'
              ? await d.call('me', 'records.create', { typeId, id, values })
              : await d.call('me', 'records.update', { typeId, id, expectedVersion: 1, values });
          const fate = fateOf(c, name);
          expect([answer.status, name === 'gone'], what).toEqual([STATUS[fate], name === 'gone']);
          if (name === 'gone' || (name === 'new' && fate !== 'create')) continue;
          const held = name === 'new' ? null : HELD;
          const wrote = answer.status === 200;
          expect((await stored(d, id))?.values, what).toEqual(
            wrote ? { ...GIVEN, ...(marked && { [marked]: held?.[marked] ?? null }) } : held,
          );
        }
      }
    },
    TEST_MS,
  );

  const tests = { preview: testPreview, load: testLoad };
  for (const part of PARTS.filter((name) => isReady(name, entries))) {
    for (const c of loadCases) {
      it(
        `TIMPS matrix ${part}: ${storage}, reads ${c.read}, creates ${c.create}, updates ${c.update}, ${c.marks}`,
        () => tests[part](d, c),
        TEST_MS,
      );
    }
  }
});
