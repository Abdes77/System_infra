// `intake.report.*` over whole loads, all through the API and the real jobs (TIMPSS09b;
// docs/design/part-40-core.md 5.5; autobuild/SPEC.md Q40.136, Q40.140; KPI KIMP1b): every row of every
// file of the fixtures ends as created, updated, unchanged or skipped with a reason; the skipped rows
// come back as a file that can be corrected and sent again; and what a report names is decided with the
// rights of now. The parts it is made of are `report-parts.test.ts`.
import { readdirSync } from 'node:fs';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource, type SourceTable } from '../../../intake-files/src/index.ts';
import { groupNames, groupOf } from '../../../intake-files/test/cases/index.ts';
import { committedDir } from '../../../intake-files/test/make-fixtures.ts';
import { PROBLEM_COLUMN } from '../../src/intake/collect.ts';
import { DUPLICATE } from '../../src/intake/rows.ts';
import type { RunView } from '../../src/intake/store.ts';
import { SOURCE_TYPES } from '../../src/intake/uploads.ts';
import { parseCsv, restore } from '../../src/procedures/csv-import.ts';
import { testApp } from '../../src/testing.ts';
import { bytesOf } from '../files/support.ts';
import {
  ALL,
  COLUMNS,
  type Desk,
  OWN,
  openDesk,
  type Project,
  planned,
  type Tables,
  useJobs,
  type Who,
} from '../isolation/intake-cases/preview.ts';
import { okOf } from '../isolation/intake-cases/support.ts';
import { type Reply, refusalOf, upload } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});
useJobs();

async function open(): Promise<Desk> {
  const app = testApp();
  const desk = await openDesk(() => ({ app }));
  for (const feature of ['intake.core', 'records.csv']) {
    await grantTenantFeature(desk.tenantId, feature);
  }
  await withConn('migrator', 'platform', (c) =>
    c.query('update platform.tenant_overrides set limits = $2::jsonb where tenant_id = $1::uuid', [
      desk.tenantId,
      // One person sends every file of the fixtures within a few minutes.
      JSON.stringify({ 'intake.projects': 1000, 'rate.user': 100_000, 'rate.tenant': 100_000 }),
    ]),
  );
  return desk;
}
let d: Desk;
beforeAll(async () => {
  d = await open();
}, 120_000);
beforeEach(() => d.publish('me', {}));

// ---------- a load ----------

interface Load extends Project {
  runId: string;
}
type Counts = RunView['counts'];
type Table = Counts['objects'][string];
const ok = async <T>(on: Desk, path: string, input: object): Promise<T> =>
  okOf<T>(await on.call('me', path, input), path);

const saved = async (on: Desk, { projectId, planVersion }: Project, objects: object[]) => {
  const input = { projectId, expectedVersion: planVersion, plan: { version: 1, objects } };
  return { projectId, ...(await ok<{ planVersion: number }>(on, 'intake.plan.save', input)) };
};
/** Previews and loads a project, agreeing to all the preview tells. */
async function load(on: Desk, project: Project): Promise<Load> {
  const { projectId } = project;
  const previewRunId = await on.previewed('me', project);
  const shown = await ok<{
    counts: Counts;
    unusedColumns: { object: string; column: string }[];
    unusedTables: { object: string }[];
  }>(on, 'intake.preview.get', { projectId });
  const runId = await on.startLoad('me', project, previewRunId, {
    updates: Object.entries(shown.counts.objects).flatMap(([key, { update }]) =>
      update > 0 ? [key] : [],
    ),
    unusedColumns: shown.unusedColumns.map(({ object, column }) => ({ object, column })),
    unusedTables: shown.unusedTables.map(({ object }) => object),
  });
  await on.runJobs();
  expect(await on.run(runId)).toMatchObject({ kind: 'load', state: 'done', error: null });
  return { ...project, runId };
}
const byRun = ({ projectId, runId }: Load) => ({ projectId, runId });
const report = (on: Desk, run: Load) => ok<RunView>(on, 'intake.report.get', byRun(run));

