// Writing staging (TIMPS1S06c; docs/design/part-40-core.md sections 3, 5.1 and 10;
// autobuild/SPEC.md Q40.106, Q40.115): `beginObject`, `stagePage`, `endObject` and `addSourceInfo`
// by themselves, then with the made-up collector through the real job (`tablesCollector`).
//
// `stagedIn` reads the tables of a project and proves each time that `rows` and `bytes` of each say
// what its rows hold.
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { signatureHash, tableSignature } from '@erp/intake';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Collector, registerCollector } from '../../src/intake/collect.ts';
import {
  addSourceInfo,
  type BeginObject,
  beginObject,
  EMPTY_ROWS,
  endObject,
  replacedBy,
  STAGE_PAGE_ROWS,
  type StagePage,
  stagePage,
  takenAt,
} from '../../src/intake/stage.ts';
import {
  COLLECT_JOB,
  cancelRun,
  createProject,
  markStagingStale,
  moveRun,
  ownRun,
  REPLACED_SHOWN,
  startCollect,
} from '../../src/intake/store.ts';
import { addSource } from '../../src/intake/uploads.ts';
import { registerIntakeCollectJob } from '../../src/jobs/intake-collect.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import { DEAL, type Workspace } from '../procedures/support.ts';
import {
  addRun,
  inChange,
  intakeWorkspace,
  logOf,
  type MadeUpTable,
  sql,
  tablesCollector,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** How the job is registered: a page a slice, unless a test says otherwise. */
const options = { sliceMs: 0 };
let ws: Workspace;
let db: TenantDb;

/** The workspace's own limits of the intake. */
const setLimits = (limits: Record<string, number>) =>
  withConn('migrator', 'platform', (c) =>
    c.query(`update platform.tenant_overrides set limits = $2::jsonb where tenant_id = $1::uuid`, [
      ws.tenantId,
      JSON.stringify({ 'intake.projects': 1000, ...limits }),
    ]),
  );

beforeAll(async () => {
  useLocalStore();
  ws = await intakeWorkspace();
  db = getTenantDb(ws.tenantId);
  await setLimits({});
  resetJobs();
  registerIntakeCollectJob(options);
}, 120_000);
afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    for (const table of ['failures', 'due']) {
      await c.query(`delete from jobs.${table} where tenant_id = $1::uuid`, [ws.tenantId]);
    }
  });
  resetJobs();
  vi.unstubAllEnvs();
}, 30_000);

const actor = () => ({ userId: ws.members.admin.userId, staffId: null, requestId: 'stage-test' });
const project = () =>
  createProject(db, actor(), {
    userId: ws.members.admin.userId,
    name: 'Old system',
    limits: { 'intake.projects': 1000 },
  });
interface At {
  projectId: string;
  runId: string;
}
const newRun = (projectId: string) => addRun(ws, { projectId, kind: 'collect', state: 'running' });
/** A project with a run that reads. */
async function reading(): Promise<At> {
  const projectId = await project();
  return { projectId, runId: await newRun(projectId) };
}
const COLUMNS = ['Id', 'Name'];
const begin = (at: At, name: string, more: Partial<BeginObject> = {}) =>
  beginObject(db, actor(), { ...at, name, columns: COLUMNS, empty: true, ...more });
const page = (
  at: At,
  objectKey: string,
  rows: (string | null)[][],
  { columns = COLUMNS, ...more }: Partial<StagePage> & { columns?: string[] } = {},
) =>
  inChange(ws, (tx) =>
    stagePage(tx, {
      ...at,
      objectKey,
      table: { columns, rows },
      readIds: null,
      limits: {},
      ...more,
    }),
  );
const end = ({ projectId }: At, objectKey: string) =>
  inChange(ws, (tx) => endObject(tx, { projectId, objectKey }));

interface StagedTable {
  no: number;
  key: string;
  name: string;
  columns: string[];
  rows: number;
  bytes: number;
  state: string;
}
/** The tables of the project by number, their counts compared with the rows they have. */
async function stagedIn(projectId: string): Promise<StagedTable[]> {
  const tables = await sql<StagedTable & { counted: number; measured: number }>(
    ws,
    `select o.object_no as no, o.object_key as key, o.name, o.columns, o.rows,
            o.bytes::float8 as bytes, o.state, count(r.row_no)::int as counted,
            coalesce(sum(octet_length(r.cells::text) + coalesce(octet_length(r.places::text), 0)),
                     0)::float8 as measured
       from tenant.intake_objects o
       left join tenant.intake_rows r on r.tenant_id = o.tenant_id
             and r.project_id = o.project_id and r.object_no = o.object_no
      where o.tenant_id = $1::uuid and o.project_id = $2::uuid
      group by o.tenant_id, o.project_id, o.object_no order by o.object_no`,
    [projectId],
  );
  return tables.map(({ counted, measured, ...table }) => {
    expect([table.rows, table.bytes], `rows and bytes of ${table.no}`).toEqual([counted, measured]);
    return table;
  });
}
interface StagedRow {
  no: number;
  cells: (string | null)[];
  places: unknown;
  readId: string | null;
  changedAt: string | null;
}
const rowsOf = (projectId: string, objectNo = 1) =>
  sql<StagedRow>(
    ws,
    `select row_no as no, cells, places, read_id as "readId",
            to_char(source_changed_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
              as "changedAt"
       from tenant.intake_rows
      where tenant_id = $1::uuid and project_id = $2::uuid and object_no = $3::int order by row_no`,
    [projectId, objectNo],
  );
const cellsOf = async (projectId: string, objectNo = 1) =>
  (await rowsOf(projectId, objectNo)).map((row) => row.cells);
const set = (table: 'projects' | 'runs', id: string, what: string) =>
  sql(
    ws,
    `update tenant.intake_${table} set ${what} where tenant_id = $1::uuid and id = $2::uuid`,
    [id],
  );

