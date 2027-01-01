// What the independent review of the load found (TIMPSS12a; its points stand in
// docs/design/part-40-core.md section 6), each with the way it was shown. From outside, as the attack cases
// of `../isolation/intake-cases/`, whose workspace (`openDesk`) these tests use: procedures, events, jobs
// and rows; a load is stopped by taking its events out of the queue.
import type { ConfigDoc } from '@erp/config';
import { commitVersion, loadConfigInput, resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { isAsSeen, roomFor } from '../../src/intake/room.ts';
import type { RunView } from '../../src/intake/store.ts';
import { runImport } from '../../src/jobs/records-import.ts';
import { IMPORT_MAX_BYTES } from '../../src/procedures/csv-import.ts';
import { testApp } from '../../src/testing.ts';
import { contextOf } from '../files/jobs-support.ts';
import {
  ALL,
  COLUMNS,
  type Desk,
  holdJobs,
  LONG_MS,
  OWN,
  openDesk,
  type Project,
  planned,
  type Storage,
  type Tables,
  useJobs,
  type Who,
} from '../isolation/intake-cases/preview.ts';
import { okOf, sendEvent } from '../isolation/intake-cases/support.ts';
import { inChange } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
/** Called once a load has worked out whether there is room, before it commits. */
const hooks = vi.hoisted(() => ({ afterRoom: null as null | (() => Promise<void>) }));
vi.mock('../../src/intake/room.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/intake/room.ts')>();
  const roomFor: typeof real.roomFor = async (...given) => {
    const room = await real.roomFor(...given);
    await hooks.afterRoom?.();
    return room;
  };
  return { ...real, roomFor };
});
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});
useJobs();

type Load = Project & { runId: string };

async function desk(storage: Storage = 'json'): Promise<Desk> {
  const app = testApp();
  const d = await openDesk(() => ({ app }), undefined, storage);
  for (const feature of ['intake.core', 'records.csv', 'notifications.inbox']) {
    await grantTenantFeature(d.tenantId, feature);
  }
  return d;
}
async function startLoad(d: Desk, who: Who, project: Project, updates: string[] = []) {
  const previewRunId = await d.previewed(who, project);
  return { ...project, runId: await d.startLoad(who, project, previewRunId, { updates }) };
}
const importsOf = (d: Desk) =>
  d.sql<{ id: string; status: string; mode: string }>(
    `select id::text as id, status, mode from tenant.imports
      where tenant_id = $1::uuid order by created_at, id`,
    [d.tenantId],
  );
/** Runs the jobs until the load has handed its batch number `n` over, which waits then; its import. */
async function handedOver(d: Desk, n: number): Promise<string> {
  await d.until(`batch ${n} is handed over`, async () => (await importsOf(d)).length === n);
  await holdJobs(d);
  const made = (await importsOf(d))[n - 1];
  expect(made?.status).toBe('queued');
  return String(made?.id);
}
/** T06C's own job writes the whole import; nobody settles it yet. */
async function write(d: Desk, importId: string): Promise<void> {
  const job = () => runImport(contextOf('records.import', d.db, { importId }));
  for (let n = 0; await job(); n += 1) expect(n, 'the import does not end').toBeLessThan(20);
  await holdJobs(d);
}
/** The load goes on by itself from where it stands, to its end. */
async function goOn(d: Desk, { runId }: Load): Promise<void> {
  await sendEvent(d.tenantId, 'job.intake.load', { runId });
  await d.runJobs();
}
/** Gives `me` these rights from now on, in this process too. */
async function rights(d: Desk, rules: Parameters<Desk['publish']>[1]): Promise<void> {
  await d.publish('me', rules);
  resetLoaderCaches();
}
/** The load goes on until it hands its next batch over, if batch `n` was not the last. */
async function goOnOnce(d: Desk, { runId }: Load, n: number): Promise<void> {
  await sendEvent(d.tenantId, 'job.intake.load', { runId });
  if (n === 1) await d.until('the next batch', async () => (await importsOf(d)).length === 2);
}
const reportOf = async (d: Desk, who: Who, { projectId, runId }: Load) =>
  okOf<RunView>(await d.call(who, 'intake.report.get', { projectId, runId }), 'intake.report.get');