interface Skipped {
  csv: string;
  rows: number;
  nextCursor: string | null;
}
/** The pages of the file of skipped rows. */
async function skippedPages(on: Desk, run: Load): Promise<Skipped[]> {
  const pages: Skipped[] = [];
  let cursor: string | undefined;
  do {
    const page: Skipped = await ok(on, 'intake.report.skipped', { ...byRun(run), cursor });
    pages.push(page);
    cursor = page.nextCursor ?? undefined;
  } while (cursor !== undefined);
  return pages;
}

const sumOf = (numbers: Record<string, number>) =>
  Object.values(numbers).reduce((sum, n) => sum + n, 0);
/** The four ends of a table, which are its rows, and as many reasons as skipped rows. */
function endsOf({ rows, created, updated, unchanged, skipped, reasons }: Table) {
  expect(created + updated + unchanged + skipped).toBe(rows);
  expect(sumOf(reasons)).toBe(skipped);
  return { rows, created, updated, unchanged, skipped };
}

const table = (source: string, typeKey: string, fields: object[], sourceId = 'Id') => ({
  ...{ source, target: { typeKey }, sourceId, match: { by: 'link' }, fields },
});

// ---------- KIMP1b ----------

interface Fixture {
  path: string;
  fileName: string;
  bytes: Uint8Array;
  /** The tables the file holds, or the code of why it cannot be read. */
  tables: SourceTable[] | string;
}
const hasReader = (name: string) =>
  Object.hasOwn(SOURCE_TYPES, name.slice(name.lastIndexOf('.') + 1).toLowerCase());

/**
 * Every committed file by its case. What it holds is what its case expects, written by hand; the reader
 * itself is asked only where a case says less: the group `kind` names no table, a lowered limit is not
 * the server's, and a file without a name a person can send gets one.
 */
async function fixtures(): Promise<Fixture[]> {
  const found: Fixture[] = [];
  for (const group of groupNames) {
    for (const { id, fileName: named, bytes, limits, expect: wanted } of groupOf(group).fixed) {
      const isWhole = group !== 'kind' && limits === undefined;
      const fileName = named !== undefined && hasReader(named) ? named : `${id}.txt`;
      const file = { path: `${group}/${id}.bin`, fileName, bytes: bytes() };
      if (isWhole && fileName === named) {
        found.push({ ...file, tables: 'code' in wanted ? wanted.code : wanted.bundle.tables });
        continue;
      }
      const read = await readSource({ bytes: file.bytes, fileName });
      found.push({ ...file, tables: read.ok ? read.bundle.tables : read.code });
    }
  }
  return found;
}

/** Files that go into one project: no two with a table of the same name or the same columns. */
function apart(files: readonly Fixture[]): Fixture[][] {
  const projects: { files: Fixture[]; taken: Set<string> }[] = [];
  for (const file of files) {
    const tables = typeof file.tables === 'string' ? [] : file.tables;
    const marks = [
      file.fileName,
      ...tables.flatMap(({ name, columns }) => [
        `table ${name.toLowerCase()}`,
        `columns ${JSON.stringify(columns.map((column) => column.trim().toLowerCase()).sort())}`,
      ]),
    ];
    let project = projects.find(
      (one) => one.files.length < 20 && !marks.some((mark) => one.taken.has(mark)),
    );
    if (!project) {
      project = { files: [], taken: new Set() };
      projects.push(project);
    }
    project.files.push(file);
    for (const mark of marks) project.taken.add(mark);
  }
  return projects.map(({ files }) => files);
}

type Cells = SourceTable['rows'][number];
const textOf = (cell: Cells[number] | undefined) => (cell ?? '').trim();
/** Whether a field of the type `text` takes it: one line of at most 500 characters. */
const fits = (text: string) => text.length <= 500 && !/[\r\n]/.test(text);

/**
 * How the rows of a table end, told from its cells alone. The first column is the source's id and the
 * name, `note` the place of the column of the note; `before` is that of the load before this one.
 */
function endsExpected({ rows }: SourceTable, note: number, before: number | null) {
  const last = new Map(rows.map((cells, i) => [textOf(cells[0]), i]));
  const isSkipped = (cells: Cells, i: number, at: number) => {
    const id = textOf(cells[0]);
    return (id !== '' && last.get(id) !== i) || !fits(id) || !fits(textOf(cells[at]));
  };
  const ends = { rows: rows.length, created: 0, updated: 0, unchanged: 0, skipped: 0 };
  const skipped: Cells[] = [];
  for (const [i, cells] of rows.entries()) {
    if (isSkipped(cells, i, note)) {
      ends.skipped += 1;
      skipped.push(cells);
    } else if (before === null || isSkipped(cells, i, before)) ends.created += 1;
    else if (textOf(cells[note]) === textOf(cells[before])) ends.unchanged += 1;
    else ends.updated += 1;
  }
  return { ends, skipped };
}