describe('beginObject', () => {
  it('makes a table in state `staging`, and answers the same one for the same name', async () => {
    const at = await reading();
    const sourceId = newId();
    const begun = { objectKey: 'people.csv', objectNo: 1, done: true };
    expect(await begin(at, 'people.csv', { sourceId })).toEqual(begun);
    await page(at, 'people.csv', [['1', 'Ada']]);
    await end(at, 'people.csv');
    expect(await begin(at, 'other')).toEqual({ objectKey: 'other', objectNo: 2, done: true });
    // The whole table again, with another shape.
    expect(await begin(at, 'people.csv', { columns: ['Name'] })).toEqual(begun);
    expect(await stagedIn(at.projectId)).toMatchObject([
      { no: 1, key: 'people.csv', columns: ['Name'], rows: 0, bytes: 0, state: 'staging' },
      { no: 2, key: 'other', columns: COLUMNS, rows: 0, state: 'staging' },
    ]);
    const [stored] = await sql(
      ws,
      `select signature, profiles from tenant.intake_objects
        where tenant_id = $1::uuid and project_id = $2::uuid and object_no = 1`,
      [at.projectId],
    );
    expect(stored).toEqual({
      signature: signatureHash(tableSignature({ columns: ['Name'] })),
      profiles: [],
    });
  });

  it('a new name with the columns of one table takes its key, only when the caller asks', async () => {
    const at = await reading();
    await begin(at, 'november');
    await page(at, 'november', [['1', 'Ada']]);
    await end(at, 'november');
    // The same columns written otherwise and in another order.
    const alike = { columns: ['NAME', 'id'] };
    expect(await begin(at, 'card', alike)).toMatchObject({ objectKey: 'card', objectNo: 2 });
    await sql(
      ws,
      `delete from tenant.intake_objects
        where tenant_id = $1::uuid and project_id = $2::uuid and object_no = 2`,
      [at.projectId],
    );
    expect(await begin(at, 'december', { ...alike, bySignature: true })).toEqual({
      objectKey: 'november',
      objectNo: 1,
      done: true,
    });
    expect(await stagedIn(at.projectId)).toEqual([
      {
        no: 1,
        key: 'november',
        name: 'december',
        columns: ['NAME', 'id'],
        rows: 0,
        bytes: 0,
        state: 'staging',
      },
    ]);
    // A known name with other columns, from no file of the same name, is a table of its own.
    await begin(at, 'things', { columns: ['Thing'] });
    expect(await begin(at, 'things', { bySignature: true })).toMatchObject({
      objectKey: 'things_2',
      objectNo: 3,
    });
    // Two tables have these columns now: neither is taken.
    expect(await begin(at, 'january', { bySignature: true })).toMatchObject({
      objectKey: 'january',
      objectNo: 4,
    });
    expect(await begin(at, 'new', { columns: ['Other'], bySignature: true })).toMatchObject({
      objectKey: 'new',
      objectNo: 5,
    });
  });

  it('gives no number again that a staged row or the ledger still names', async () => {
    const at = await reading();
    const other = await reading();
    await begin(at, 'one');
    await begin(at, 'two');
    await page(at, 'two', [['1', 'Ada']]);
    const drop = () =>
      sql(
        ws,
        'delete from tenant.intake_objects where tenant_id = $1::uuid and project_id = $2::uuid',
        [at.projectId],
      );
    await drop();
    expect(await begin(at, 'three')).toMatchObject({ objectNo: 3 });
    await drop();
    const write = (runId: string, objectNo: number) =>
      sql(
        ws,
        `insert into tenant.intake_writes (tenant_id, command_id, run_id, seq, object_no, row_no,
                type_id, record_id, source_object, source_key)
         values ($1::uuid, $2::uuid, $3::uuid, 1, $4::int, 1, $5::uuid, $2::uuid, 'x', 'i:1')`,
        [newId(), runId, objectNo, DEAL],
      );
    await write(at.runId, 6);
    await write(other.runId, 90);
    expect(await begin(at, 'four')).toMatchObject({ objectNo: 7 });
    expect(await begin(other, 'four')).toMatchObject({ objectNo: 91 });
  });

  it('empties a large table over several commits, `stale` until the last old row is gone', async () => {
    const at = await reading();
    await begin(at, 'large');
    const fill = (rows: number) =>
      sql(
        ws,
        `with rows as (
           insert into tenant.intake_rows (tenant_id, project_id, object_no, row_no, cells)
           select $1::uuid, $2::uuid, 1, n, '["old"]' from generate_series(1, $3::int) n)
         update tenant.intake_objects set rows = $3::int, bytes = $3::int * 7, state = 'ready'
          where tenant_id = $1::uuid and project_id = $2::uuid`,
        [at.projectId, rows],
      );
    await fill(EMPTY_ROWS);
    await sql(
      ws,
      `insert into tenant.intake_keys (tenant_id, project_id, object_no, column_no, key_hash, row_no)
       values ($1::uuid, $2::uuid, 1, 1, 'k', 1)`,
      [at.projectId],
    );
    const stateNow = async () =>
      (
        await sql<{ state: string; rows: number; keys: number }>(
          ws,
          `select o.state,
                  (select count(*)::int from tenant.intake_rows r where r.tenant_id = o.tenant_id
                      and r.project_id = o.project_id) as rows,
                  (select count(*)::int from tenant.intake_keys k where k.tenant_id = o.tenant_id
                      and k.project_id = o.project_id) as keys
             from tenant.intake_objects o where o.tenant_id = $1::uuid and o.project_id = $2::uuid`,
          [at.projectId],
        )
      )[0];
    const half = { objectKey: 'large', objectNo: 1, done: false };
    const replaced = async () =>
      (await ownRun(db, ws.members.admin.userId, at.projectId, at.runId)).replaced;
    const said = { table: 'large', by: 'signature', rowsBefore: EMPTY_ROWS, rowsAfter: 0 };
    // The table is of a run before this one.
    await set('runs', at.runId, `progress = '{}'`);
    expect(await begin(at, 'large', { bySignature: true })).toEqual(half);
    expect(await replaced()).toEqual({ count: 1, tables: [said] });
    expect(await stateNow()).toEqual({ state: 'stale', rows: 0, keys: 1 });
    await expect(page(at, 'large', [['1']])).rejects.toMatchObject({ reason: 'object_stale' });
    // Also a call that would keep the rows goes on with it: they count no more.
    expect(await begin(at, 'large', { empty: false })).toEqual({ ...half, done: true });
    expect(await stateNow()).toEqual({ state: 'staging', rows: 0, keys: 0 });
    await stagedIn(at.projectId);
    // Begun once more when nothing is left of the old rows: said once, with the rows of before.
    await begin(at, 'large', { bySignature: true });
    expect(await replaced()).toEqual({ count: 1, tables: [said] });
  }, 30_000);

  it('goes on with a table that keeps its rows and columns', async () => {
    const at = await reading();
    await begin(at, 'cards');
    await page(at, 'cards', [['1', 'Ada', 'x']], { columns: [...COLUMNS, 'Fax'] });
    await end(at, 'cards');
    const keep = (columns: string[]) => begin(at, 'cards', { columns, empty: false });
    expect(await keep(COLUMNS)).toMatchObject({ objectNo: 1, done: true });
    expect(await stagedIn(at.projectId)).toMatchObject([
      { columns: [...COLUMNS, 'Fax'], rows: 1, state: 'staging' },
    ]);
    await keep([...COLUMNS, 'Fax', 'Web']);
    await expect(keep(['Name', 'Id'])).rejects.toThrow();
    expect(await stagedIn(at.projectId)).toMatchObject([
      { columns: [...COLUMNS, 'Fax', 'Web'], rows: 1 },
    ]);
  });

  it('cuts a name to 200 characters without making two keys one', async () => {
    const at = await reading();
    const long = '\u{1f600}'.repeat(200);
    const names = [long, `${long}a`, `${long}b`, 'a\0b', 'ab', 'a\ud800b', 'a\udc00b', '\0'];
    const keys: string[] = [];
    for (const name of names) {
      const { objectKey } = await begin(at, name);
      keys.push(objectKey);
      // Its name and the key it got are both the way to it.
      expect((await begin(at, name)).objectKey).toBe(objectKey);
      expect((await begin(at, 'x', { objectKey })).objectKey).toBe(objectKey);
      expect(await page(at, name, [['1']])).toMatchObject({ rows: 1 });
    }
    expect(new Set(keys).size).toBe(names.length);
    expect([keys[0], keys[4]]).toEqual([long, 'ab']);
    expect(keys.every((key) => [...key].length <= 200)).toBe(true);
    await expect(begin(at, '')).rejects.toThrow();
    // A caller that names the key may leave the table without a name.
    await begin(at, '', { objectKey: 'key' });
    expect((await stagedIn(at.projectId)).at(-1)).toMatchObject({ key: 'key', name: 'key' });
  });
});