/** What a new preview of the same file says of the rows of `object`, in their order. */
async function nextPreview(d: Desk, project: Project, object: string) {
  await d.previewed('me', project);
  return d.sql<{ outcome: string; reason: string | null }>(
    `select r.outcome, r.reason from tenant.intake_rows r
       join tenant.intake_objects o on o.tenant_id = r.tenant_id and o.project_id = r.project_id
        and o.object_no = r.object_no
      where r.tenant_id = $1::uuid and r.project_id = $2::uuid and o.object_key = $3
      order by r.row_no`,
    [d.tenantId, project.projectId, object],
  );
}
const READ_ONLY = { person: { ...ALL, fields: { x_note: 'readonly' } } } as const;
const person = (note: string, firm = ''): Tables => ({
  firms: [['1', 'Firm one', '']],
  people: [['1', 'Ann', note, '', firm, '']],
});

describe('a link says of a record only what the record holds', () => {
  it('a field that is read-only only while the rows are written: told, and written by the next import', async () => {
    const d = await desk();
    const load = await startLoad(d, 'me', await d.project('me', person('From the file')));
    const importId = await handedOver(d, 2);
    await rights(d, READ_ONLY);
    await write(d, importId);
    await rights(d, {});
    await goOn(d, load);

    expect((await d.records('person')).map(({ values }) => values)).toEqual([{ x_name: 'Ann' }]);
    const report = await reportOf(d, 'me', load);
    expect(report).toMatchObject({ state: 'done', errorCode: null });
    expect(report.counts.objects.people).toMatchObject({
      ...{ created: 1, skipped: 0, issues: { field_not_writable: 1 } },
    });

    // The same file again is no longer taken for what the record holds.
    expect(await nextPreview(d, load, 'people')).toEqual([{ outcome: 'update', reason: null }]);
    const again = await startLoad(d, 'me', load, ['people']);
    await d.runJobs();
    expect((await reportOf(d, 'me', again)).counts.objects.people).toMatchObject({
      ...{ updated: 1, issues: {} },
    });
    expect((await d.records('person')).map(({ values }) => values)).toEqual([
      { x_name: 'Ann', x_note: 'From the file' },
    ]);
    expect(await nextPreview(d, load, 'people')).toEqual([{ outcome: 'unchanged', reason: null }]);
  }, 120_000);

  it.each(['New note', ''])(
    'the same for an update that keeps the old value: to "%s"',
    async (note) => {
      const d = await desk();
      const project = await d.project('me', person(note));
      const id = await d.create('me', 'person', { x_name: 'Ann', x_note: 'Old note' });
      await d.link(project, 'people', '1', 'person', id);
      const load = await startLoad(d, 'me', project, ['people']);
      const importId = await handedOver(d, 2);
      await rights(d, READ_ONLY);
      await write(d, importId);
      await rights(d, {});
      await goOn(d, load);

      expect((await d.records('person')).map(({ values }) => values.x_note)).toEqual(['Old note']);
      expect((await reportOf(d, 'me', load)).counts.objects.people).toMatchObject({
        ...{ updated: 1, issues: { field_not_writable: 1 } },
      });
      expect(await nextPreview(d, load, 'people')).toMatchObject([{ outcome: 'update' }]);
    },
    LONG_MS,
  );

  it('a reference that could not be read when the row was handed over, and can when it is settled', async () => {
    const d = await desk();
    const firm = await d.create('boss', 'firm', { x_name: 'Of the boss' });
    const project = await d.project('me', person('', '9'));
    await d.link(project, 'firms', '9', 'firm', firm);
    await rights(d, { firm: { ...ALL, read: OWN } });
    const load = await startLoad(d, 'me', project);
    const importId = await handedOver(d, 2);
    await write(d, importId);
    await rights(d, {});
    await goOn(d, load);

    expect((await d.records('person')).map(({ values }) => values)).toEqual([{ x_name: 'Ann' }]);
    // The hand-over has told it, by its own code and once.
    expect((await reportOf(d, 'me', load)).counts.objects.people).toMatchObject({
      ...{ created: 1, issues: { reference_gone: 1 } },
    });
    expect(await nextPreview(d, load, 'people')).toMatchObject([{ outcome: 'update' }]);
  }, 120_000);

  it('a record somebody changed before it was settled is judged as the import left it', async () => {
    const d = await desk();
    const edit = async (of: Desk) => {
      const [row] = await of.records('person');
      const answer = await of.call('boss', 'records.update', {
        ...{ typeId: of.ids.types.person, id: row?.id, expectedVersion: row?.version },
        values: { [of.ids.fields.person.x_note as string]: 'Of the boss' },
      });
      okOf(answer, 'records.update');
    };
    const load = await startLoad(d, 'me', await d.project('me', person('From the file')));
    await write(d, await handedOver(d, 2));
    await edit(d);
    await goOn(d, load);
    expect((await reportOf(d, 'me', load)).counts.objects.people).toMatchObject({ issues: {} });
    // All of the row was written: the file says nothing new, and the edit stays.
    expect(await nextPreview(d, load, 'people')).toMatchObject([{ outcome: 'unchanged' }]);

    const other = await desk();
    const lost = await startLoad(other, 'me', await other.project('me', person('From the file')));
    const importId = await handedOver(other, 2);
    await rights(other, READ_ONLY);
    await write(other, importId);
    await rights(other, {});
    await edit(other);
    await goOn(other, lost);
    // What stands there now says nothing of it: the version the import made had no note.
    expect((await reportOf(other, 'me', lost)).counts.objects.people).toMatchObject({
      issues: { field_not_writable: 1 },
    });
  }, 120_000);

  /** A field of the firms that points at firms, and the plan of a project that fills it. */
  async function withParents(d: Desk) {
    const parent = newId();
    const { doc } = await loadConfigInput(d.tenantId);
    const base = structuredClone(doc) as ConfigDoc;
    const { firm } = d.ids.types;
    base.objects.push({
      ...{ id: parent, kind: 'field', key: 'x_parent', rev: 1 },
      body: {
        ...{ typeId: firm, name: { en: 'Parent' }, order: 90, type: 'reference' },
        targetTypeId: firm,
      },
    } as unknown as ConfigDoc['objects'][number]);
    /** The role of `me`, for whom these fields of a firm are read-only from now on. */
    const lock = async (fields: string[]) => {
      const { version } = await loadConfigInput(d.tenantId);
      const next = structuredClone(base);
      for (const object of next.objects) {
        if (object.kind !== 'role' || object.key !== 'x_me') continue;
        const { rules } = object.body as unknown as { rules: Record<string, unknown> };
        rules[firm] = { ...ALL, fields: Object.fromEntries(fields.map((id) => [id, 'readonly'])) };
      }
      const actor = { userId: null, staffId: null, requestId: 'review-load' };
      await commitVersion(d.db, actor, {
        ...{ source: 'upgrade', expectedVersion: version, pins: [], doc: next },
      });
      resetLoaderCaches();
    };
    await lock([]);
    const made = await d.project('me', {
      firms: [
        ['1', 'Firm one', '2'],
        ['2', 'Firm two', ''],
      ],
    });
    const plan = {
      version: 1,
      objects: [
        {
          ...{ source: 'firms', target: { typeKey: 'x_firm' }, sourceId: 'Id' },
          match: { by: 'link' },
          fields: [
            planned('x_name', 'Name'),
            planned('x_parent', 'Code', { kind: 'reference', object: 'firms', by: 'sourceId' }),
          ],
        },
      ],
    };
    const { projectId, planVersion: expectedVersion } = made;
    const saved = await d.call('me', 'intake.plan.save', { projectId, expectedVersion, plan });
    const { planVersion } = okOf<{ planVersion: number }>(saved, 'intake.plan.save');
    return { project: { projectId, planVersion }, parent, lock };
  }

  it.each([
    ['x_name', 1, ['update', 'update']],
    ['x_parent', 2, ['update', 'unchanged']],
  ] as const)(
    'of a table that points at itself: %s is read-only while pass %i is written',
    async (key, pass, next) => {
      const d = await desk();
      const { project, parent, lock } = await withParents(d);
      const load = await startLoad(d, 'me', project);
      for (const n of [1, 2]) {
        const importId = await handedOver(d, n);
        if (n === pass) await lock([key === 'x_parent' ? parent : String(d.ids.fields.firm[key])]);
        await write(d, importId);
        await lock([]);
        await goOnOnce(d, load, n);
      }
      await goOn(d, load);
      const { state, counts } = await reportOf(d, 'me', load);
      expect(state).toBe('done');
      expect(counts.objects.firms).toMatchObject({
        ...{ created: 2, issues: { field_not_writable: key === 'x_name' ? 2 : 1 } },
      });
      expect((await nextPreview(d, project, 'firms')).map(({ outcome }) => outcome)).toEqual(next);
    },
    LONG_MS,
  );

  it('an edit between the two passes of a table that points at itself is no value left out', async () => {
    const d = await desk();
    const { project, parent } = await withParents(d);
    const load = await startLoad(d, 'me', project);
    await write(d, await handedOver(d, 1));
    await goOnOnce(d, load, 1);
    await holdJobs(d);
    const { types, fields } = d.ids;
    const [row] = await d.records('firm');
    const answer = await d.call('boss', 'records.update', {
      ...{ typeId: types.firm, id: row?.id, expectedVersion: row?.version },
      values: { [fields.firm.x_name as string]: 'Firm one of the boss' },
    });
    okOf(answer, 'records.update');
    await write(d, await handedOver(d, 2));
    await goOn(d, load);

    const firms = await d.records('firm');
    expect(firms.map(({ values }) => values)).toEqual([
      { x_name: 'Firm one of the boss', [parent]: firms[1]?.id },
      { x_name: 'Firm two' },
    ]);
    expect((await reportOf(d, 'me', load)).counts.objects.firms).toMatchObject({
      ...{ created: 2, issues: { changed_during: 1 } },
    });
    // All of the row was written, each pass its part: the file says nothing new, and the edit stays.
    expect(await nextPreview(d, project, 'firms')).toMatchObject([
      { outcome: 'unchanged' },
      { outcome: 'unchanged' },
    ]);
  }, 120_000);
});

