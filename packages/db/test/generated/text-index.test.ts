// TS10BS13: the column index of a text holds its first 200 characters (design
// docs/design/part-33.md 2.5, docs/DECISIONS.md), so a long value never makes a save fail. On
// scratch databases of this file alone: it builds indexes concurrently, and on the shared `moved`
// such a build and an open transaction of another file wait for each other (again.test.ts).
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { applyGeneratedMigrations } from '../../src/generated/apply.ts';
import { fieldColumn, type TypeTablePlan } from '../../src/generated/plan.ts';
import { type RenderedMigration, renderIndex } from '../../src/generated/render.ts';
import { GeneratedReplayError, replayGeneratedMigrations } from '../../src/generated/replay.ts';
import { newId } from '../../src/id.ts';
import { withConn } from '../../src/testing.ts';
import {
  asMovedTenant,
  deleteMovedTenants,
  ensureMoved,
  generatedTablesIn,
  movedPlatformRow,
  movedTenant,
  requestPlanChange,
  type ScratchTenantDatabase,
  scratchTenantDatabase,
  seedPlanned,
  tableShape,
} from './support.ts';

const SCRATCH_PREFIX = 'erp_t10a_text_';
/** The target of the replay; neither prefix begins with the other. */
const REPLAY_PREFIX = 'erp_t10a_textto_';

let source: ScratchTenantDatabase | undefined;
let target: ScratchTenantDatabase | undefined;
const src = (): ScratchTenantDatabase => source as ScratchTenantDatabase;
const dst = (): ScratchTenantDatabase => target as ScratchTenantDatabase;
const tenants: string[] = [];

type Column = TypeTablePlan['columns'][number];
const text = (indexed: boolean, sorted = false): Column => ({
  fieldId: newId(),
  kind: 'text',
  text: sorted,
  indexed,
});

interface Type {
  tenantId: string;
  plan: TypeTablePlan;
  table: string;
}

const sql = <T = Record<string, unknown>>(query: string, params: unknown[] = [], on = src()) =>
  withConn('migrator', on.target, (c) => c.query<T>(query, params), on.env);