describe('a collect of several tables', () => {
  const beginNew = async (at: At, name: string, taken: string[], columns = COLUMNS) =>
    (await begin(at, name, { columns, bySignature: true, taken })).objectKey;

  it('a key that is taken is no answer: not by the columns, and not by the name', async () => {
    const at = await reading();
    await begin(at, 'november');
    expect(await beginNew(at, 'december', ['november'])).toBe('december');
    // Two tables have these columns now: neither is the one with them.
    expect(await beginNew(at, 'january', [])).toBe('january');
    expect(await beginNew(at, 'january', ['january'])).toBe('january_2');
    expect(await beginNew(at, 'january', ['january', 'january_2'])).toBe('january_3');
    // The same again finds the same: `january_2` is there and nobody has taken it.
    expect(await beginNew(at, 'january', ['january'])).toBe('january_2');
    // A name that is no key as it stands is compared as the key it becomes.
    const odd = await beginNew(at, 'a\0b', ['ab'], ['A']);
    expect(await beginNew(at, 'a\0b', ['a\0b'], ['A'])).toBe(`${odd}_2`);
    const long = 'x'.repeat(300);
    const key = await beginNew(at, long, [], ['B']);
    const second = await beginNew(at, long, [key], ['B']);
    expect(second).not.toBe(key);
    expect(second.length).toBeLessThanOrEqual(200);
  });

  it('`replacedBy` tells what each table replaces, as `beginObject` then does', async () => {
    const at = await reading();
    const held: [name: string, columns: string[], rows: string[][]][] = [
      [
        'november',
        ['Id', 'Name'],
        [
          ['1', 'Ada'],
          ['2', 'Bob'],
        ],
      ],
      ['cards', ['Card'], [['c']]],
      ['twin', ['T'], [['t']]],
      ['twin b', ['T'], [['t'], ['t']]],
    ];
    for (const [name, columns, rows] of held) {
      await begin(at, name, { columns });
      await page(at, name, rows, { columns });
      await end(at, name);
    }
    const tables = [
      { name: 'december', columns: ['Id', 'Name'] },
      { name: 'january', columns: ['Id', 'Name'] },
      { name: 'deck', columns: ['Card'] },
      { name: 'third', columns: ['T'] },
      { name: 'twin', columns: ['Other'] },
      { name: 'third', columns: ['T'] },
      { name: 'cards', columns: ['Card'] },
    ];
    const before = await stagedIn(at.projectId);
    const { held: all, replaced } = await getTenantDb(ws.tenantId).read((tx) =>
      replacedBy(tx, at.projectId, tables, []),
    );
    expect(all).toEqual({
      rows: 6,
      bytes: before.reduce((sum, { bytes }) => sum + bytes, 0),
    });
    const taken: string[] = [];
    const begun: { rows: number; bytes: number }[] = [];
    for (const [i, { name, columns }] of tables.entries()) {
      const key = await beginNew(at, name, takenAt(tables, i, taken), columns);
      const old = before.find((table) => table.key === key);
      begun.push({ rows: old?.rows ?? 0, bytes: old?.bytes ?? 0 });
      taken.push(key);
    }
    expect(taken).toEqual(['november', 'january', 'deck', 'third_2', 'twin_2', 'third', 'cards']);
    expect(replaced).toEqual(begun);
  });

  it('a number is free when no table has it as its key or is shown under it', async () => {
    const at = await reading();
    await begin(at, 'cards', { columns: ['Card'] });
    // Shown as `S_2` from here on, under the key `cards`.
    expect(await beginNew(at, 'S_2', [], ['Card'])).toBe('cards');
    await begin(at, 'S', { columns: ['A'] });
    expect(await beginNew(at, 'S', [], ['B'])).toBe('S_3');
    expect(await beginNew(at, 'S', [], ['C'])).toBe('S_4');
    // Also not one that a later table of the file bears.
    expect(await beginNew(at, 'S', ['S_5'], ['D'])).toBe('S_6');
    // `cards` alone has these columns, but `S` is a known name: it is no new name for that table.
    expect(await beginNew(at, 'S', [], ['Card'])).toBe('S_5');
    expect((await stagedIn(at.projectId)).map(({ key, name }) => [key, name])).toEqual([
      ['cards', 'S_2'],
      ['S', 'S'],
      ['S_3', 'S_3'],
      ['S_4', 'S_4'],
      ['S_6', 'S_6'],
      ['S_5', 'S_5'],
    ]);
  });

  it('finds its own number behind one that has become free', async () => {
    const at = await reading();
    await begin(at, 'cards', { columns: ['Card'] });
    // While `cards` is shown as `S_2`, the second `S` becomes `S_3`.
    expect(await beginNew(at, 'S_2', [], ['Card'])).toBe('cards');
    await begin(at, 'S', { columns: ['A'] });
    expect(await beginNew(at, 'S', [], ['B'])).toBe('S_3');
    await page(at, 'S_3', [['1']], { columns: ['B'] });
    // Shown under its own name again: nothing is called `S_2` any more.
    expect(await beginNew(at, 'cards', [], ['Card'])).toBe('cards');
    const found = await getTenantDb(ws.tenantId).read((tx) =>
      replacedBy(tx, at.projectId, [{ name: 'S', columns: ['B'] }], []),
    );
    expect(await beginNew(at, 'S', [], ['B'])).toBe('S_3');
    expect(found.replaced).toMatchObject([{ rows: 1 }]);
    // A new one takes the free number.
    expect(await beginNew(at, 'S', [], ['C'])).toBe('S_2');
    expect((await stagedIn(at.projectId)).map(({ key }) => key)).toEqual([
      'cards',
      'S',
      'S_3',
      'S_2',
    ]);
  });

  it('of several tables with these columns: the file of the same name, then the oldest', async () => {
    const at = await reading();
    const file = async (name: string) => {
      const given = { projectId: at.projectId, name, bytes: bytesOf('a'), limits: {} };
      return (await addSource(db, actor(), given)).sourceId;
    };
    // `S` of a.xlsx, `S_2` of b.xlsx and `S_3` of c.xlsx, all with the same columns.
    const taken: string[] = [];
    for (const name of ['a.xlsx', 'b.xlsx', 'c.xlsx']) {
      const from = { bySignature: true, taken, sourceId: await file(name) };
      taken.push((await begin(at, 'S', from)).objectKey);
    }
    expect(taken).toEqual(['S', 'S_2', 'S_3']);
    const next = async (name: string, columns = COLUMNS, not: string[] = []) => {
      const from = { columns, bySignature: true, taken: not, sourceId: await file(name) };
      return (await begin(at, 'S', from)).objectKey;
    };
    expect(await next('b.xlsx')).toBe('S_2');
    expect(await next('d.xlsx')).toBe('S');
    expect(await next('d.xlsx', COLUMNS, ['S'])).toBe('S_2');
    expect(await next('c.xlsx', ['Id', 'Other'])).toBe('S_3');
    // The same columns come before the name of the file.
    expect(await next('c.xlsx')).toBe('S');
  });

  it('of equally near ones: the table of its own name, before an older one that was numbered', async () => {
    const at = await reading();
    const given = { projectId: at.projectId, name: 'book.xlsx', bytes: bytesOf('a'), limits: {} };
    const files: string[] = [];
    for (let n = 0; n < 3; n++) files.push((await addSource(db, actor(), given)).sourceId);
    // The sheets in this order, with the same columns: `Orders_2` is the older table.
    const sheets = ['Orders_2', 'Orders'].map((name) => ({ name, columns: COLUMNS }));
    for (const [i, { name }] of sheets.entries()) {
      const taken = takenAt(
        sheets,
        i,
        sheets.slice(0, i).map((sheet) => sheet.name),
      );
      const from = { taken, sourceId: files[0], bySignature: true };
      expect((await begin(at, name, from)).objectKey).toBe(name);
    }
    await page(at, 'Orders', [['1', 'Ada']]);
    const two = [
      ['2', 'Bob'],
      ['3', 'Cy'],
    ];
    await page(at, 'Orders_2', two);
    const again = async (name: string, columns: string[], sourceId = files[1]) => {
      const { replaced } = await db.read((tx) =>
        replacedBy(tx, at.projectId, [{ name, columns }], [], sourceId),
      );
      const from = { columns, bySignature: true, sourceId, empty: false };
      return [(await begin(at, name, from)).objectKey, replaced[0]?.rows];
    };
    // From a later file of the same name; at last with one column more.
    expect(await again('Orders', COLUMNS)).toEqual(['Orders', 1]);
    expect(await again('Orders_2', COLUMNS)).toEqual(['Orders_2', 2]);
    expect(await again('Orders', [...COLUMNS, 'City'], files[2])).toEqual(['Orders', 1]);
  });

  it('names at most 200 replaced tables and counts all, each once, also after the run ended', async () => {
    const at = await reading();
    for (const name of ['one', 'two', 'three']) {
      await begin(at, name, { columns: [name] });
      await page(at, name, [['1']], { columns: [name] });
      await end(at, name);
    }
    const noted = Array.from({ length: REPLACED_SHOWN - 1 }, (_, i) => ({
      objectNo: 1000 + i,
      table: `t${i}`,
      by: 'signature',
      rowsBefore: 1,
      rowsAfter: 1,
    }));
    await sql(
      ws,
      `update tenant.intake_runs set progress = $3::jsonb
        where tenant_id = $1::uuid and id = $2::uuid`,
      [at.runId, JSON.stringify({ kept: 1, replaced: { tables: noted, more: [] } })],
    );
    for (const name of ['one', 'two', 'three', 'two', 'one', 'new']) {
      await beginNew(at, name, [], [name]);
    }
    const replaced = async () =>
      (await ownRun(db, ws.members.admin.userId, at.projectId, at.runId)).replaced;
    const before = await replaced();
    expect(before.count).toBe(REPLACED_SHOWN + 2);
    expect(before.tables).toHaveLength(REPLACED_SHOWN);
    const one = { table: 'one', by: 'signature', rowsBefore: 1, rowsAfter: 0 };
    expect(before.tables.at(-1)).toEqual(one);
    await inChange(ws, (tx) => moveRun(tx, at, { state: 'done' }));
    await set('runs', at.runId, `progress = '{}'`);
    expect(await replaced()).toEqual(before);
  });

  it('a paused run that is cancelled keeps what it replaced', async () => {
    const at = await reading();
    await begin(at, 'one');
    await end(at, 'one');
    await beginNew(at, 'one', []);
    await set('runs', at.runId, `state = 'paused'`);
    const user = ws.members.admin.userId;
    const run = await cancelRun(db, actor(), user, at.projectId, at.runId);
    await set('runs', at.runId, `progress = '{}'`);
    expect(run).toMatchObject({ state: 'cancelled', replaced: { count: 1 } });
    expect(await ownRun(db, user, at.projectId, at.runId)).toEqual(run);
  });
});