/** A field of a type, its transform, its cells, and the column of the typed table that takes it. */
type Sample = [key: string, body: object, transform: object, cells: string[], column?: string];
function samples(mail: string): Sample[] {
  const [a, b] = [newId(), newId()];
  const options = [a, b].map((id, i) => ({ id, label: { en: `Option ${i}` } }));
  const map = { a: { optionId: a }, b: { optionId: b } };
  const number = { kind: 'number', decimal: '.' };
  const date = { kind: 'date', format: 'yyyy-MM-dd' };
  const at = { kind: 'dateTime', format: 'yyyy-MM-dd HH:mm', zone: 'Europe/Stockholm' };
  const boolean = { kind: 'boolean', trueValues: ['y'], falseValues: ['n'] };
  const tags = { kind: 'multiChoice', separator: ';', map, other: 'empty' };
  return [
    ['x_long', { type: 'longText' }, { kind: 'text' }, [' a\r\nb ', '=1+1', 'a\u0301']],
    ['x_size', { type: 'number' }, number, ['1.50', '0.0000001', '-0'], 'c_numeric'],
    ['x_size_2', { type: 'number' }, number, ['12345678901.25', '', '-3']],
    ['x_day', { type: 'date' }, date, ['2024-02-29', '1999-12-31', ''], 'c_date'],
    ['x_day_2', { type: 'date' }, date, ['2024-02-29', '', '1999-12-31']],
    [
      'x_at',
      { type: 'dateTime' },
      at,
      ['2024-02-29 10:30', '1970-01-01 00:00', ''],
      'c_timestamptz',
    ],
    ['x_at_2', { type: 'dateTime' }, at, ['2024-07-01 00:00', '', '1970-01-01 00:00']],
    ['x_yes', { type: 'boolean' }, boolean, ['y', 'n', ''], 'c_boolean'],
    ['x_yes_2', { type: 'boolean' }, boolean, ['y', 'n', '']],
    [
      'x_pick',
      { type: 'choice', options },
      { kind: 'choice', map, other: 'empty' },
      ['a', 'b', ''],
    ],
    ['x_tags', { type: 'multiChoice', options }, tags, ['a;b', 'b;a', 'a;a'], 'c_jsonb'],
    ['x_tags_2', { type: 'multiChoice', options }, tags, ['b;a', 'a;a', '']],
    ['x_mail', { type: 'email' }, { kind: 'email' }, ['Ann.B@Example.TEST', 'a@example.test', '']],
    [
      'x_tel',
      { type: 'phone' },
      { kind: 'phone', defaultCountry: 'SE' },
      ['070-123 45 67', '', ''],
    ],
    ['x_web', { type: 'url' }, { kind: 'url' }, ['https://Example.test', '', 'http://a.test/?q=1']],
    ['x_user', { type: 'user' }, { kind: 'user', by: 'email' }, [mail, mail, ''], 'c_uuid'],
    ['x_user_2', { type: 'user' }, { kind: 'user', by: 'email' }, [mail, '', mail]],
    ['x_level', { type: 'number', defaultValue: { formula: '7' } }, number, ['', '7', '8']],
  ];
}

