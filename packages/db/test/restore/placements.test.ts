// What a trigger narrows and not a revoke (migration 3812; finding TS10A-F3): `erp_admin` holds all
// rights on the placements of record types, their column rows and the notes of a move, and on the
// old record tables; the triggers of 3301 and the guard of 0255 let `erp_migrator` pass, and the
// restore functions run as it. In every tenant database of the run: through restore_stage_put and
// restore_swap `erp_admin` reaches none of them (the old tables: of a workspace in the layout
// `split`, by its own row or by the default of its database), and a restore works as before.
//
// Every page and every swap is made as erp_admin; rows are made and read as the migrator.
import { afterAll, describe, expect, it } from 'vitest';
import type { SqlRunner, TestTenant } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { revertTenantRecords } from '../../src/records-split.ts';
import { RESTORE_SWAP_SQL as SWAP } from '../../src/restore.ts';
import { recordStorageDefault, setRecordStorage } from '../../src/storage.ts';
import { TENANT_TABLES } from '../../src/tenant-tables.ts';
import {
  createTestTenant,
  purgeTenant,
  tenantDatabases,
  testRecordLayout,
  withConn,
} from '../../src/testing.ts';
import { insertSql, inTenant, tbl } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';

const DBS = tenantDatabases();
const PUT = `select tenant_fn.restore_stage_put($1::uuid, $2::uuid, $3::text, $4::int4,
  $5::text[], $6::text::jsonb) as n`;
const PLACEMENTS = 'record_type_placements';
const COLUMNS = 'record_type_columns';
const NOTES = 'record_type_move_dirty';
const MOVE_TABLES = [PLACEMENTS, COLUMNS, NOTES];
const OLD_TABLES = ['records', 'record_index'];
const LEFT = { deleted: 0, inserted: 0 };
const HOOK_MS = 120_000;

type JsonRow = Record<string, unknown>;
type Counts = Record<string, { deleted: number; inserted: number }>;
/** One table of a swap: its staged rows, and the merged columns when it goes as a merge. */
interface Page {
  table: string;
  rows: JsonRow[];
  merge?: string[];
}

const created: string[] = [];
afterAll(async () => {
  for (const id of created) await purgeTenant(id);
}, HOOK_MS);

async function tenantIn(
  database: string,
  layout: 'legacy' | 'copying' | 'split' | null,
): Promise<TestTenant> {
  const t = await createTestTenant({ database });
  created.push(t.tenantId);
  await setRecordStorage(t.tenantId, layout);
  return t;
}