describe('stagePage', () => {
  it('appends rows without ids, with `places` and rows shorter than the columns', async () => {
    const at = await reading();
    await begin(at, 'people');
    const places = [
      [{ place: { page: 1, line: 2 }, from: 'text' }, null],
      null,
      [{ place: { box: [1, 2, 3.5, 4] }, from: 'picture', unsure: true as const }],
    ];
    const rows = [['1', 'Ada'], ['1', null], ['2'], []];
    expect(await page(at, 'people', rows, { places: [...places, []] })).toMatchObject({
      rows: 4,
      cleaned: 0,
    });
    await page(at, 'people', [['1', 'Ada']]);
    const stored = await rowsOf(at.projectId);
    expect(stored.map((row) => row.cells)).toEqual([...rows, ['1', 'Ada']]);
    expect(stored.map((row) => row.places)).toEqual([...places, [], null]);
    expect(stored.map((row) => row.no)).toEqual([1, 2, 3, 4, 5]);
    expect(await stagedIn(at.projectId)).toMatchObject([{ rows: 5 }]);
  });

  it('a row whose id comes again replaces the old one in its place, also twice in a page', async () => {
    const at = await reading();
    await begin(at, 'people');
    // Ids that a list of the database could take for something else.
    const [a, b, c, d] = ['i:1', 'NULL', 'i:{"a,\\b"}', 'i:4'] as const;
    const time = '2026-12-01T10:00:00.123456Z';
    await page(at, 'people', [['a'], ['b'], ['c']], {
      readIds: [a, b, c],
      changedAt: [time, null, '2026-12-01T10:00:00+02:00'],
      places: [[{ place: 1, from: 'text' }], null, null],
    });
    const seen = `source_key = read_id, outcome = 'skip', reason = 'x', issues = '[{}]',
      record_id = project_id, result = 'skipped'`;
    await sql(
      ws,
      `update tenant.intake_rows set ${seen} where tenant_id = $1::uuid and project_id = $2::uuid`,
      [at.projectId],
    );
    const answer = await page(at, 'people', [['d'], ['b2'], ['a2', 'long'], ['d2'], ['b3']], {
      readIds: [d, b, a, d, b],
    });
    expect(answer).toMatchObject({ rows: 4 });
    expect(await rowsOf(at.projectId)).toEqual([
      { no: 1, cells: ['a2', 'long'], places: null, readId: a, changedAt: null },
      { no: 2, cells: ['b3'], places: null, readId: b, changedAt: null },
      { no: 3, cells: ['c'], places: null, readId: c, changedAt: '2026-12-01T08:00:00.000000Z' },
      { no: 4, cells: ['d2'], places: null, readId: d, changedAt: null },
    ]);
    // What a preview said of the old rows went with them.
    const judged = await sql(
      ws,
      `select row_no from tenant.intake_rows where tenant_id = $1::uuid and project_id = $2::uuid
          and (source_key is not null or outcome is not null or reason is not null
               or issues <> '[]' or record_id is not null or result is not null)`,
      [at.projectId],
    );
    expect(judged).toEqual([{ row_no: 3 }]);
    await stagedIn(at.projectId);
    await page(at, 'people', [['a']], { readIds: [a], changedAt: [time] });
    expect((await rowsOf(at.projectId))[0]).toMatchObject({ cells: ['a'], changedAt: time });
  });

  it('takes columns that grew at the end; another order or a missing one is an error', async () => {
    const at = await reading();
    await begin(at, 'people');
    await page(at, 'people', [['1', 'Ada']]);
    const grown = [...COLUMNS, 'Phone'];
    await page(at, 'people', [['2', 'Bo', '070']], { columns: grown });
    for (const columns of [COLUMNS, ['Name', 'Id', 'Phone'], ['Id', 'Name', 'Fax', 'Phone'], []]) {
      const refused = page(at, 'people', [], { columns });
      await expect(refused, columns.join()).rejects.toMatchObject({
        issues: [{ path: 'columns', code: 'columns_changed' }],
      });
    }
    expect(await stagedIn(at.projectId)).toMatchObject([{ columns: grown, rows: 2 }]);
    await end(at, 'people');
    await expect(page(at, 'people', [], { columns: grown })).rejects.toMatchObject({
      reason: 'object_ready',
    });
  });

  it('NUL and halves of surrogate pairs leave cells and names; the cells are counted', async () => {
    const at = await reading();
    const raw = ['a\0', 'a', 'b\ud800', '\0'];
    const columns = ['a', 'a_2', 'b\ufffd', 'column_4'];
    await begin(at, 'people', { columns: raw });
    const rows = [
      ['x\0y', 'ok', '\ud83d\ude00', null],
      ['\udc00', '\0', '\\u0000 "\n\u0001', ''],
    ];
    expect(await page(at, 'people', rows, { columns: raw })).toMatchObject({ rows: 2, cleaned: 3 });
    expect(await cellsOf(at.projectId)).toEqual([
      ['xy', 'ok', '\ud83d\ude00', null],
      ['\ufffd', '', '\\u0000 "\n\u0001', ''],
    ]);
    // The names as they are stored are the same columns, and one more may follow.
    await page(at, 'people', [], { columns });
    await page(at, 'people', [], { columns: [...raw, 'a'] });
    expect(await stagedIn(at.projectId)).toMatchObject([{ columns: [...columns, 'a_3'] }]);
  });

  it('holds the project to its rows: at the limit, over it, and with replaced rows', async () => {
    const at = await reading();
    const limits = { 'intake.rows': 4 };
    await begin(at, 'one');
    await begin(at, 'two');
    await page(at, 'one', [['a'], ['b']], { readIds: ['1', '2'], limits });
    const over = { refused: 'too_many_rows' };
    expect(await page(at, 'two', [['a'], ['b'], ['c']], { limits })).toEqual(over);
    expect(await page(at, 'two', [['a'], ['b']], { limits })).toMatchObject({ rows: 2 });
    expect(await page(at, 'two', [['c']], { limits })).toEqual(over);
    // A row that comes again is no new row; one new row among them is one too many.
    const again = { readIds: ['2', '1', '2'], limits };
    expect(await page(at, 'one', [['x'], ['y'], ['z']], again)).toMatchObject({ rows: 2 });
    const oneMore = { readIds: ['2', '3'], limits, columns: [...COLUMNS, 'New'] };
    expect(await page(at, 'one', [['no'], ['no']], oneMore)).toEqual(over);
    expect(await cellsOf(at.projectId)).toEqual([['y'], ['z']]);
    expect(await stagedIn(at.projectId)).toMatchObject([
      { columns: COLUMNS, rows: 2 },
      { rows: 2 },
    ]);
    // A table that is read anew makes room.
    await begin(at, 'two');
    expect(await page(at, 'one', [['c'], ['d']], { readIds: ['3', '4'], limits })).toMatchObject({
      rows: 4,
    });
  });

  it('a limit of 0 refuses every row and every byte', async () => {
    const at = await reading();
    await begin(at, 'one');
    for (const [key, refused] of [
      ['intake.rows', 'too_many_rows'],
      ['intake.staged_bytes', 'too_many_bytes'],
    ] as const) {
      expect(await page(at, 'one', [['a']], { limits: { [key]: 0 } }), key).toEqual({ refused });
    }
    expect(await cellsOf(at.projectId)).toEqual([]);
  });

  it('holds the project to its bytes, `places` among them', async () => {
    const at = await reading();
    await begin(at, 'one');
    await begin(at, 'two');
    // `["…"]` is 4 bytes more than its cell, and `å` is two bytes.
    const limits = { 'intake.staged_bytes': 100 };
    expect(await page(at, 'one', [['å'.repeat(18)]], { readIds: ['1'], limits })).toMatchObject({
      bytes: 40,
    });
    const over = { refused: 'too_many_bytes' };
    expect(await page(at, 'two', [['x'.repeat(28)], ['x'.repeat(25)]], { limits })).toEqual(over);
    expect(await cellsOf(at.projectId, 2)).toEqual([]);
    expect(await page(at, 'two', [['x'.repeat(28)], ['x'.repeat(24)]], { limits })).toMatchObject({
      bytes: 60,
    });
    // Replaced, the old bytes count no more: 40 again, then one too many.
    const again = { readIds: ['1'], limits };
    expect(await page(at, 'one', [['x'.repeat(36)]], again)).toMatchObject({ rows: 1, bytes: 40 });
    expect(await page(at, 'one', [['y'.repeat(37)]], again)).toEqual(over);
    expect(await cellsOf(at.projectId)).toEqual([['x'.repeat(36)]]);
    await begin(at, 'two');
    const places = [[{ place: 1, from: 'text' }]]; // [{"from": "text", "place": 1}]
    expect(await page(at, 'two', [['x']], { places, limits })).toMatchObject({ bytes: 5 + 30 });
    await stagedIn(at.projectId);
  });

  it('works for the active run of the project alone', async () => {
    const at = await reading();
    const other = await reading();
    await begin(at, 'people');
    await begin(other, 'people');
    const mixed = { projectId: at.projectId, runId: other.runId };
    await expect(page(mixed, 'people', [['1']])).rejects.toThrow('not found');
    await expect(begin(mixed, 'people')).rejects.toThrow('not found');
    await expect(begin({ ...at, projectId: newId() }, 'people')).rejects.toThrow('not found');
    await expect(page(at, 'unknown', [['1']])).rejects.toThrow('not found');
    await set('runs', at.runId, `state = 'paused'`);
    await page(at, 'people', [['1']]);
    await cancelRun(db, actor(), ws.members.admin.userId, at.projectId, at.runId);
    const ended = { reason: 'run_ended' };
    const info = { ...at, kind: 'fields', object: '', seq: 1, items: [] } as const;
    const calls = [
      () => page(at, 'people', [['2']]),
      () => begin(at, 'people'),
      () => end(at, 'people'),
      () => inChange(ws, (tx) => addSourceInfo(tx, info)),
    ];
    for (const write of calls) await expect(write()).rejects.toMatchObject(ended);
    // Nor when another run of the project goes on.
    await newRun(at.projectId);
    await expect(page(at, 'people', [['2']])).rejects.toMatchObject(ended);
    expect(await cellsOf(at.projectId)).toEqual([['1']]);
  });

  it('two calls at once: every row, number and table once', async () => {
    const at = await reading();
    const [one, two] = await Promise.all([begin(at, 'one'), begin(at, 'two'), begin(at, 'one')]);
    expect([one.objectNo, two.objectNo].sort()).toEqual([1, 2]);
    const readIds = ['1', '2', '3'];
    await Promise.all([
      page(at, 'one', [['a'], ['b'], ['c']], { readIds }),
      page(at, 'one', [['a'], ['b'], ['c']], { readIds }),
      page(at, 'two', [['x'], ['y']]),
      page(at, 'two', [['x'], ['y']]),
    ]);
    expect(await stagedIn(at.projectId)).toHaveLength(2);
    const numbers = async (no: number) => (await rowsOf(at.projectId, no)).map((row) => row.no);
    expect(await numbers(one.objectNo)).toEqual([1, 2, 3]);
    expect(await numbers(two.objectNo)).toEqual([1, 2, 3, 4]);
    // The limit is asked under the same lock.
    const limits = { 'intake.rows': 8 };
    const last = await Promise.all([1, 2].map(() => page(at, 'two', [['z']], { limits })));
    expect(last.filter((answer) => 'refused' in answer)).toHaveLength(1);
  });

  it('refuses a page whose parts do not fit each other', async () => {
    const at = await reading();
    await begin(at, 'people');
    const rows = [['1'], ['2']];
    const wrong: [string, string[][], Partial<StagePage>][] = [
      ['too many rows', Array(STAGE_PAGE_ROWS + 1).fill(['1']), {}],
      ['a row too long', [['1', '2', '3']], {}],
      ['ids for some rows', rows, { readIds: ['1'] }],
      ['an empty id', rows, { readIds: ['1', ''] }],
      ['an id with NUL', rows, { readIds: ['1', 'a\0'] }],
      ['times for some rows', rows, { changedAt: [null] }],
      ['no time', rows, { changedAt: [null, 'yesterday'] }],
      ['a time without its zone', rows, { changedAt: [null, '2026-12-01T10:00:00'] }],
      ['places for some rows', rows, { places: [null] }],
      ['too many places', rows, { places: [null, [null, null, null]] }],
    ];
    for (const [what, given, more] of wrong) {
      await expect(page(at, 'people', given, more), what).rejects.toThrow(TypeError);
    }
    expect(await cellsOf(at.projectId)).toEqual([]);
  });

  it('writes a full page well within the limit of a transaction', async () => {
    const at = await reading();
    await begin(at, 'full', { columns: Array.from({ length: 10 }, (_, i) => `c${i}`) });
    const columns = Array.from({ length: 10 }, (_, i) => `c${i}`);
    const rows = Array.from({ length: STAGE_PAGE_ROWS }, (_, n) =>
      columns.map((c) => `${c} ${n}`.padEnd(20, '.')),
    );
    const readIds = rows.map((_, n) => `i:${n}`);
    for (const _ of ['new', 'replaced']) {
      const answer = await page(at, 'full', rows, { columns, readIds });
      expect(answer).toMatchObject({ rows: STAGE_PAGE_ROWS });
    }
    await stagedIn(at.projectId);
  }, 20_000);
});