describe('a record that holds its row', () => {
  it.each(['json', 'table'] as const)(
    'is known by every type of field on %s storage: nothing is told, the same file is unchanged',
    async (storage) => {
      const d = await desk(storage);
      const fields = samples(`me.${d.host.split('.')[0]}@example.test`);
      const { version, doc: now } = await loadConfigInput(d.tenantId);
      const doc = structuredClone(now) as ConfigDoc;
      for (const [i, [key, body, , , column]] of fields.entries()) {
        doc.objects.push({
          ...{ id: newId(), kind: 'field', key, rev: 1 },
          body: {
            ...{ typeId: d.ids.types.person, name: { en: key }, order: 100 + i, ...body },
            ...(storage === 'table' && column && { column }),
          },
        } as unknown as ConfigDoc['objects'][number]);
      }
      const actor = { userId: null, staffId: null, requestId: 'review-load' };
      const more = { source: 'upgrade', expectedVersion: version, pins: [] } as const;
      await commitVersion(d.db, actor, { ...more, doc });
      resetLoaderCaches();

      const columns = COLUMNS.people as string[];
      COLUMNS.people = [...columns, ...fields.map(([key]) => key)];
      let project: Project;
      try {
        project = await d.project('me', {
          firms: [['1', 'Firm one', '']],
          people: [0, 1, 2].map((n) => [
            ...[`${n}`, `Person  ${n}`, ' note ', '12.50', '1', ''],
            ...fields.map(([, , , cells]) => cells[n] as string),
          ]),
        });
      } finally {
        COLUMNS.people = columns;
      }
      const { projectId, planVersion: expectedVersion } = project;
      const { plan } = okOf<{
        plan: { version: 1; objects: { source: string; fields: object[] }[] };
      }>(await d.call('me', 'intake.plan.get', { projectId }), 'intake.plan.get');
      for (const object of plan.objects) {
        if (object.source !== 'people') continue;
        object.fields.push(...fields.map(([key, , transform]) => planned(key, key, transform)));
      }
      const saved = await d.call('me', 'intake.plan.save', { projectId, expectedVersion, plan });
      const { planVersion } = okOf<{ planVersion: number }>(saved, 'intake.plan.save');

      const load = await startLoad(d, 'me', { projectId, planVersion });
      await d.runJobs();
      expect((await reportOf(d, 'me', load)).counts.objects.people).toMatchObject({
        ...{ created: 3, issues: {} },
      });
      const unchanged = { outcome: 'unchanged', reason: null };
      expect(await nextPreview(d, { projectId, planVersion }, 'people')).toEqual([
        ...[unchanged, unchanged, unchanged],
      ]);
    },
    LONG_MS,
  );
});

