// What the independent review of the load found (TIMPSS12a; its points stand in
// docs/design/part-40-core.md section 6), each with the way it was shown. From outside, as the attack cases
// of `../isolation/intake-cases/`, whose workspace (`openDesk`) these tests use: procedures, events, jobs
// and rows; a load is stopped by taking its events out of the queue.
import type { ConfigDoc } from '@erp/config';
import { commitVersion, loadConfigInput, resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { closeConnections, grantTenantFeature, withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { ROOM_WAIT_SECONDS, ROOM_WAITS_MAX } from '../../src/intake/load.ts';
import { isAsSeen, roomFor } from '../../src/intake/room.ts';
import { LOAD_JOB, type RunView } from '../../src/intake/store.ts';
import { runIntakeLoad } from '../../src/jobs/intake-load.ts';
import { runIntakeSweep } from '../../src/jobs/intake-sweep.ts';
import { runImport } from '../../src/jobs/records-import.ts';
import { IMPORT_MAX_BYTES } from '../../src/procedures/csv-import.ts';
import { testApp } from '../../src/testing.ts';
import { measureTenantUsage } from '../../src/usage-sweep.ts';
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
import { offerOf, putOn } from '../offers/support.ts';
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

  /** One more field of a type, and `lock`, which makes fields of that type read-only. */
  async function withField(d: Desk, type: 'firm' | 'person', key: string, body: object) {
    const id = newId();
    const { doc } = await loadConfigInput(d.tenantId);
    const base = structuredClone(doc) as ConfigDoc;
    const typeId = d.ids.types[type];
    base.objects.push({
      ...{ id, kind: 'field', key, rev: 1 },
      body: { ...{ typeId, name: { en: key }, order: 90 }, ...body },
    } as unknown as ConfigDoc['objects'][number]);
    /** The role of `me`, for whom these fields of the type are read-only from now on. */
    const lock = async (fields: string[]) => {
      const { version } = await loadConfigInput(d.tenantId);
      const next = structuredClone(base);
      for (const object of next.objects) {
        if (object.kind !== 'role' || object.key !== 'x_me') continue;
        const { rules } = object.body as unknown as { rules: Record<string, unknown> };
        const locked = Object.fromEntries(fields.map((field) => [field, 'readonly']));
        rules[typeId] = { ...ALL, fields: locked };
      }
      const actor = { userId: null, staffId: null, requestId: 'review-load' };
      await commitVersion(d.db, actor, {
        ...{ source: 'upgrade', expectedVersion: version, pins: [], doc: next },
      });
      resetLoaderCaches();
    };
    await lock([]);
    return { id, lock };
  }

  /** A field of the firms that points at firms, and the plan of a project that fills it. */
  async function withParents(d: Desk) {
    const body = { type: 'reference', targetTypeId: d.ids.types.firm };
    const { id: parent, lock } = await withField(d, 'firm', 'x_parent', body);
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

  it('a field with a default that is read-only only while a new record is written: told all the same', async () => {
    const d = await desk();
    const body = { type: 'number', defaultValue: { formula: '7' } };
    const { id: level, lock } = await withField(d, 'person', 'x_level', body);
    const sheets: Tables = {
      firms: [['1', 'Firm one', '']],
      people: [
        ['1', 'Ann', '3', '', '', ''],
        ['2', 'Bo', '', '', '', ''],
      ],
    };
    const { projectId, planVersion: expectedVersion } = await d.project('me', sheets);
    const number = { kind: 'number', decimal: '.' };
    const people = { source: 'people', target: { typeKey: 'x_person' }, sourceId: 'Id' };
    const fields = [planned('x_name', 'Name'), planned('x_level', 'Note', number)];
    const plan = { version: 1, objects: [{ ...people, match: { by: 'link' }, fields }] };
    const saved = await d.call('me', 'intake.plan.save', { projectId, expectedVersion, plan });
    const { planVersion } = okOf<{ planVersion: number }>(saved, 'intake.plan.save');
    const previewRunId = await d.previewed('me', { projectId, planVersion });
    const runId = await d.startLoad('me', { projectId, planVersion }, previewRunId, {
      ...{ unusedTables: ['firms'] },
      unusedColumns: ['Pay', 'Firm', 'Payer'].map((column) => ({ object: 'people', column })),
    });
    const load = { projectId, planVersion, runId };
    // Rows with other columns are another batch: the empty cell stays out of it.
    for (const n of [1, 2]) {
      const importId = await handedOver(d, n);
      await lock([level]);
      await write(d, importId);
      await lock([]);
      await goOnOnce(d, load, n);
    }
    await goOn(d, load);

    const ofLevel = (await d.records('person')).map(({ values }) => values[level]);
    expect(ofLevel).toEqual([7, 7]);
    // The empty cell asked for the default: of that row nothing was left out.
    expect((await reportOf(d, 'me', load)).counts.objects.people).toMatchObject({
      ...{ created: 2, issues: { field_not_writable: 1 } },
    });
    expect((await nextPreview(d, load, 'people')).map(({ outcome }) => outcome)).toEqual([
      ...['update', 'unchanged'],
    ]);
  }, 120_000);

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
  async function limited(limit: number, enforce = 1, more = {}): Promise<Desk> {
    const d = await desk();
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_overrides (tenant_id, limits) values ($1, $2::jsonb)
         on conflict (tenant_id) do update set limits = platform.tenant_overrides.limits || $2::jsonb`,
        [
          d.tenantId,
          JSON.stringify({ 'records.count': limit, 'limits.enforce': enforce, ...more }),
        ],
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

  /** The time is there for which the one load that waits has queued its event. */
  async function wakeWaiting(d: Desk): Promise<void> {
    const waits = await withConn('dispatch', 'tenant', (c) =>
      c.query<{ id: string }>(
        `delete from jobs.due where tenant_id = $1::uuid and topic = $2 and run_at > now()
          returning outbox_id::text as id`,
        [d.tenantId, `job.${LOAD_JOB}`],
      ),
    );
    expect(waits).toHaveLength(1);
    const [event] = await d.sql<{ payload: { runId: string; wait: number } }>(
      'select payload from tenant.outbox where tenant_id = $1::uuid and id = $2::uuid',
      [d.tenantId, waits[0]?.id],
    );
    expect(event?.payload).toEqual({ runId: expect.any(String), wait: expect.any(Number) });
    await sendEvent(d.tenantId, `job.${LOAD_JOB}`, event?.payload ?? {});
    await d.runJobs();
  }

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
    await wakeWaiting(d);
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
    await wakeWaiting(d);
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
    await wakeWaiting(d);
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

  it('holds for a batch where only an offer makes amounts hold', async () => {
    const only = { 'limits.enforce_quotas': 1 };
    const d = await limited(5, 0, only);
    const ctx = { db: d.db, tenantId: d.tenantId };
    expect([(await roomFor(ctx, 5)).isFull, (await roomFor(ctx, 6)).isFull]).toEqual([false, true]);
    const watched = await limited(5, 0);
    const seen = { db: watched.db, tenantId: watched.tenantId };
    expect((await roomFor(seen, 6)).isFull).toBe(false);
  }, 120_000);

  it('is shown by the preview as the start judges it, before the records are measured', async () => {
    const d = await limited(5);
    for (const name of ['One', 'Two']) await d.create('boss', 'firm', { x_name: name });
    const project = await d.project('me', firms('Firm one'));
    await d.previewed('me', project);
    const shown = okOf<{ quota: unknown }>(
      await d.call('me', 'intake.preview.get', { projectId: project.projectId }),
      'intake.preview.get',
    );
    expect(shown.quota).toEqual({ create: 1, used: 2, limit: 5 });
  }, 120_000);

  it('a company whose offer names kinds of record loads those and no other', async () => {
    const d = await desk();
    // Its plan takes firms and people.
    const project = await d.project('me', firms('Firm one'));
    const preview = await d.previewed('me', project);
    await putOn(d.tenantId, await offerOf({ kinds: ['x_firm'] }));
    const start = () => d.startLoad('me', project, preview);
    await expect(start()).rejects.toThrow(/"path":"objects\.1\.target\.typeKey"/);
    await putOn(d.tenantId, await offerOf({ kinds: ['x_firm', 'x_person'] }));
    const runId = await start();
    // The kinds may change before the job comes: the batch goes by those of then.
    await putOn(d.tenantId, await offerOf({ kinds: ['x_person'] }));
    await d.runJobs();
    expect(await d.run(runId)).toMatchObject({ state: 'failed', error: 'plan_refused' });
    expect(await d.records('firm')).toEqual([]);
  }, 120_000);

  // ---------- rows that wait ----------

  /** An import of somebody else's that waits: nothing runs it until a test does. */
  async function waitingImport(d: Desk, rows: string[], mode = 'create'): Promise<string> {
    const csv = `x_name\r\n${rows.join('\r\n')}\r\n`;
    const given = { typeId: d.ids.types.firm, mode, csv };
    const answer = await d.call('other', 'records.importStart', given);
    await holdJobs(d);
    return okOf<{ importId: string }>(answer, 'records.importStart').importId;
  }
  /** Four rows the store refuses: a name may have 500 characters. */
  const REFUSED = [1, 2, 3, 4].map((n) => `${'long '.repeat(120)}${n}`);
  const FOUR = ['A', 'B', 'C', 'D'];
  /** One turn of the load at the time `now`, as its job takes it; by the event that ends wait `wait`. */
  const turnAt = (d: Desk, { runId }: Load, now = Date.now(), wait?: number) =>
    runIntakeLoad(contextOf(LOAD_JOB, d.db, wait === undefined ? { runId } : { runId, wait }), {
      clock: () => now,
    });
  const WAIT_MS = ROOM_WAIT_SECONDS * 1000;
  const waitedOf = async (d: Desk, { runId }: Load) => {
    const [run] = await d.sql<{ times: number | null; state: string; asked: boolean }>(
      `select (cursor->'waited'->>'times')::int as times, state, asked_at is not null as asked
         from tenant.intake_runs where tenant_id = $1::uuid and id = $2::uuid`,
      [d.tenantId, runId],
    );
    return run;
  };
  /** When the events of loads that are queued are due, in milliseconds. */
  const dueOf = (d: Desk) =>
    withConn('dispatch', 'tenant', async (c) => {
      const rows = await c.query<{ at: Date }>(
        'select run_at as at from jobs.due where tenant_id = $1::uuid and topic = $2',
        [d.tenantId, `job.${LOAD_JOB}`],
      );
      return rows.map(({ at }) => at.getTime());
    });
  const linksOf = async (d: Desk, { projectId }: Load) =>
    (
      await d.sql<{ key: string }>(
        `select source_object || ' ' || source_key as key from tenant.intake_links
          where tenant_id = $1::uuid and project_id = $2::uuid order by 1`,
        [d.tenantId, projectId],
      )
    ).map(({ key }) => key);

  it('does not end a load for rows that wait and are never written', async () => {
    const d = await limited(5);
    const load = await startLoad(d, 'me', await d.project('me', firms('Firm one', 'Firm two')));
    const importId = await waitingImport(d, REFUSED);
    await turnAt(d, load);
    expect(await waitedOf(d, load)).toEqual({ times: 1, state: 'running', asked: false });
    expect(await importsOf(d)).toHaveLength(1);

    await write(d, importId);
    await goOn(d, load);
    expect(await reportOf(d, 'me', load)).toMatchObject({
      ...{ state: 'done', errorCode: null },
      counts: { objects: { firms: { created: 2, skipped: 0 } } },
    });
    expect(await held(d)).toBe(2);
  }, 120_000);

  it('ends a load at once when the records that exist fill it, whatever waits', async () => {
    const d = await limited(5);
    const load = await startLoad(d, 'me', await d.project('me', firms('Firm one', 'Firm two')));
    for (const x_name of FOUR) await d.create('boss', 'firm', { x_name });
    await turnAt(d, load);
    expect(await reportOf(d, 'me', load)).toMatchObject({
      ...{ state: 'failed', errorCode: 'quota_exceeded' },
    });
  }, 120_000);

  it('ends a load that waited in vain as `stalled`, and the next one goes on from there', async () => {
    const d = await limited(6);
    const load = await startLoad(d, 'me', await d.project('me', person('', '1')));
    await write(d, await handedOver(d, 1));
    const importId = await waitingImport(d, [...FOUR, 'E']);
    const from = Date.now();
    for (let n = 0; n < ROOM_WAITS_MAX; n += 1) {
      await turnAt(d, load, from + n * WAIT_MS);
      expect((await waitedOf(d, load))?.times).toBe(n + 1);
    }
    // The batch before was settled by the first of them, and nothing was handed over.
    expect(await linksOf(d, load)).toEqual(['firms i:1']);
    expect(await importsOf(d)).toHaveLength(2);

    await turnAt(d, load, from + ROOM_WAITS_MAX * WAIT_MS);
    expect(await reportOf(d, 'me', load)).toMatchObject({
      ...{ state: 'failed', errorCode: 'stalled' },
      counts: {
        objects: {
          firms: { created: 1, skipped: 0 },
          people: { created: 0, skipped: 1, reasons: { not_reached: 1 } },
        },
      },
    });
    expect(await toldOf(d, load)).toEqual([{ kind: 'intake.failed', who: d.users.me }]);
    expect(await held(d)).toBe(1);

    okOf(await d.call('other', 'records.importCancel', { importId }), 'records.importCancel');
    const next = await startLoad(d, 'me', load);
    await d.runJobs();
    expect((await reportOf(d, 'me', next)).counts.objects).toMatchObject({
      firms: { unchanged: 1, created: 0 },
      people: { created: 1 },
    });
    expect(await held(d)).toBe(2);
  }, 120_000);

  it('keeps the count and the one event of a wait in the commit that waits', async () => {
    const d = await limited(5);
    const load = await startLoad(d, 'me', await d.project('me', firms('Firm one', 'Firm two')));
    const importId = await waitingImport(d, REFUSED);
    const from = Date.now() + 5 * WAIT_MS;
    await turnAt(d, load, from);
    expect(await dueOf(d)).toEqual([from + WAIT_MS]);
    // Another event of the load before that time: no second count, no second event.
    await turnAt(d, load, from + WAIT_MS / 3);
    expect(await dueOf(d)).toEqual([from + WAIT_MS]);
    expect((await waitedOf(d, load))?.times).toBe(1);

    // The worker that took the event is gone: the next one knows what it needs from the rows.
    await holdJobs(d);
    await turnAt(d, load, from + WAIT_MS);
    expect((await waitedOf(d, load))?.times).toBe(2);
    expect(await dueOf(d)).toEqual([from + 2 * WAIT_MS]);

    // What goes on counts from the start again.
    await write(d, importId);
    await turnAt(d, load, from + 2 * WAIT_MS);
    expect((await waitedOf(d, load))?.times).toBeNull();
    expect(await importsOf(d)).toHaveLength(2);
  }, 120_000);

  /** A load that began to wait at `from`, beside an import whose four rows nobody writes. */
  async function waitingFrom(from: number): Promise<{ d: Desk; load: Load }> {
    const d = await limited(5);
    const load = await startLoad(d, 'me', await d.project('me', firms('Firm one', 'Firm two')));
    await waitingImport(d, FOUR);
    await turnAt(d, load, from);
    return { d, load };
  }
  const HOUR_MS = 3_600_000;

  it('has one row of waits, whenever another event of the load comes', async () => {
    const from = Date.now() + HOUR_MS;
    const { d, load } = await waitingFrom(from);
    await turnAt(d, load, from + WAIT_MS / 2);
    await turnAt(d, load, from + WAIT_MS - 1);
    expect((await waitedOf(d, load))?.times).toBe(1);
    expect(await dueOf(d)).toEqual([from + WAIT_MS]);
    await holdJobs(d);
    await turnAt(d, load, from + WAIT_MS, 1);
    // The same event once more, and one without a number that came late.
    await turnAt(d, load, from + 2 * WAIT_MS, 1);
    await turnAt(d, load, from + WAIT_MS + WAIT_MS / 2);
    expect((await waitedOf(d, load))?.times).toBe(2);
    expect(await dueOf(d)).toEqual([from + 2 * WAIT_MS]);
  }, 120_000);

  it.each([-60, -20, 20])(
    'a wait ends by its event on a worker whose clock is %i seconds off',
    async (off) => {
      const from = Date.now() + HOUR_MS;
      const { d, load } = await waitingFrom(from);
      await holdJobs(d);
      const now = from + WAIT_MS + off * 1000;
      await turnAt(d, load, now, 1);
      expect((await waitedOf(d, load))?.times).toBe(2);
      expect(await dueOf(d)).toEqual([now + WAIT_MS]);
    },
    120_000,
  );

  it('a wait from before events had a number ends by its event, and so does one whose event was lost', async () => {
    const from = Date.now() + HOUR_MS;
    const { d, load } = await waitingFrom(from);
    await d.sql(
      `update tenant.intake_runs set cursor = cursor #- '{waited,named}'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [d.tenantId, load.runId],
    );
    await holdJobs(d);
    // Queued then, and taken by a worker whose clock is a little behind.
    await turnAt(d, load, from + WAIT_MS - 1000);
    expect((await waitedOf(d, load))?.times).toBe(2);
    await holdJobs(d);
    // The sweep asks a load that stands still, by its run alone.
    await turnAt(d, load, from + HOUR_MS);
    expect((await waitedOf(d, load))?.times).toBe(3);
    expect(await dueOf(d)).toEqual([from + HOUR_MS + WAIT_MS]);
  }, 120_000);

  it('the event of a wait does nothing once the load went on without it', async () => {
    const from = Date.now() + HOUR_MS;
    const { d, load } = await waitingFrom(from);
    await d.sql(`update tenant.imports set status = 'cancelled' where tenant_id = $1::uuid`, [
      d.tenantId,
    ]);
    await turnAt(d, load, from + 1000);
    const handed = await importsOf(d);
    expect(handed).toHaveLength(2);
    await write(d, String(handed[1]?.id));
    const run = () =>
      d.sql(
        `select cursor, batch_import_id, progress_at from tenant.intake_runs
          where tenant_id = $1::uuid and id = $2::uuid`,
        [d.tenantId, load.runId],
      );
    const before = await run();
    await turnAt(d, load, from + WAIT_MS, 1);
    expect(await run()).toEqual(before);
    await goOn(d, load);
    expect(await reportOf(d, 'me', load)).toMatchObject({ state: 'done', errorCode: null });
    expect(await held(d)).toBe(2);
  }, 120_000);

  it('is no load that stands still: the sweep neither asks it nor ends it', async () => {
    const d = await limited(5);
    const load = await startLoad(d, 'me', await d.project('me', firms('Firm one', 'Firm two')));
    await waitingImport(d, REFUSED);
    // As old as a load can be that the sweep ends: it last moved 9 days ago and was asked since.
    await d.sql(
      `update tenant.intake_runs
          set created_at = now() - interval '9 days', started_at = null,
              progress_at = now() - interval '9 days', asked_at = now() - interval '1 day'
        where tenant_id = $1::uuid and id = $2::uuid`,
      [d.tenantId, load.runId],
    );
    await turnAt(d, load);
    await turnAt(d, load, Date.now() + WAIT_MS);
    await holdJobs(d);
    const sweep = () => runIntakeSweep(contextOf('intake.sweep', d.db, undefined));
    for (let n = 0; await sweep(); n += 1) expect(n, 'the sweep does not end').toBeLessThan(20);
    expect(await waitedOf(d, load)).toEqual({ times: 2, state: 'running', asked: false });
    expect(await dueOf(d)).toEqual([]);
  }, 120_000);

  it('a load does not wait where the CSV import is switched off: what waits is not written', async () => {
    const d = await limited(5);
    const load = await startLoad(d, 'me', await d.project('me', firms('Firm one', 'Firm two')));
    await waitingImport(d, REFUSED);
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides
            set features = coalesce(features, '{}'::jsonb) || '{"records.csv": false}'
          where tenant_id = $1::uuid`,
        [d.tenantId],
      ),
    );
    await turnAt(d, load);
    expect(await d.run(load.runId)).toMatchObject({ state: 'failed', error: 'imports_off' });
  }, 120_000);

  it('counts the rows of an `upsert` that may make records, and not the updates of a load', async () => {
    const d = await limited(5);
    const room = (rows: number) => roomFor({ db: d.db, tenantId: d.tenantId }, rows);
    const project = await d.project('me', firms('Firm one', 'Firm two'));
    for (const n of [1, 2]) {
      await d.link(project, 'firms', `${n}`, 'firm', await d.create('me', 'firm', { x_name: 'A' }));
    }
    await startLoad(d, 'me', project, ['firms']);
    await handedOver(d, 1);
    expect(await importsOf(d)).toMatchObject([{ mode: 'upsert', status: 'queued' }]);
    expect([await room(3), await room(4)]).toMatchObject([
      { isFull: false, isEnough: true },
      { isFull: true, isEnough: false },
    ]);
    await waitingImport(d, ['B', 'C'], 'upsert');
    expect([await room(1), await room(2)]).toMatchObject([
      { isFull: false, isEnough: true },
      { isFull: false, isEnough: false },
    ]);
  }, 120_000);

  it('is counted as the daily measurement counts it, and writes nothing', async () => {
    const d = await limited(5);
    await d.create('me', 'firm', { x_name: 'Firm' });
    await d.create('me', 'person', { x_name: 'Ann' });
    await d.remove('me', 'firm', await d.create('me', 'firm', { x_name: 'Gone' }));
    const measured = () =>
      withConn('migrator', 'platform', async (c) => {
        const rows = await c.query<{ metric: string }>(
          `select metric from platform.usage_daily
            where tenant_id = $1::uuid and metric in ('seats', 'records', 'storage_bytes')`,
          [d.tenantId],
        );
        return rows.length;
      });
    expect(await measured()).toBe(0);
    const ctx = { db: d.db, tenantId: d.tenantId };
    expect([(await roomFor(ctx, 3)).isFull, (await roomFor(ctx, 4)).isFull]).toEqual([false, true]);
    expect(await measured()).toBe(0);
    expect((await measureTenantUsage(d.tenantId)).records).toBe(2);
    expect(await measured()).toBe(3);
  }, 120_000);

  it('ends nothing where limits are only observed', async () => {
    const d = await limited(1, 0);
    const load = await startLoad(d, 'me', await d.project('me', firms('Firm one', 'Firm two')));
    await d.runJobs();
    expect(await reportOf(d, 'me', load)).toMatchObject({ state: 'done', errorCode: null });
  }, 120_000);
});

describe('a preview whose plan was changed since', () => {
  it('names a field in `preview.get` no more than in `runs.get`: nobody knows what its keys mean', async () => {
    const d = await desk();
    const project = await d.project('me', {
      firms: [['1', 'Firm one', '']],
      people: [
        ['1', 'Ann', 'A note', '12.50', '', ''],
        ['2', 'Bo', '', '', '', ''],
      ],
    });
    const { projectId, planVersion: expectedVersion } = project;
    const kept = await d.create('me', 'person', { x_name: 'Bo', x_note: 'Stored' });
    await d.link(project, 'people', '2', 'person', kept);
    const runId = await d.previewed('me', project);
    type Seen = Pick<RunView, 'counts'> & Pick<RunView['counts'], 'totals'> & { outdated: boolean };
    const get = async () =>
      okOf<Seen>(await d.call('me', 'intake.preview.get', { projectId }), 'intake.preview.get');
    const before = await get();
    expect(before.totals).toHaveLength(1);
    expect(before.counts.objects.people?.clears).toMatchObject({ x_note: 1 });

    // The same keys, which may be those of another type by now.
    const objects = [
      {
        ...{ source: 'people', target: { typeKey: 'x_person' }, sourceId: 'Id' },
        match: { by: 'link' },
        fields: [
          planned('x_note', 'Note'),
          planned('x_salary', 'Pay', { kind: 'money', decimal: '.', currency: { fixed: 'EUR' } }),
        ],
      },
    ];
    const plan = { version: 1, objects };
    okOf(
      await d.call('me', 'intake.plan.save', { projectId, expectedVersion, plan }),
      'intake.plan.save',
    );
    const run = okOf<RunView>(
      await d.call('me', 'intake.runs.get', { projectId, runId }),
      'intake.runs.get',
    );
    expect([run.counts.totals, run.counts.objects.people?.clears]).toEqual([[], {}]);
    const after = await get();
    expect(after.outdated).toBe(true);
    expect([after.totals, after.counts.objects.people?.clears]).toEqual([[], {}]);
  }, 120_000);
});