describe('endObject', () => {
  it('sets profiles from the first 1,000 rows, the signature and `ready`', async () => {
    const at = await reading();
    await begin(at, 'people', { columns: ['Id'] });
    const mail = (n: number) => [`x${n}`, `p${n}@example.test`];
    const rows = Array.from({ length: 1000 }, (_, n) => (n % 2 ? mail(n) : [`x${n}`]));
    await page(at, 'people', [...rows, ...Array(100).fill(['same', 'no mail'])], {
      columns: ['Id', 'E-mail'],
    });
    expect(await end(at, 'people')).toEqual({ state: 'ready', rows: 1100 });
    expect(await stagedIn(at.projectId)).toMatchObject([{ rows: 1100, state: 'ready' }]);
    const [stored] = await sql<{ signature: string; profiles: unknown }>(
      ws,
      `select signature, profiles from tenant.intake_objects
        where tenant_id = $1::uuid and project_id = $2::uuid`,
      [at.projectId],
    );
    expect(stored?.signature).toBe(signatureHash('e mail\nid'));
    expect(stored?.profiles).toMatchObject([
      { index: 0, name: 'Id', filled: 1000, kind: 'identifier' },
      { index: 1, name: 'E-mail', filled: 500, kind: 'email' },
    ]);
    // A second end changes nothing.
    expect(await end(at, 'people')).toEqual({ state: 'ready', rows: 1100 });
    await expect(end(at, 'unknown')).rejects.toThrow('not found');
  });

  it('a table marked stale while it was read stays so, until it is begun again', async () => {
    const at = await reading();
    await begin(at, 'people');
    await page(at, 'people', [['1', 'Ada']]);
    await inChange(ws, markStagingStale);
    await expect(page(at, 'people', [['2', 'Bo']])).rejects.toMatchObject({
      reason: 'object_stale',
    });
    expect(await end(at, 'people')).toEqual({ state: 'stale', rows: 1 });
    expect(await stagedIn(at.projectId)).toMatchObject([{ rows: 1, state: 'stale' }]);
    // Its rows count no more, also for a caller that would keep them.
    await begin(at, 'people', { empty: false });
    expect(await stagedIn(at.projectId)).toMatchObject([{ rows: 0, state: 'staging' }]);
  });
});

