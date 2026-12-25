// TS10BS13a: a text column is indexed by the md5 of its value, and by the whole value up to 500
// characters (docs/DECISIONS.md), so a long value never makes a save fail and row security lets the
// index be used (`index-use.test.ts`). On scratch databases of this file alone: it builds indexes concurrently, and on the shared `moved`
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
const text = (indexed: boolean, whole = false): Column => ({
  fieldId: newId(),
  kind: 'text',
  text: whole,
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

/** The value of the type's first field, by record id. */
const savedIn = async (type: Type): Promise<Map<string, string>> => {
  const rows = await asTenant(type, (c) =>
    c.query<{ id: string; value: string }>(
      `select id::text as id, "${columnOf(type)}" as value from tenant."${type.table}"`,
    ),
  );
  return new Map(rows.map((r) => [r.id, r.value]));
};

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

/** The text under `name` in the catalog: `md5` of the value, or the whole value and its limit. */
const digestDef = (type: Type, name: string, column: string): string =>
  `CREATE INDEX ${type.table}_${name} ON tenant.${type.table} USING btree ` +
  `(tenant_id, type_id, md5(${column}), id) WHERE (deleted_at IS NULL)`;
const wholeDef = (type: Type, name: string, column: string): string =>
  `CREATE INDEX ${type.table}_${name} ON tenant.${type.table} USING btree ` +
  `(tenant_id, type_id, ${column} COLLATE "C", id) ` +
  `WHERE ((deleted_at IS NULL) AND (500 >= length(${column})))`;
const columnOf = (type: Type, k = 0): string =>
  fieldColumn((type.plan.columns[k] as Column).fieldId);

/** Plants an index of an older form under the name `_<suffix>`, as a table made before has it. */
const plant = (type: Type, suffix: string, middle: string): Promise<unknown> =>
  sql(
    `create index "${type.table}_${suffix}" on tenant."${type.table}"
       (tenant_id, type_id, ${middle}, id) where deleted_at is null`,
  );

const replay = (type: Type) =>
  replayGeneratedMigrations({
    tenantId: type.tenantId,
    from: src().env,
    to: dst().env[`MIGRATOR_TENANT_DATABASE_URL_${dst().id.toUpperCase()}`] as string,
    log: () => {},
  });
const refusedReplay = async (type: Type): Promise<string> => {
  const error = await replay(type).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(GeneratedReplayError);
  return (error as GeneratedReplayError).code;
};
/** Rewrites one ledger row of the source, with a checksum that matches. */
const rewrite = async (name: string, change: (sql: string) => string): Promise<void> => {
  const [row] = await sql<{ sql: string }>(
    'select sql from meta.generated_migrations where name = $1',
    [name],
  );
  const text = change(String(row?.sql));
  expect(text).not.toBe(row?.sql);
  await sql('update meta.generated_migrations set sql = $2, checksum = $3 where name = $1', [
    name,
    text,
    createHash('sha256').update(text).digest('hex'),
  ]);
};
const tablesThere = () => withConn('migrator', dst().target, generatedTablesIn, dst().env);

describe('the two indexes of a text column', () => {
  it('a text column is indexed by the md5 of its value, and by the whole value up to 500 characters: eq and in match each', async () => {
    const type = await created([text(true, true), text(true)]);
    const column = columnOf(type);
    expect((await fieldIndexes(type)).map(({ name, def }) => [name, def])).toEqual([
      ['i1', digestDef(type, 'i1', column)],
      ['i1u', wholeDef(type, 'i1u', column)],
      ['i2', digestDef(type, 'i2', columnOf(type, 1))],
    ]);
    // Values that differ after their first 200 characters only, among many others.
    const same = longUrl(200);
    const long = longUrl(501);
    const many = Array.from({ length: 3000 }, () => longUrl(60));
    const values = [`${same}/a`, `${same}/b`, 'short', long, '', ...many];
    const ids = await save(type, values);
    await sql(`analyze tenant."${type.table}"`);
    const each = (of: string) =>
      `any (array(select ${of} from jsonb_array_elements_text($3::jsonb) e(v)))`;
    const digest = `md5("${column}") = ${each('md5(v)')} and "${column}" = ${each('v')}`;
    const whole = `500 >= length("${column}") and "${column}" collate "C" = ${each('v')}`;
    const lookups: { index: string; match: string; wanted: unknown[]; found: unknown[] }[] = [
      { index: 'i1', match: digest, wanted: [values[0]], found: [ids[0]] },
      { index: 'i1', match: digest, wanted: [values[1], long, 'x'], found: [ids[1], ids[3]] },
      { index: 'i1', match: digest, wanted: [''], found: [ids[4]] },
      { index: 'i1u', match: whole, wanted: [values[0]], found: [ids[0]] },
      { index: 'i1u', match: whole, wanted: [values[1], 'short', 'x'], found: [ids[1], ids[2]] },
      { index: 'i1u', match: whole, wanted: [''], found: [ids[4]] },
      // Longer than the index on the whole value takes: found by its md5 alone.
      { index: 'i1u', match: whole, wanted: [long], found: [] },
    ];
    await asTenant(type, async (c) => {
      for (const { index, match, wanted, found } of lookups) {
        const statement = `select id::text as id from tenant."${type.table}"
          where tenant_id = $1 and type_id = $2 and deleted_at is null and ${match}`;
        const params = [type.tenantId, type.plan.typeId, JSON.stringify(wanted)];
        const rows = await c.query<{ id: string }>(statement, params);
        expect(rows.map((r) => r.id).sort()).toEqual([...found].sort());
        const plan = JSON.stringify(await c.query(`explain (format json) ${statement}`, params));
        expect(plan).toContain(`"Index Name":"${type.table}_${index}"`);
      }
    });
  });

  it('a url of 2,000 random characters is saved with the index there', async () => {
    const type = await created([text(true, true)]);
    const wide = `https://example.test/${wideCharacters(1979)}`;
    const values = [wide, longUrl(2000), longUrl(500), longUrl(501), ''];
    expect(values.map((v) => [...v].length)).toEqual([2000, 2000, 500, 501, 0]);
    const ids = await save(type, values);
    expect(await savedIn(type)).toEqual(new Map(ids.map((id, i) => [id, values[i]])));
    // With an index on the whole value of any length the same save fails, so it is long enough to tell.
    const whole = await created([text(false)]);
    await plant(whole, 'probe', `"${columnOf(whole)}"`);
    await expect(save(whole, [wide])).rejects.toMatchObject({ code: '54000' });
  });

  it('no text makes a save fail, however long: 10,000 random characters, 500 of four bytes, with both indexes there and built over them', async () => {
    const values = [longUrl(10_000), wideCharacters(10_000), wideCharacters(500)];
    values.push(wideCharacters(501));
    expect(values.map((v) => Buffer.byteLength(v))).toEqual([10_000, 40_000, 2000, 2004]);
    const type = await created([text(true, true)]);
    const ids = await save(type, values);
    expect(await savedIn(type)).toEqual(new Map(ids.map((id, i) => [id, values[i]])));
    // A change of a value writes new entries.
    await asTenant(type, (c) =>
      c.query(`update tenant."${type.table}" set "${columnOf(type)}" = $1`, [values[1]]),
    );
    expect(new Set((await savedIn(type)).values())).toEqual(new Set([values[1]]));

    let later = await created([text(false, true)]);
    await save(later, values);
    later = await indexAsked(later);
    expect(await run(later)).toEqual({
      applied: [`g_${later.table}_index_2`, `g_${later.table}_index_3`],
      failed: [],
    });
    expect((await fieldIndexes(later)).map((x) => [x.name, x.valid])).toEqual([
      ['i1', true],
      ['i1u', true],
    ]);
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
    await runRendered(renderIndex({ tenantId, plan, fieldId, n: 1, variant: 'whole' }));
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
    await plant(other, 'i1', `"${columnOf(other)}"`);
    expect(await run(other)).toEqual({
      applied: [],
      failed: [{ name: `g_${other.table}_index_2`, error: 'index_mismatch' }],
    });
  });

  it('a replay on another database accepts it, and refuses one on a column no earlier row added', async () => {
    // One text indexed in its `create`, one by `index` entries of its own.
    const type = await indexAsked(await created([text(true, true), text(false, true)]));
    const own = [`g_${type.table}_index_2`, `g_${type.table}_index_3`];
    expect(await run(type)).toEqual({ applied: own, failed: [] });
    expect((await replay(type)).applied).toEqual([`g_${type.table}_create_1`, ...own]);
    const shapeOn = (db: ScratchTenantDatabase) =>
      withConn('migrator', db.target, (c) => tableShape(c, type.table), db.env);
    const there = await shapeOn(dst());
    expect(there).toEqual(await shapeOn(src()));
    const defs = (there as { indexes: { def: string }[] }).indexes.map((x) => x.def);
    for (const k of [0, 1]) {
      expect(defs).toContain(digestDef(type, `i${k + 1}`, columnOf(type, k)));
      expect(defs).toContain(wholeDef(type, `i${k + 1}u`, columnOf(type, k)));
    }
    expect((await replay(type)).applied).toEqual([]);

    // The ledger row names another field: the column of each form is held against the earlier rows.
    for (const n of [2, 3]) {
      const forged = await indexAsked(await created([text(false, true)]));
      expect((await run(forged)).failed).toEqual([]);
      const strange = fieldColumn(newId());
      await rewrite(`g_${forged.table}_index_${n}`, (x) => x.replaceAll(columnOf(forged), strange));
      expect(await refusedReplay(forged)).toBe('order_mismatch');
      expect(await tablesThere()).toEqual([type.table]);
      expect(await ledger(forged, dst())).toEqual([]);
    }
  });

  it('an index with `left` is refused by the phase and by a replay, as is one in the order `und-x-icu`: nothing is dropped', async () => {
    // The forms of a table made before TS10BS13a, under both names.
    for (const [suffix, form] of [
      ['i1', (column: string) => `left("${column}", 200)`],
      ['i1u', (column: string) => `"${column}" collate "und-x-icu"`],
    ] as const) {
      const type = await indexAsked(await created([text(false, true)]));
      const rest = suffix === 'i1' ? [] : [`g_${type.table}_index_2`];
      await plant(type, suffix, form(columnOf(type)));
      const old = (await fieldIndexes(type))[0] as Index;
      expect(await run(type)).toEqual({
        applied: rest,
        failed: [{ name: `g_${type.table}_index_${rest.length + 2}`, error: 'index_mismatch' }],
      });
      expect(await fieldIndexes(type)).toContainEqual(old);
      expect(await ledger(type)).toEqual(['create_1', ...rest.map(() => 'index_2')]);
    }

    // The ledger of such a table, its index in the `create` and in an entry of its own.
    const forms: [RegExp, string][] = [
      [/md5\(("f_[0-9a-f]{32}")\)/, 'left($1, 200)'],
      [
        /("f_[0-9a-f]{32}") collate "C", "id"\) where "deleted_at" is null and [^;]+;/,
        '$1 collate "und-x-icu", "id") where "deleted_at" is null;',
      ],
    ];
    const there = await tablesThere();
    for (const [entry, k] of [
      ['create_1', 0],
      ['create_1', 1],
      ['index_2', 0],
      ['index_3', 1],
    ] as const) {
      const type = await indexAsked(await created([text(entry === 'create_1', true)]));
      expect((await run(type)).failed).toEqual([]);
      const before = await fieldIndexes(type);
      const [from, to] = forms[k] as [RegExp, string];
      await rewrite(`g_${type.table}_${entry}`, (x) => x.replace(from, to));
      expect(await refusedReplay(type), `${entry} ${to}`).toBe('sql_refused');
      expect(await tablesThere()).toEqual(there);
      expect(await ledger(type, dst())).toEqual([]);
      expect(await fieldIndexes(type)).toEqual(before);
    }
  });
});