describe('a record that goes between the hand-over and the write', () => {
  it('is not made a second time by the update that was meant for it', async () => {
    const d = await desk();
    const project = await d.project('me', person('New note'));
    const id = await d.create('me', 'person', { x_name: 'Ann', x_note: 'Old note' });
    await d.link(project, 'people', '1', 'person', id);
    const load = await startLoad(d, 'me', project, ['people']);
    const importId = await handedOver(d, 2);
    await d.remove('boss', 'person', id);
    await write(d, importId);
    await goOn(d, load);
    expect(await d.records('person')).toEqual([]);
    expect((await reportOf(d, 'me', load)).counts.objects.people).toMatchObject({
      ...{ created: 0, updated: 0, skipped: 1, reasons: { id_taken: 1 } },
    });
  }, 120_000);
});

describe('a batch', () => {
  it('is no larger than a file an import takes, its ids and separators counted', async () => {
    const d = await desk();
    const rows = Array.from({ length: 1000 }, (_, i) => [`${i + 1}`, `Firm ${i}`, '']);
    const project = await d.project('me', { firms: rows, people: [] });
    const previewRunId = await d.previewed('me', project);
    // The cells alone stay just under the limit; whether a name may be so long is not the question.
    await d.sql(
      `update tenant.intake_rows set cells = jsonb_build_array(cells->>0, repeat('x', $3::int))
        where tenant_id = $1::uuid and project_id = $2::uuid`,
      [d.tenantId, project.projectId, Math.floor(IMPORT_MAX_BYTES / 1000) - 1],
    );
    await d.startLoad('me', project, previewRunId);
    const importId = await handedOver(d, 1);
    const [batch] = await d.sql<{ rows: number; bytes: number }>(
      `select count(*)::int as rows,
              sum((select sum(octet_length(cell) + 1) from jsonb_array_elements_text(l->'cells') cell))::int
                as bytes
         from tenant.import_chunks c cross join lateral jsonb_array_elements(c.lines) l
        where c.tenant_id = $1::uuid and c.import_id = $2::uuid`,
      [d.tenantId, importId],
    );
    expect(batch?.rows).toBeGreaterThan(900);
    expect(batch?.bytes).toBeLessThanOrEqual(IMPORT_MAX_BYTES);
  }, 120_000);
});