describe('addSourceInfo', () => {
  it('keeps the five kinds by page, and a page that comes again replaces the old one', async () => {
    const at = await reading();
    const add = (more: Partial<Parameters<typeof addSourceInfo>[1]>) =>
      inChange(ws, (tx) =>
        addSourceInfo(tx, { ...at, kind: 'fields', object: '', seq: 1, items: [], ...more }),
      );
    for (const kind of ['fields', 'pipelines', 'users', 'files', 'deleted'] as const) {
      await add({ kind, items: ['old'] });
    }
    // The names of members come from the source as well: a set of fields by their labels.
    await add({ items: [{ name: 'a\0b', in: ['\ud800', { 'c\0\udc00': 1 }] }], object: 'deals' });
    await add({ items: ['2'], seq: 2 });
    await add({ items: ['new'], seq: 1 });
    const stored = await sql<{ page: string }>(
      ws,
      `select concat_ws(' ', kind, object, seq, items) as page from tenant.intake_source_info
        where tenant_id = $1::uuid and project_id = $2::uuid order by kind, object, seq`,
      [at.projectId],
    );
    expect(stored.map((row) => row.page)).toEqual([
      'deleted  1 ["old"]',
      'fields  1 ["new"]',
      'fields  2 ["2"]',
      'fields deals 1 [{"in": ["\ufffd", {"c\ufffd": 1}], "name": "ab"}]',
      'files  1 ["old"]',
      'pipelines  1 ["old"]',
      'users  1 ["old"]',
    ]);
  });
});