const asTenant = <T>(type: Type, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  asMovedTenant(type.tenantId, fn, src().target, src().env);
const run = (type: Type) =>
  applyGeneratedMigrations({
    env: src().env,
    tenantIds: [type.tenantId],
    log: () => {},
    retryPauseMs: 50,
  });
const NOTHING = { applied: [], failed: [] };

async function planned(columns: Column[]): Promise<Type> {
  const tenantId = await movedTenant(src().id);
  tenants.push(tenantId);
  const plan: TypeTablePlan = { v: 1, typeId: newId(), columns };
  return { tenantId, plan, table: await seedPlanned(tenantId, plan, src().target, src().env) };
}

async function created(columns: Column[]): Promise<Type> {
  const type = await planned(columns);
  expect(await run(type)).toEqual({ applied: [`g_${type.table}_create_1`], failed: [] });
  return type;
}

/** The type with every field indexed: asked of the phase, not built yet. */
async function indexAsked(type: Type): Promise<Type> {
  const columns = type.plan.columns.map((c) => ({ ...c, indexed: true }));
  const plan = { ...type.plan, columns };
  await requestPlanChange(type.tenantId, plan, src().target, src().env);
  return { ...type, plan };
}

/** One record per value of the type's first field; answers their ids. */
async function save(type: Type, values: string[]): Promise<string[]> {
  const column = fieldColumn((type.plan.columns[0] as Column).fieldId);
  const ids = values.map(() => newId());
  await asTenant(type, (c) =>
    c.query(
      `insert into tenant."${type.table}" (tenant_id, id, type_id, "${column}")
       select $1::uuid, v.id, $2::uuid, v.value from unnest($3::uuid[], $4::text[]) as v (id, value)`,
      [type.tenantId, type.plan.typeId, ids, values],
    ),
  );
  return ids;
}

interface Index {
  name: string;
  def: string;
  oid: number;
  valid: boolean;
}
/** The field indexes of a type's table, named by what follows the table's name. */
const fieldIndexes = async (type: Type): Promise<Index[]> =>
  (
    await sql<Index>(
      `select c.relname::text as name, pg_get_indexdef(c.oid) as def, c.oid::int as oid,
              i.indisvalid as valid
         from pg_index i join pg_class c on c.oid = i.indexrelid
        where i.indrelid = ('tenant.' || $1)::regclass order by 1`,
      [type.table],
    )
  )
    .map((index) => ({ ...index, name: index.name.slice(type.table.length + 1) }))
    .filter((index) => /^i[0-9]/.test(index.name));

const ledger = async (type: Type, on = src()): Promise<string[]> =>
  (
    await sql<{ name: string }>(
      `select name from meta.generated_migrations where tenant_id = $1
        order by substring(name from '[0-9]+$')::int`,
      [type.tenantId],
      on,
    )
  ).map((row) => row.name.slice(`g_${type.table}_`.length));

const runRendered = async (m: RenderedMigration): Promise<void> => {
  await sql(m.sql);
};

/** A web address of `length` random characters: random, so that PostgreSQL cannot compress it. */
const longUrl = (length: number): string => {
  const head = 'https://example.test/';
  return (
    head +
    randomBytes(length)
      .toString('base64url')
      .slice(0, length - head.length)
  );
};
/** Random characters of four bytes each, the longest there are. */
const wideCharacters = (length: number): string =>
  Array.from({ length }, () =>
    String.fromCodePoint(0x20000 + (randomBytes(2).readUInt16BE(0) % 0xa000)),
  ).join('');

beforeAll(async () => {
  await ensureMoved();
  source = await scratchTenantDatabase(SCRATCH_PREFIX);
  target = await scratchTenantDatabase(REPLAY_PREFIX);
}, 120_000);

afterAll(async () => {
  await deleteMovedTenants(tenants);
  await source?.drop();
  await target?.drop();
}, 60_000);

describe('the column index of a text', () => {
  it('a text column is indexed by its first 200 characters: eq and in match it without a collation of its own, but not under row security', async () => {
    const type = await created([text(true)]);
    const column = fieldColumn((type.plan.columns[0] as Column).fieldId);
    expect((await fieldIndexes(type)).map(({ name, def }) => [name, def])).toEqual([
      [
        'i1',
        `CREATE INDEX ${type.table}_i1 ON tenant.${type.table} USING btree ` +
          `(tenant_id, type_id, "left"(${column}, 200), id) WHERE (deleted_at IS NULL)`,
      ],
    ]);
    // Two values with the same first 200 characters, among many others.
    const same = longUrl(200);
    const many = Array.from({ length: 3000 }, () => longUrl(60));
    const values = [`${same}/a`, `${same}/b`, 'short', ...many];
    const ids = await save(type, values);
    await sql(`analyze tenant."${type.table}"`);
    const start = `left("${column}", 200)`;
    const lookups: { match: string; value: unknown; found: unknown[] }[] = [
      { match: `${start} = left($3, 200)`, value: values[0], found: [ids[0], ids[1]] },
      {
        match: `${start} = left($3, 200) and "${column}" = $3`,
        value: values[0],
        found: [ids[0]],
      },
      {
        match:
          `${start} = any (array(select left(x, 200) from unnest($3::text[]) x))` +
          ` and "${column}" = any ($3::text[])`,
        value: [values[1], values[2]],
        found: [ids[1], ids[2]],
      },
    ];
    const statement = (match: string) =>
      `select id::text as id from tenant."${type.table}"
        where tenant_id = $1 and type_id = $2 and deleted_at is null and ${match}`;
    /** The index conditions of a lookup that `_i1` answers. */
    const conditions = async (c: SqlRunner, { match, value }: (typeof lookups)[number]) => {
      const plan = JSON.stringify(
        await c.query(`explain (format json) ${statement(match)}`, [
          type.tenantId,
          type.plan.typeId,
          value,
        ]),
      );
      if (!plan.includes(`"Index Name":"${type.table}_i1"`)) return [];
      return [...plan.matchAll(/"Index Cond":"((?:[^"\\]|\\.)*)"/g)].map((m) => String(m[1]));
    };
    await asTenant(type, async (c) => {
      for (const lookup of lookups) {
        const rows = await c.query<{ id: string }>(statement(lookup.match), [
          type.tenantId,
          type.plan.typeId,
          lookup.value,
        ]);
        expect(rows.map((r) => r.id).sort()).toEqual([...lookup.found].sort());
        // `left` is not leakproof, so the policy is checked first and the comparison is a filter:
        // what the store asks (TS10BS15) needs more than this index (docs/DECISIONS.md, TS10BS13).
        expect((await conditions(c, lookup)).join(' ')).not.toContain('left');
      }
      // The index itself matches, in the column's own collation: seen without row security, as the
      // owner of the table, in a transaction that is undone.
      await c.query('begin');
      try {
        await c.query(`alter table tenant."${type.table}" no force row level security`);
        for (const lookup of lookups) {
          expect((await conditions(c, lookup)).join(' '), lookup.match).toContain('left');
        }
      } finally {
        await c.query('rollback');
      }
    });
  });

  it('a url of 2,000 random characters is saved with the index there', async () => {
    const type = await created([text(true)]);
    const column = fieldColumn((type.plan.columns[0] as Column).fieldId);
    const wide = `https://example.test/${wideCharacters(1979)}`;
    const values = [wide, longUrl(2000), longUrl(200), longUrl(201), ''];
    expect(values.map((v) => [...v].length)).toEqual([2000, 2000, 200, 201, 0]);
    const ids = await save(type, values);
    const stored = await asTenant(type, (c) =>
      c.query<{ id: string; value: string }>(
        `select id::text as id, "${column}" as value from tenant."${type.table}"`,
      ),
    );
    expect(new Map(stored.map((r) => [r.id, r.value]))).toEqual(
      new Map(ids.map((id, i) => [id, values[i]])),
    );
    // The index is built over such values too, not only kept.
    let later = await created([text(false)]);
    await save(later, values);
    later = await indexAsked(later);
    expect(await run(later)).toEqual({ applied: [`g_${later.table}_index_2`], failed: [] });
    // With an index on the whole text the same save fails, so the value is long enough to tell.
    const whole = await created([text(true, true)]);
    await expect(save(whole, [wide])).rejects.toMatchObject({ code: '54000' });
  });

  it('the rendered index is recognised in the catalog and built once: in a table without its ledger row, alone, and at a second run', async () => {
    // Made by the phase, then the ledger and the states as a run stopped before its commit has them.
    const adopted = await created([text(true, true)]);
    const before = await fieldIndexes(adopted);
    expect(before.map((x) => [x.name, x.valid])).toEqual([
      ['i1', true],
      ['i1u', true],
    ]);
    await sql('delete from meta.generated_migrations where tenant_id = $1', [adopted.tenantId]);
    await asTenant(adopted, async (c) => {
      await c.query('delete from tenant.record_type_columns');
      await c.query('delete from tenant.record_type_placements');
    });
    await seedPlanned(adopted.tenantId, adopted.plan, src().target, src().env);
    expect(await run(adopted)).toEqual({ applied: [`g_${adopted.table}_create_1`], failed: [] });
    expect(await fieldIndexes(adopted)).toEqual(before);

    // Built and not recorded, both variants: recorded, not built again.
    const alone = await indexAsked(await created([text(false, true)]));
    const { tenantId, plan } = alone;
    const fieldId = (plan.columns[0] as Column).fieldId;
    await runRendered(renderIndex({ tenantId, plan, fieldId, n: 1 }));
    await runRendered(renderIndex({ tenantId, plan, fieldId, n: 1, variant: 'sort' }));
    const built = await fieldIndexes(alone);
    expect(built.map((x) => x.name)).toEqual(['i1', 'i1u']);
    expect(await run(alone)).toEqual({
      applied: [`g_${alone.table}_index_2`, `g_${alone.table}_index_3`],
      failed: [],
    });
    expect(await fieldIndexes(alone)).toEqual(built);
    await movedPlatformRow(tenantId, plan.typeId, 'created');
    expect(await run(alone)).toEqual(NOTHING);
    expect(await fieldIndexes(alone)).toEqual(built);
    expect(await ledger(alone)).toEqual(['create_1', 'index_2', 'index_3']);

    // One on the whole text under that name is another index: refused, not taken for it.
    const other = await indexAsked(await created([text(false)]));
    const column = fieldColumn((other.plan.columns[0] as Column).fieldId);
    await sql(
      `create index "${other.table}_i1" on tenant."${other.table}"
         (tenant_id, type_id, "${column}", id) where deleted_at is null`,
    );
    expect(await run(other)).toEqual({
      applied: [],
      failed: [{ name: `g_${other.table}_index_2`, error: 'index_mismatch' }],
    });
  });

  it('a replay on another database accepts it, and refuses one on a column no earlier row added', async () => {
    const replay = (type: Type) =>
      replayGeneratedMigrations({
        tenantId: type.tenantId,
        from: src().env,
        to: dst().env[`MIGRATOR_TENANT_DATABASE_URL_${dst().id.toUpperCase()}`] as string,
        log: () => {},
      });
    // One text indexed in its `create`, one by an `index` of its own.
    const first = await created([text(true), text(false)]);
    const type = await indexAsked(first);
    expect(await run(type)).toEqual({ applied: [`g_${type.table}_index_2`], failed: [] });
    expect((await replay(type)).applied).toEqual([
      `g_${type.table}_create_1`,
      `g_${type.table}_index_2`,
    ]);
    const shapeOn = (db: ScratchTenantDatabase) =>
      withConn('migrator', db.target, (c) => tableShape(c, type.table), db.env);
    expect(await shapeOn(dst())).toEqual(await shapeOn(src()));
    expect(JSON.stringify(await shapeOn(dst())).match(/\\"left\\"\(f_/g)).toHaveLength(2);
    expect((await replay(type)).applied).toEqual([]);

    // The ledger row names another field: the column inside the call is held against the earlier rows.
    const forged = await indexAsked(await created([text(false)]));
    expect((await run(forged)).failed).toEqual([]);
    const own = fieldColumn((forged.plan.columns[0] as Column).fieldId);
    const [row] = await sql<{ sql: string }>(
      `select sql from meta.generated_migrations where name = $1`,
      [`g_${forged.table}_index_2`],
    );
    const strange = String(row?.sql).replace(own, fieldColumn(newId()));
    expect(strange).not.toBe(row?.sql);
    await sql('update meta.generated_migrations set sql = $2, checksum = $3 where name = $1', [
      `g_${forged.table}_index_2`,
      strange,
      createHash('sha256').update(strange).digest('hex'),
    ]);
    const error = await replay(forged).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GeneratedReplayError);
    expect((error as GeneratedReplayError).code).toBe('order_mismatch');
    expect(await withConn('migrator', dst().target, generatedTablesIn, dst().env)).toEqual([
      type.table,
    ]);
    expect(await ledger(forged, dst())).toEqual([]);
  });
});