describe('KIMP1b: every row of every file of the fixtures', () => {
  it('ends as created, updated, unchanged or skipped with a reason, exactly', async () => {
    const files = await fixtures();
    const committed = readdirSync(committedDir, { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.bin'))
      .map((name) => name.replaceAll('\\', '/'));
    expect(files.map(({ path }) => path).sort(), 'each file has its case').toEqual(
      committed.sort(),
    );
    const on = await open();
    const all = { rows: 0, created: 0, updated: 0, unchanged: 0, skipped: 0 };

    for (const own of apart(files)) {
      const names = own.map(({ path }) => path).join(', ');
      const { projectId } = await ok<{ projectId: string }>(on, 'intake.projects.create', {
        name: 'Fixtures',
      });
      for (const { fileName, bytes } of own) {
        const { completed } = await upload(on, on.sessions.me, projectId, fileName, bytes);
        expect(completed.status, fileName).toBe(200);
      }
      await on.collect('me', projectId);
      const { sources, objects } = await ok<{
        sources: { state: string; errorCode: string | null }[];
        objects: { key: string; columns: string[]; rows: number; state: string }[];
      }>(on, 'intake.projects.get', { projectId });
      expect(
        sources.map(({ state, errorCode }) => errorCode ?? state),
        names,
      ).toEqual(own.map(({ tables }) => (typeof tables === 'string' ? tables : 'staged')));
      const tables = own.flatMap((file) => (typeof file.tables === 'string' ? [] : file.tables));
      expect(
        objects.map(({ rows, columns, state }) => [rows, columns.length, state]),
        names,
      ).toEqual(tables.map(({ rows, columns }) => [rows.length, columns.length, 'ready']));
      if (tables.length === 0) continue;

      let project: Project = { projectId, planVersion: 0 };
      // The note is the second column, then the last one: rows whose two cells are the same stay.
      const second = ({ columns }: { columns: string[] }) => Math.min(1, columns.length - 1);
      const last = ({ columns }: { columns: string[] }) => columns.length - 1;
      for (const [noteOf, beforeOf] of [
        [second, null],
        [last, second],
      ] as const) {
        const plan = objects.map((object) =>
          table(
            object.key,
            'x_person',
            [
              planned('x_name', object.columns[0] as string),
              planned('x_note', object.columns[noteOf(object)] as string),
            ],
            object.columns[0],
          ),
        );
        project = await saved(on, project, plan);
        const run = await load(on, project);
        const { counts } = await report(on, run);
        const wanted = tables.map((one) => endsExpected(one, noteOf(one), beforeOf?.(one) ?? null));
        expect(
          Object.fromEntries(Object.entries(counts.objects).map(([key, t]) => [key, endsOf(t)])),
          names,
        ).toEqual(Object.fromEntries(objects.map(({ key }, i) => [key, wanted[i]?.ends])));

        // The rows that are no record are the very rows of the file, each with its reason.
        const lines = (await skippedPages(on, run)).flatMap(({ csv, rows }) => {
          const body = parseCsv(csv).slice(1);
          expect(body).toHaveLength(rows);
          return body;
        });
        expect(
          lines.map((line) => line.slice(0, -1).map(restore)),
          names,
        ).toEqual(wanted.flatMap(({ skipped }) => skipped.map((row) => row.map((c) => c ?? ''))));
        for (const line of lines) expect(line.at(-1), names).toMatch(/^[a-z_]+(\|[a-z_]+)*$/);
        for (const { ends } of wanted) {
          for (const key of Object.keys(all) as (keyof typeof all)[]) all[key] += ends[key];
        }
      }
    }

    // Not one end is there by its name only, and no record was made twice or without its row.
    for (const [end, rows] of Object.entries(all)) expect(rows, end).toBeGreaterThan(0);
    const [made] = await on.sql(
      `select count(*)::int as links, count(distinct record_id)::int as records,
              (select count(*)::int from ${testRecordTable()} r
                where r.tenant_id = $1::uuid and r.deleted_at is null) as stored
         from tenant.intake_links where tenant_id = $1::uuid`,
      [on.tenantId],
    );
    expect(made).toEqual({ links: all.created, records: all.created, stored: all.created });
  }, 600_000);
});

// ---------- the skipped rows ----------

const PAY = { kind: 'money', decimal: '.', currency: { fixed: 'EUR' } };
/** People whose amount has to be one, beside the firms. */
const NEEDS_PAY = [
  table('firms', 'x_firm', [planned('x_name', 'Name'), planned('x_code', 'Code')]),
  table('people', 'x_person', [
    planned('x_name', 'Name'),
    planned('x_note', 'Note'),
    planned('x_salary', 'Pay', PAY, 'skip_row'),
  ]),
];
const made = async (tables: Tables): Promise<Project> =>
  saved(d, await d.project('me', tables), NEEDS_PAY);
const person = (id: string, name: string, pay: string) => [id, name, '', pay, '', ''];
const total = (source: number, written: number | null) => ({
  ...{ object: 'people', fieldKey: 'x_salary', currency: 'EUR', source, written },
});
const FIRM = [['1', 'A firm', '']];

describe('the skipped rows', () => {
  it('have a reason each, also past the first hundred that were refused', async () => {
    // Only the store refuses a code that is taken: the preview calls each of these a new record.
    const firms = Array.from({ length: 151 }, (_, i) => [`${i + 1}`, `Firm ${i + 1}`, 'taken']);
    const run = await load(d, await made({ firms, people: [person('1', 'Ann', 'much')] }));
    const { counts } = await report(d, run);
    const { firms: table } = counts.objects;
    expect(table).toMatchObject({ rows: 151, create: 151, created: 1, skipped: 150 });
    expect(sumOf(table?.reasons ?? {})).toBe(150);

    const pages = await skippedPages(d, run);
    expect(pages.map(({ rows }) => rows)).toEqual([150, 1]);
    const [[header, ...lines], [, other]] = pages.map(({ csv }) => parseCsv(csv)) as [
      string[][],
      string[][],
    ];
    expect(header).toEqual([...(COLUMNS.firms ?? []), PROBLEM_COLUMN]);
    expect(lines.map(([id]) => id)).toEqual(firms.slice(1).map(([id]) => id));
    const told: Record<string, number> = {};
    for (const line of lines) {
      const [reason = ''] = (line.at(-1) ?? '').split('|');
      told[reason] = (told[reason] ?? 0) + 1;
    }
    expect(told, 'the reasons of the file are those of the counts').toEqual(table?.reasons);
    expect(Object.keys(told)).not.toContain('');
    expect(other?.at(-1)).toBe('invalid_money');
  }, 120_000);

  it('corrected and sent again become records once, and all others are unchanged', async () => {
    const people = [
      person('1', 'Ada', '10.00'),
      person('2', 'Bea', 'much'),
      person('3', 'Cid', '2.25'),
      person('4', 'Dan', 'lots'),
      person('4', 'Dan', 'more'),
    ];
    const project = await made({ firms: FIRM, people });
    const first = await load(d, project);
    const { counts } = await report(d, first);
    expect(counts.objects.people).toMatchObject({
      ...{ rows: 5, created: 2, skipped: 3 },
      reasons: { invalid_money: 2, [DUPLICATE]: 1 },
    });
    expect(counts.totals).toEqual([total(1225, 1225)]);

    const [page] = await skippedPages(d, first);
    const send = async (name: string, text: string): Promise<Counts> => {
      const { projectId } = project;
      const { completed } = await upload(d, d.sessions.me, projectId, name, bytesOf(text));
      expect(completed.status).toBe(200);
      await d.collect('me', projectId);
      return (await report(d, await load(d, project))).counts;
    };
    const corrected = (text: string) =>
      text.replace('much', '5.50').replace('lots', '9.99').replace('more', '1.50');
    const second = await send('skipped.csv', corrected(page?.csv ?? ''));
    // The row that stood twice still does: only the last of them is a record.
    expect(second.objects.people && endsOf(second.objects.people)).toEqual({
      ...{ rows: 3, created: 2, updated: 0, unchanged: 0, skipped: 1 },
    });
    expect(second.objects.firms).toMatchObject({ rows: 1, unchanged: 1 });
    expect(second.totals).toEqual([total(700, 700)]);

    const whole = [COLUMNS.people as string[], ...people].map((row) => `${row.join(',')}\n`);
    const third = await send('people.csv', corrected(whole.join('')));
    expect(third.objects.people && endsOf(third.objects.people)).toEqual({
      ...{ rows: 5, created: 0, updated: 0, unchanged: 4, skipped: 1 },
    });
    const names = ['Ada', 'Bea', 'Cid', 'Dan'];
    const stored = (await d.records('person')).filter(({ values }) =>
      names.includes(String(values.x_name)),
    );
    expect(stored.map(({ version, values }) => [version, values.x_name, values.x_salary])).toEqual(
      [1000, 550, 225, 150].map((amount, i) => [1, names[i], { amount, currency: 'EUR' }]),
    );
  }, 120_000);
});

// ---------- who gets it, and what it names ----------

describe('the report', () => {
  let run: Load;
  beforeAll(async () => {
    const people = [person('1', 'Eva', '12.50'), person('2', 'Fay', 'much')];
    const project = await made({ firms: FIRM, people });
    // One record is somebody else's since before.
    const old = await d.create('boss', 'firm', { x_name: 'Stored' });
    await d.link(project, 'firms', '1', 'firm', old);
    const theirs = await d.create('boss', 'person', { x_name: 'Stored' });
    await d.link(project, 'people', '1', 'person', theirs);
    run = await load(d, project);
  }, 120_000);

  const asked = async (path: string, input: object, who: Who = 'me') =>
    refusalOf((await d.call(who, `intake.report.${path}`, input)) as Reply);

  it('is for the person whose project it is, and says nothing else to anybody', async () => {
    for (const path of ['get', 'skipped']) {
      expect(await asked(path, byRun(run))).toBe('answered');
      for (const who of ['other', 'boss'] as const) {
        expect(await asked(path, byRun(run), who), who).toBe('NOT_FOUND');
        expect(await asked(path, { ...byRun(run), cursor: 'x' }, who), who).toBe('NOT_FOUND');
      }
      for (const wrong of [{ runId: newId() }, { projectId: newId() }, { runId: 'no id' }]) {
        expect(await asked(path, { ...byRun(run), ...wrong })).toBe('NOT_FOUND');
      }
    }
    expect(await asked('skipped', { ...byRun(run), cursor: 'x' })).toBe(
      'VALIDATION cursor:invalid_cursor',
    );
  });

  it('names no field that was hidden after the load, and no sum of records they cannot read', async () => {
    const before = await report(d, run);
    expect(before).toMatchObject({ id: run.runId, kind: 'load', state: 'done', errorCode: null });
    expect(before.counts.totals).toEqual([total(1250, 1250)]);
    expect(before.counts.noHome).toEqual({ objects: [], columns: [], options: [] });

    await d.publish('me', { person: { ...ALL, fields: { x_salary: 'hidden' } } });
    const hidden = await report(d, run);
    expect(hidden.counts.totals).toEqual([]);
    for (const gone of ['x_salary', '1250']) expect(JSON.stringify(hidden)).not.toContain(gone);
    expect(hidden.counts.objects.people).toMatchObject({ rows: 2, updated: 1, skipped: 1 });

    await d.publish('me', { person: { ...ALL, read: OWN } });
    expect((await report(d, run)).counts.totals, 'a record is not theirs').toEqual([
      total(1250, null),
    ]);
    await d.publish('me', {});
    expect(await report(d, run)).toEqual(before);
  });

  it('has no skipped rows of a run that is no load, or once a later run took the rows', async () => {
    const { projectId } = run;
    const preview = await d.previewed('me', run);
    expect(await asked('skipped', { projectId, runId: preview })).toBe('CONFLICT rows_gone');
    expect(await asked('skipped', byRun(run))).toBe('CONFLICT rows_gone');
    expect(await asked('get', byRun(run)), 'the counts stay').toBe('answered');
  });
});