it('every change of staging clears the preview and moves `touched_at`; the log holds no text', async () => {
  const at = await reading();
  const SECRET = 'Zlatan';
  const calls: [string, () => Promise<unknown>][] = [
    ['beginObject', () => begin(at, SECRET, { columns: [SECRET] })],
    ['stagePage', () => page(at, SECRET, [[SECRET]], { columns: [SECRET] })],
    ['endObject', () => end(at, SECRET)],
    ['beginObject again', () => begin(at, SECRET)],
    [
      'addSourceInfo',
      () =>
        inChange(ws, (tx) =>
          addSourceInfo(tx, { ...at, kind: 'users', object: '', seq: 1, items: [SECRET] }),
        ),
    ],
  ];
  for (const [what, write] of calls) {
    await set(
      'projects',
      at.projectId,
      `preview_run_id = id, touched_at = now() - interval '9 days'`,
    );
    await write();
    const [row] = await sql(
      ws,
      `select preview_run_id as preview, touched_at > now() - interval '1 minute' as touched
         from tenant.intake_projects where tenant_id = $1::uuid and id = $2::uuid`,
      [at.projectId],
    );
    expect(row, what).toEqual({ preview: null, touched: true });
  }
  await page(at, SECRET, [[SECRET, SECRET]]).catch(() => {});
  const wrong = page(at, SECRET, [[SECRET]], { columns: ['x', SECRET] });
  await expect(wrong).rejects.toSatisfy(
    (error) => !JSON.stringify([error, `${error}`]).includes(SECRET),
  );
  const log = await logOf(ws, at.projectId);
  expect(log.filter((line) => line.name === 'intake.table.begin')).toEqual([
    {
      log: 'audit',
      name: 'intake.table.begin',
      object: `intake_run ${at.runId}`,
      detail: { ...at, objectNo: 1, done: true, deleted: 0 },
    },
    {
      log: 'audit',
      name: 'intake.table.begin',
      object: `intake_run ${at.runId}`,
      detail: { ...at, objectNo: 1, done: true, deleted: 1 },
    },
  ]);
  expect(JSON.stringify(log)).not.toContain(SECRET);
});