describe('the quota of records', () => {
  /** A workspace that may hold `limit` records; without `enforce` that is only observed. */
  async function limited(limit: number, enforce = 1): Promise<Desk> {
    const d = await desk();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
         on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
        [d.tenantId, JSON.stringify({ 'records.count': limit, 'limits.enforce': enforce })],
      ),
    );
    return d;
  }
  const firms = (...names: string[]): Tables => ({
    firms: names.map((name, i) => [`${i + 1}`, name, '']),
    people: [],
  });
  const held = async (d: Desk) =>
    (await d.records('firm')).length + (await d.records('person')).length;
  const toldOf = (d: Desk, { runId }: Load) =>
    d.sql(
      `select kind, user_id::text as who from tenant.notifications
        where tenant_id = $1::uuid and subject->>'runId' = $2`,
      [d.tenantId, runId],
    );

  it('holds for several loads that start at one moment: the last one ends, and says why', async () => {
    const d = await limited(5);
    const people: Who[] = ['me', 'me', 'other'];
    const ready: [Who, Project, string][] = [];
    for (const [i, who] of people.entries()) {
      const project = await d.project(who, firms(`Firm ${i} a`, `Firm ${i} b`));
      ready.push([who, project, await d.previewed(who, project)]);
    }
    // Each of them alone would fit.
    const loads = await Promise.all(
      ready.map(async ([who, project, preview]) => ({
        ...project,
        runId: await d.startLoad(who, project, preview),
      })),
    );
    await d.runJobs();
    expect(await held(d)).toBe(4);
    const reports = [];
    for (const [i, load] of loads.entries())
      reports.push(await reportOf(d, people[i] as Who, load));
    expect(reports.map(({ state }) => state).sort()).toEqual(['done', 'done', 'failed']);
    const last = reports.findIndex(({ state }) => state === 'failed');
    expect(reports[last]).toMatchObject({
      errorCode: 'quota_exceeded',
      counts: { objects: { firms: { rows: 2, created: 0, skipped: 2 } } },
    });
    expect(await toldOf(d, loads[last] as Load)).toEqual([
      { kind: 'intake.failed', who: d.users[people[last] as Who] },
    ]);
  }, 120_000);

  it('holds beside records others make: the rows written before stay, with their links', async () => {
    const d = await limited(5);
    const load = await startLoad(
      d,
      'me',
      await d.project('me', {
        firms: [
          ['1', 'Firm one', ''],
          ['2', 'Firm two', ''],
        ],
        people: [
          ['1', 'Ann', '', '', '1', ''],
          ['2', 'Bo', '', '', '2', ''],
        ],
      }),
    );
    for (const name of ['Other one', 'Other two']) await d.create('boss', 'firm', { x_name: name });
    await d.runJobs();
    expect(await held(d)).toBe(4);
    expect(await reportOf(d, 'me', load)).toMatchObject({
      ...{ state: 'failed', errorCode: 'quota_exceeded' },
      counts: {
        objects: {
          firms: { created: 2, skipped: 0 },
          people: { created: 0, skipped: 2, reasons: { not_reached: 2 } },
        },
      },
    });
    const links = await d.sql(
      `select source_key as key from tenant.intake_links
        where tenant_id = $1::uuid and project_id = $2::uuid order by 1`,
      [d.tenantId, load.projectId],
    );
    expect(links).toEqual([{ key: 'i:1' }, { key: 'i:2' }]);
  }, 120_000);

  it('counts what an import that waits will still write', async () => {
    const d = await limited(5);
    const load = await startLoad(d, 'me', await d.project('me', firms('Firm one', 'Firm two')));
    okOf(
      await d.call('other', 'records.importStart', {
        ...{ typeId: d.ids.types.firm, mode: 'create' },
        csv: 'x_name\r\nA\r\nB\r\nC\r\nD\r\n',
      }),
      'records.importStart',
    );
    await d.runJobs();
    expect(await held(d)).toBe(4);
    expect(await reportOf(d, 'me', load)).toMatchObject({ errorCode: 'quota_exceeded' });
  }, 120_000);

  it('is counted anew when another import comes between the count and the commit of a batch', async () => {
    const d = await limited(5);
    const load = await startLoad(d, 'me', await d.project('me', firms('Firm one', 'Firm two')));
    let counted = 0;
    hooks.afterRoom = async () => {
      counted += 1;
      if (counted > 1) return;
      const given = {
        typeId: d.ids.types.firm,
        mode: 'create',
        csv: 'x_name\r\nA\r\nB\r\nC\r\nD\r\n',
      };
      okOf(await d.call('other', 'records.importStart', given), 'records.importStart');
    };
    try {
      await d.runJobs();
    } finally {
      hooks.afterRoom = null;
    }
    expect(counted).toBe(2);
    expect(await held(d)).toBe(4);
    expect(await reportOf(d, 'me', load)).toMatchObject({
      ...{ state: 'failed', errorCode: 'quota_exceeded' },
    });
  }, 120_000);

  it('does not stand for a batch once another import came after the count', async () => {
    const d = await limited(5);
    const ctx = { db: d.db, tenantId: d.tenantId };
    const { isEnough, imports } = await roomFor(ctx, 5);
    expect([isEnough, (await roomFor(ctx, 6)).isEnough]).toEqual([true, false]);
    const isStill = () => inChange(d, (tx) => isAsSeen(tx, imports));
    expect(await isStill()).toBe(true);
    await startLoad(d, 'me', await d.project('me', firms('Firm one')));
    await handedOver(d, 1);
    expect(await isStill()).toBe(false);
    expect((await roomFor(ctx, 5)).isEnough).toBe(false);
    expect((await roomFor(ctx, 4)).isEnough).toBe(true);
  }, 120_000);

  it('ends nothing where limits are only observed', async () => {
    const d = await limited(1, 0);
    const load = await startLoad(d, 'me', await d.project('me', firms('Firm one', 'Firm two')));
    await d.runJobs();
    expect(await reportOf(d, 'me', load)).toMatchObject({ state: 'done', errorCode: null });
  }, 120_000);
});