/** Committed work of the migrator behind the tenant. */
const asOwner = <T>(t: TestTenant, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  inTenant('migrator', t.target, t.tenantId, fn, true);

async function insertRow(c: SqlRunner, table: string, row: JsonRow): Promise<void> {
  const { text, params } = insertSql(table, row as Parameters<typeof insertSql>[1]);
  await c.query(text, params);
}

/** One row of every factory of tenant-rows.ts; a row whose key is there already is left out. */
async function seedAll(c: SqlRunner, tenantId: string, except: readonly string[] = []) {
  for (const [table, factory] of Object.entries(tenantRows)) {
    if (except.includes(table)) continue;
    const made = factory(tenantId);
    for (const p of [...(made.parents ?? []), { table, row: made.row }]) {
      await c.query('savepoint seed');
      try {
        await insertRow(c, p.table, p.row);
        await c.query('release savepoint seed');
      } catch (error) {
        if ((error as { code?: string }).code !== '23505') throw error;
        await c.query('rollback to savepoint seed');
      }
    }
  }
}

/** The tenant's rows of a table as JSON, in a fixed order. */
const rowsOf = async (c: SqlRunner, table: string): Promise<JsonRow[]> =>
  (
    await c.query<{ r: JsonRow }>(
      `select to_jsonb(t) as r from ${tbl(table)} t order by to_jsonb(t)::text`,
    )
  ).map((x) => x.r);

/** The very row versions of the tenant in the tables: place, writer and content. */
async function versionsOf(c: SqlRunner, tables: readonly string[]): Promise<string[]> {
  const out: string[] = [];
  for (const table of tables) {
    const rows = await c.query<{ r: string }>(
      `select t.ctid::text || '|' || t.xmin::text || '|' || t::text as r from ${tbl(table)} t
        order by 1`,
    );
    out.push(...rows.map((x) => `${table}: ${x.r}`));
  }
  return out;
}

/** The columns of a table that can be written, in their order. */
async function columnsOf(c: SqlRunner, table: string): Promise<string[]> {
  const [row] = await c.query<{ columns: string[] }>(
    `select array_agg(a.attname::text order by a.attnum) as columns from pg_attribute a
      where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped`,
    [`tenant.${table}`],
  );
  return row?.columns ?? [];
}

/** Stages the pages and swaps them, in the open transaction of erp_admin. */
async function restore(c: SqlRunner, tenantId: string, pages: readonly Page[]): Promise<Counts> {
  const run = newId();
  for (const { table, rows } of pages) {
    const known = await columnsOf(c, table);
    // The columns the rows name; a column no row names keeps its default.
    const named = known.filter((x) => rows.length === 0 || rows.some((r) => x in r));
    await c.query(PUT, [tenantId, run, table, 0, named, JSON.stringify(rows)]);
  }
  const merge = pages.filter((p) => p.merge);
  const [row] = await c.query<{ result: Counts }>(SWAP, [
    tenantId,
    run,
    pages.filter((p) => !p.merge).map((p) => p.table),
    JSON.stringify(Object.fromEntries(merge.map((p) => [p.table, p.merge]))),
  ]);
  return row?.result ?? {};
}

/** What a try answered: the counts of the swap or the code it was refused with, and its rows. */
interface Tried {
  result: Counts | string;
  changed: string[];
}

/** A try that is rolled back: what the swap answered, and the rows it changed. */
async function tried(t: TestTenant, page: Page): Promise<Tried> {
  return inTenant('admin', t.target, t.tenantId, async (c) => {
    const before = await versionsOf(c, [page.table]);
    await c.query('savepoint try');
    let result: Counts | string;
    try {
      result = await restore(c, t.tenantId, [page]);
    } catch (error) {
      await c.query('rollback to savepoint try');
      result = (error as Error).message;
    }
    const after = await versionsOf(c, [page.table]);
    return {
      result,
      changed: [
        ...before.filter((x) => !after.includes(x)).map((x) => `gone ${x}`),
        ...after.filter((x) => !before.includes(x)).map((x) => `new ${x}`),
      ],
    };
  });
}

const tableName = (): string => `rt_m_${newId().replaceAll('-', '')}${'0'.repeat(8)}`;

describe('the restore functions and what a trigger narrows (migration 3812)', () => {
  it('the restore functions cannot make, change or delete a placement or a column row', async () => {
    for (const db of DBS) {
      const t = await tenantIn(db.id, testRecordLayout());
      const tenant_id = t.tenantId;
      const moved = { tenant_id, type_id: newId(), state: 'moved', table_name: tableName() };
      const flagged = { tenant_id, type_id: newId(), state: 'flagged' };
      const live = { tenant_id, type_id: moved.type_id, field_id: newId(), kind: 'text' };
      const asked = { tenant_id, type_id: flagged.type_id, field_id: newId(), kind: 'numeric' };
      const note = { tenant_id, seq: 7, type_id: moved.type_id, id: newId() };
      await asOwner(t, async (c) => {
        await insertRow(c, PLACEMENTS, moved);
        await insertRow(c, PLACEMENTS, flagged);
        await insertRow(c, COLUMNS, { ...live, state: 'live', index_state: 'ready' });
        await insertRow(c, COLUMNS, { ...asked, state: 'requested' });
        await insertRow(c, NOTES, note);
      });
      const attempts: [string, string, JsonRow[], string[]][] = [
        ['a forged moved row', PLACEMENTS, [{ ...moved, type_id: newId() }], []],
        [
          'a flagged row made moved',
          PLACEMENTS,
          [{ ...moved, type_id: flagged.type_id }],
          ['state', 'table_name'],
        ],
        [
          'another table',
          PLACEMENTS,
          [{ ...moved, table_name: `rt_m_${'f'.repeat(40)}` }],
          ['table_name'],
        ],
        ['an empty page over a moved placement', PLACEMENTS, [], ['state']],
        ['a live column', COLUMNS, [{ ...live, field_id: newId(), state: 'live' }], []],
        [
          'a requested column made live',
          COLUMNS,
          [{ ...asked, state: 'requested', index_state: 'ready' }],
          ['index_state'],
        ],
        ['an empty page over a live column', COLUMNS, [], ['state']],
        ['a forged note', NOTES, [{ ...note, seq: 8, id: newId() }], []],
        ['an empty page over a note', NOTES, [], ['id']],
      ];
      const seen: Record<string, unknown> = {};
      const asLeft: Record<string, unknown> = {};
      for (const [label, table, rows, merge] of attempts) {
        for (const [form, page] of [
          ['replaced', { table, rows }],
          ['merged', { table, rows, merge }],
        ] as const) {
          seen[`${label}, ${form}`] = await tried(t, page);
          asLeft[`${label}, ${form}`] = { result: { [table]: LEFT }, changed: [] };
        }
      }
      expect(seen, db.id).toEqual(asLeft);
      // Control: the rows are there, and each table names a right erp_admin holds by itself.
      await inTenant('admin', t.target, tenant_id, async (c) => {
        expect(await versionsOf(c, MOVE_TABLES), db.id).toHaveLength(5);
        const [may] = await c.query<{ all: boolean }>(
          `select bool_and(has_table_privilege(format('tenant.%I', x), 'INSERT')
                       and has_table_privilege(format('tenant.%I', x), 'DELETE')) as all
             from unnest($1::text[]) x`,
          [MOVE_TABLES],
        );
        expect(may?.all, db.id).toBe(true);
      });
    }
  });

  /** The rows of a workspace whose records are in the new tables, with copies in the old ones. */
  async function seedOldAndNew(t: TestTenant) {
    const tenant_id = t.tenantId;
    const type_id = newId();
    const field_id = newId();
    const [both, oldOnly, forged] = [newId(), newId(), newId()];
    const record = (id: string, version: number, n: string) => ({
      tenant_id,
      id,
      type_id,
      version,
      data: { n },
    });
    const index = (record_id: string, v_num: number) => ({
      tenant_id,
      type_id,
      record_id,
      field_id,
      v_num,
    });
    await asOwner(t, async (c) => {
      await insertRow(c, 'records', record(both, 1, 'old copy'));
      await insertRow(c, 'records', record(oldOnly, 1, 'old only'));
      await insertRow(c, 'record_index', index(both, 1));
      await insertRow(c, 'record_index', index(oldOnly, 1));
      await insertRow(c, 'records_v2', record(both, 3, 'new'));
      await insertRow(c, 'record_index_v2', index(both, 3));
    });
    return {
      ids: { both, oldOnly, forged },
      records: [
        record(both, 99, 'forged'),
        record(oldOnly, 99, 'forged'),
        record(forged, 1, 'forged'),
      ],
      index: [index(both, 99), index(oldOnly, 99), index(forged, 99)],
    };
  }
  type Seeded = Awaited<ReturnType<typeof seedOldAndNew>>;

  /** The old tables as short lines: which record, its version and its value. */
  const oldRows = (t: TestTenant, ids: Seeded['ids']): Promise<string[]> =>
    inTenant('migrator', t.target, t.tenantId, async (c) => {
      const nameOf = (id: unknown) =>
        Object.entries(ids).find(([, x]) => x === id)?.[0] ?? String(id);
      return [
        ...(await rowsOf(c, 'records')).map(
          (r) => `${nameOf(r.id)} v${r.version} ${(r.data as JsonRow).n}`,
        ),
        ...(await rowsOf(c, 'record_index')).map((r) => `${nameOf(r.record_id)} index ${r.v_num}`),
      ].sort();
    });

  /** Every form of a write to the two old tables, each rolled back. */
  async function triedOnOldTables(t: TestTenant, made: Seeded) {
    const seen: Record<string, unknown> = {};
    for (const [label, page] of Object.entries<Page>({
      'records, forged': { table: 'records', rows: made.records },
      'records, empty': { table: 'records', rows: [] },
      'records, merged': { table: 'records', rows: made.records, merge: ['version'] },
      'record_index, forged': { table: 'record_index', rows: made.index },
      'record_index, empty': { table: 'record_index', rows: [] },
      'record_index, merged': { table: 'record_index', rows: made.index, merge: ['v_num'] },
    })) {
      const { result, changed } = await tried(t, page);
      seen[label] = {
        ...(typeof result === 'string' ? { refused: result } : result[page.table]),
        changed: changed.length,
      };
    }
    return seen;
  }
  const untouched = Object.fromEntries(
    OLD_TABLES.flatMap((table) =>
      ['forged', 'empty', 'merged'].map((form) => [`${table}, ${form}`, { ...LEFT, changed: 0 }]),
    ),
  );
  const replaceBoth = (made: Seeded): Page[] => [
    { table: 'records', rows: made.records },
    { table: 'record_index', rows: made.index },
  ];
  const SEEDED = ['both index 1', 'both v1 old copy', 'oldOnly index 1', 'oldOnly v1 old only'];

  it('the old record tables of a split workspace cannot be written through the restore functions', async () => {
    for (const db of DBS) {
      const t = await tenantIn(db.id, 'split');
      const made = await seedOldAndNew(t);
      const attempts = await triedOnOldTables(t, made);
      // The forged rows once more, committed; then the emergency way back to the old tables.
      const result = await inTenant(
        'admin',
        t.target,
        t.tenantId,
        (c) => restore(c, t.tenantId, replaceBoth(made)),
        true,
      );
      const afterSwap = await oldRows(t, made.ids);
      const revert = await revertTenantRecords(t.tenantId);
      expect(
        {
          attempts,
          result,
          afterSwap,
          previous: revert.previous,
          afterRevert: await oldRows(t, made.ids),
        },
        db.id,
      ).toEqual({
        attempts: untouched,
        result: { records: LEFT, record_index: LEFT },
        afterSwap: SEEDED,
        previous: 'split',
        // The new table's record; the one it lacks counts as removed there.
        afterRevert: ['both index 3', 'both v3 new'],
      });
    }
  });

  it('the same for a workspace without a state row, whose old records survive the revert', async () => {
    for (const db of DBS) {
      const split = (await recordStorageDefault(db.id)) === 'split';
      expect(split, `${db.id}: the default of the run`).toBe(testRecordLayout() === 'split');
      const t = await tenantIn(db.id, null);
      const made = await seedOldAndNew(t);
      const attempts = await triedOnOldTables(t, made);
      const result = await inTenant(
        'admin',
        t.target,
        t.tenantId,
        (c) => restore(c, t.tenantId, replaceBoth(made)),
        true,
      );
      const afterSwap = await oldRows(t, made.ids);
      const revert = await revertTenantRecords(t.tenantId);
      const seen = {
        attempts,
        result,
        afterSwap,
        previous: revert.previous,
        afterRevert: await oldRows(t, made.ids),
      };
      if (split) {
        expect(seen, db.id).toEqual({
          attempts: untouched,
          result: { records: LEFT, record_index: LEFT },
          afterSwap: SEEDED,
          previous: 'split',
          // Not adopted yet: the old record the new table lacks is kept, as it was.
          afterRevert: ['both index 3', 'both v3 new', 'oldOnly index 1', 'oldOnly v1 old only'],
        });
        continue;
      }
      // The database's default is the old layout: the old tables hold the records, so a restore
      // replaces them, and there is nothing to revert.
      const staged = [
        'both index 99',
        'both v99 forged',
        'forged index 99',
        'forged v1 forged',
        'oldOnly index 99',
        'oldOnly v99 forged',
      ];
      const forms = {
        forged: { deleted: 2, inserted: 3, changed: 5 },
        empty: { deleted: 2, inserted: 0, changed: 2 },
        merged: { deleted: 0, inserted: 3, changed: 5 },
      };
      expect(seen, db.id).toEqual({
        attempts: Object.fromEntries(
          OLD_TABLES.flatMap((table) =>
            Object.entries(forms).map(([form, counts]) => [`${table}, ${form}`, counts]),
          ),
        ),
        result: {
          records: { deleted: 2, inserted: 3 },
          record_index: { deleted: 2, inserted: 3 },
        },
        afterSwap: staged,
        previous: 'legacy',
        afterRevert: staged,
      });
    }
  });

  it('a workspace in the old layout gets its old record tables back', async () => {
    // `copying` is the old layout too: the records are still in the old tables.
    for (const db of DBS) {
      for (const layout of ['legacy', 'copying'] as const) {
        const t = await tenantIn(db.id, layout);
        const made = await seedOldAndNew(t);
        const snapshot = await inTenant('migrator', t.target, t.tenantId, async (c) => ({
          records: await rowsOf(c, 'records'),
          record_index: await rowsOf(c, 'record_index'),
        }));
        // Since: one record changed, one gone, one new.
        await asOwner(t, async (c) => {
          await c.query('delete from tenant.record_index');
          await c.query('delete from tenant.records where id = $1::uuid', [made.ids.oldOnly]);
          await c.query(`update tenant.records set version = 2, data = '{"n":"later"}'`);
          await insertRow(c, 'records', made.records[2] as JsonRow);
        });
        expect(await oldRows(t, made.ids)).toEqual(['both v2 later', 'forged v1 forged']);
        const result = await inTenant(
          'admin',
          t.target,
          t.tenantId,
          (c) =>
            restore(c, t.tenantId, [
              { table: 'records', rows: snapshot.records },
              { table: 'record_index', rows: snapshot.record_index },
            ]),
          true,
        );
        expect(result, `${db.id} ${layout}`).toEqual({
          records: { deleted: 2, inserted: 2 },
          record_index: { deleted: 0, inserted: 2 },
        });
        const after = await inTenant('migrator', t.target, t.tenantId, async (c) => ({
          records: await rowsOf(c, 'records'),
          record_index: await rowsOf(c, 'record_index'),
        }));
        expect(after, `${db.id} ${layout}`).toEqual(snapshot);
      }
    }
  });

  it('a swap that names them restores every other table', async () => {
    const left = [...MOVE_TABLES, ...OLD_TABLES];
    // What the engine puts back (`restore`), without the two old tables of a split workspace.
    const others = Object.keys(tenantRows)
      .filter((name) => TENANT_TABLES[name]?.restore === 'restore' && !OLD_TABLES.includes(name))
      .sort();
    expect(others).toEqual(expect.arrayContaining(['records_v2', 'record_index_v2', 'files']));
    for (const db of DBS) {
      const t = await tenantIn(db.id, 'split');
      await asOwner(t, (c) => seedAll(c, t.tenantId));
      const contents = (tables: readonly string[]) =>
        inTenant('migrator', t.target, t.tenantId, async (c) => {
          const out: Record<string, JsonRow[]> = {};
          for (const table of tables) out[table] = await rowsOf(c, table);
          return out;
        });
      const snapshot = await contents([...others, ...left, 'storage_state']);
      // Since: another row in every table that can hold two; the layout is as it was.
      await asOwner(t, (c) => seedAll(c, t.tenantId, ['storage_state']));
      const live = await contents(others);
      const grown = others.filter((x) => (live[x]?.length ?? 0) > (snapshot[x]?.length ?? 0));
      expect(grown, db.id).toEqual(
        expect.arrayContaining(['records_v2', 'record_index_v2', 'files']),
      );
      const leftBefore = await inTenant('migrator', t.target, t.tenantId, (c) =>
        versionsOf(c, left),
      );

      const result = await inTenant(
        'admin',
        t.target,
        t.tenantId,
        (c) =>
          restore(
            c,
            t.tenantId,
            Object.entries(snapshot).map(([table, rows]) => ({ table, rows })),
          ),
        true,
      );
      expect(result, db.id).toEqual({
        ...Object.fromEntries(
          others.map((x) => [x, { deleted: live[x]?.length, inserted: snapshot[x]?.length }]),
        ),
        ...Object.fromEntries([...left, 'storage_state'].map((x) => [x, LEFT])),
      });
      const restored = await contents(others);
      for (const x of others) expect([x, restored[x]], db.id).toEqual([x, snapshot[x]]);
      const leftAfter = await inTenant('migrator', t.target, t.tenantId, (c) =>
        versionsOf(c, left),
      );
      expect(leftAfter, db.id).toEqual(leftBefore);
      expect(leftBefore.length, db.id).toBeGreaterThanOrEqual(2 * left.length);
    }
  });

  it('the purge still deletes them', async () => {
    for (const db of DBS) {
      for (const layout of ['split', null] as const) {
        const t = await tenantIn(db.id, layout);
        await seedOldAndNew(t);
        const type_id = newId();
        const tenant_id = t.tenantId;
        await asOwner(t, async (c) => {
          await insertRow(c, PLACEMENTS, {
            tenant_id,
            type_id,
            state: 'moved',
            table_name: tableName(),
          });
          await insertRow(c, COLUMNS, {
            tenant_id,
            type_id,
            field_id: newId(),
            kind: 'text',
            state: 'live',
          });
          await insertRow(c, NOTES, { tenant_id, seq: 1, type_id, id: newId() });
        });
        const counts = () =>
          inTenant('migrator', t.target, tenant_id, async (c) => {
            const out: Record<string, number> = {};
            for (const table of [...MOVE_TABLES, ...OLD_TABLES]) {
              out[table] = (await rowsOf(c, table)).length;
            }
            return out;
          });
        expect(await counts(), `${db.id} ${layout}`).toEqual({
          [PLACEMENTS]: 1,
          [COLUMNS]: 1,
          [NOTES]: 1,
          records: 2,
          record_index: 2,
        });
        await withConn('admin', t.target, async (c) => {
          await c.query('select tenant_fn.close_tenant_writes($1::uuid)', [tenant_id]);
          await c.query('select tenant_fn.purge_tenant($1::uuid)', [tenant_id]);
        });
        expect(Object.values(await counts()), `${db.id} ${layout}`).toEqual([0, 0, 0, 0, 0]);
      }
    }
  });
});