// ---------- through the job ----------

describe('a made-up collector through the job', () => {
  const place = (line: number) => ({ place: { page: 1, line }, from: 'text' });
  const DEALS: MadeUpTable = {
    name: 'deals',
    columns: COLUMNS,
    pages: [
      { rows: [['1', 'One'], ['2']], readIds: ['i:1', 'i:2'] },
      // A page the source gives twice, one of its rows changed meanwhile.
      {
        rows: [
          ['2', 'Two'],
          ['1', 'One'],
        ],
        readIds: ['i:2', 'i:1'],
      },
      { rows: [['3', 'Three', 'x']], readIds: ['i:3'], columns: [...COLUMNS, 'Note'] },
    ],
  };
  const CARDS: MadeUpTable = {
    name: 'cards',
    columns: ['Name', 'Phone'],
    pages: [
      { rows: [['Ada'], ['Bo', '070']], readIds: null, places: [[place(1)], [null, place(2)]] },
      { rows: [['Cy']], readIds: null, places: [null] },
    ],
  };
  /** What both tables are read into, whatever happened on the way. */
  async function expectStaged(projectId: string, what = ''): Promise<void> {
    expect(await stagedIn(projectId), what).toMatchObject([
      { no: 1, key: 'deals', columns: [...COLUMNS, 'Note'], rows: 3, state: 'ready' },
      { no: 2, key: 'cards', columns: ['Name', 'Phone'], rows: 3, state: 'ready' },
    ]);
    expect(await rowsOf(projectId, 1), what).toMatchObject([
      { no: 1, cells: ['1', 'One'], readId: 'i:1' },
      { no: 2, cells: ['2', 'Two'], readId: 'i:2' },
      { no: 3, cells: ['3', 'Three', 'x'], readId: 'i:3' },
    ]);
    expect(await rowsOf(projectId, 2), what).toMatchObject([
      { no: 1, cells: ['Ada'], places: [place(1)] },
      { no: 2, cells: ['Bo', '070'], places: [null, place(2)] },
      { no: 3, cells: ['Cy'], places: null },
    ]);
  }

  const startRun = (projectId: string) =>
    startCollect(db, actor(), ws.members.admin.userId, projectId);
  const runAll = async () =>
    (await runJobsUntilIdle({ tenantIds: [ws.tenantId] }))
      .filter((r) => r.job === COLLECT_JOB)
      .map((r) => r.outcome);
  async function fileProject(): Promise<string> {
    const projectId = await project();
    await addSource(db, actor(), { projectId, name: 'a.csv', bytes: bytesOf('a'), limits: {} });
    return projectId;
  }
  const stateOf = async (runId: string) =>
    (
      await sql(
        ws,
        `select state, error_code as error from tenant.intake_runs
          where tenant_id = $1::uuid and id = $2::uuid`,
        [runId],
      )
    )[0];
  /** Runs `fn` with `collector` for the projects of files. */
  async function using(collector: Collector, fn: () => Promise<void>): Promise<void> {
    const undo = registerCollector('files', collector);
    try {
      await fn();
    } finally {
      undo();
      options.sliceMs = 0;
    }
  }

  it('pages, one repeated, a pause, going on: every row once; and the same when read again', async () => {
    let signedOut = true;
    const collector = tablesCollector({
      tables: [DEALS, CARDS],
      before: (t, n) =>
        t === 0 && n === 2 && signedOut ? { state: 'paused', code: 'sign_in' } : undefined,
    });
    await using(collector, async () => {
      const projectId = await fileProject();
      const runId = await startRun(projectId);
      await runAll();
      expect(await stateOf(runId)).toEqual({ state: 'paused', error: 'sign_in' });
      expect(await stagedIn(projectId)).toMatchObject([{ rows: 2, state: 'staging' }]);
      signedOut = false;
      expect(await startRun(projectId)).toBe(runId);
      await runAll();
      expect(await stateOf(runId)).toEqual({ state: 'done', error: null });
      await expectStaged(projectId);
      await startRun(projectId);
      await runAll();
      await expectStaged(projectId, 'read again');
    });
  });

  it('a kill between any two commits changes nothing of the end', async () => {
    options.sliceMs = 60_000; // the whole reading in one run of the job, when nothing kills it
    let commits = 0;
    let killAt = 0;
    const collector = tablesCollector({
      tables: [DEALS, CARDS],
      committed: () => {
        if (++commits === killAt) throw new Error('killed');
      },
    });
    await using(collector, async () => {
      const total = DEALS.pages.length + CARDS.pages.length + 2;
      for (killAt = 0; killAt <= total; killAt++) {
        commits = 0;
        const projectId = await fileProject();
        const runId = await startRun(projectId);
        expect(await runAll(), `at ${killAt}`).toEqual(killAt ? ['failed', 'done'] : ['done']);
        if (killAt === 0) expect(commits).toBe(total);
        expect(await stateOf(runId)).toEqual({ state: 'done', error: null });
        await expectStaged(projectId, `killed after commit ${killAt}`);
      }
    });
  }, 30_000);

  it("the collector gets the workspace's limits", async () => {
    await setLimits({ 'intake.rows': 5 });
    try {
      await using(tablesCollector({ tables: [DEALS, CARDS] }), async () => {
        const projectId = await fileProject();
        const runId = await startRun(projectId);
        await runAll();
        expect(await stateOf(runId)).toEqual({ state: 'failed', error: 'too_many_rows' });
        expect(await stagedIn(projectId)).toMatchObject([
          { rows: 3, state: 'ready' },
          { rows: 2, state: 'staging' },
        ]);
      });
    } finally {
      await setLimits({});
    }
  });
});
