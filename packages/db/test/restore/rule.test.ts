// The rule of the restore functions (migrations 3811 to 3818, 4581, 4583 and 4588, tenant_fn.rule_of_restore), in every
// tenant database of the run: `erp_admin` cannot use restore_stage_put and restore_swap to write a table
// it may not write itself, unless a restore needs that table; the record layout of a tenant
// (`tenant.storage_state`) is compared and never written. What a table should get is worked out
// here from TENANT_TABLES, the real privileges of the catalog and a short list of the tables whose
// right a trigger narrows (no privilege shows those), never from the function.
//
// The calls are made as erp_admin. Only the cases that need a function of their own (made in a
// transaction that is rolled back, which no other session sees) run as the owner, erp_migrator:
// the two functions are SECURITY DEFINER, so they do the same whoever calls them.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbTarget, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { RESTORE_SWAP_SQL as SWAP } from '../../src/restore.ts';
import { type RestoreKind, TENANT_TABLES } from '../../src/tenant-tables.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../../src/testing.ts';
import { DENIED, insertSql, inTenant, tbl } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';

const DBS = tenantDatabases();
const PUT = `select tenant_fn.restore_stage_put($1::uuid, $2::uuid, $3::text, $4::int4,
  $5::text[], $6::text::jsonb) as n`;
const LAYOUT_CHANGED = 'changed_since:storage_state';
/** The tables 3811 closed: erp_admin may not write them, and no restore needs them. */
const REFUSED = [
  'signin_policy',
  'design_settings',
  'device_settings',
  'offline_settings',
  'offline_working_sets',
  'offline_devices',
  'change_log',
  'change_feed_epoch',
  'records_copy_dirty',
];
/** The tables a restore replaces although erp_admin may not insert or delete there. */
const NEEDED = [
  'config_versions',
  'config_object_revs',
  'record_versions',
  'record_index',
  'record_index_fields',
  'record_index_v2',
  'activity',
  'file_objects',
  'print_outputs',
  'legal_entities',
  'country_pack_entities',
];
/** The tables of kind `guard` erp_admin may not write: staged and compared, never written. */
const COMPARED = [
  'storage_state',
  'rt_invoice',
  'rt_invoice_line',
  'rt_invoice_tax',
  'document_renders',
  'invoicing_payments',
];
/**
 * The tables on which a trigger, and not a revoke, says what an app role may write, while the same
 * trigger lets erp_migrator pass (so the functions could get round it): the restore functions leave
 * them alone, the old record tables only of a tenant in the layout `split`. The notes of a move have no
 * trigger to name: the one that writes them, on another table, comes with the moves (track TS10B).
 */
const NARROWED: { table: string; trigger?: string; splitOnly?: true }[] = [
  { table: 'record_type_placements', trigger: 'record_type_placements_transition' },
  { table: 'record_type_columns', trigger: 'record_type_columns_transition' },
  { table: 'record_type_move_dirty' },
  { table: 'records', trigger: 'records_legacy_guard_ins', splitOnly: true },
  { table: 'record_index', trigger: 'records_legacy_guard_ins', splitOnly: true },
];
/** The tables left alone for a tenant whose records are in `layout`, sorted. */
const leftAlone = (layout: string): string[] =>
  NARROWED.filter((t) => !t.splitOnly || layout === 'split')
    .map((t) => t.table)
    .sort();
/** Said with every finding of the manifest case. */
const WHAT_TO_DO =
  'The rule of the restore functions is tenant_fn.rule_of_restore (3811_restore_rule.sql, last' +
  ' re-created in 4588_restore_rule_visits.sql). For a new table: re-create that function' +
  ' (create or replace, whole, from its newest migration) in a later migration so that' +
  ' it answers `replace` for a table of kind `restore` or `counter` that erp_admin may not both' +
  ' insert into and delete from, and `compare` for one of kind `guard`; a table of kind `keep` or' +
  ' `transient` without a trigger needs nothing. A table erp_admin may write, but where a trigger' +
  ' refuses it some rows and lets erp_migrator pass: of kind `keep` or `transient`, put its name in' +
  ' point 1 of the function (`refuse`); of kind `guard`, name it at `compare`, as one erp_admin' +
  ' may not write; of kind `restore` or `counter`, it stays `replace`, because' +
  ' a restore needs it; the notes and rows of a move of a record type get `leave` and a line in' +
  ' NARROWED of this file.';

interface CatalogTable extends Record<string, unknown> {
  name: string;
  columns: string[];
  /** Whether erp_admin may insert into the table and delete from it. */
  writes: boolean;
  /** Whether the table has a trigger of its own (not one the database made for a constraint). */
  trigger: boolean;
}
const catalogOf = (target: DbTarget): Promise<CatalogTable[]> =>
  withConn('migrator', target, (c) =>
    c.query<CatalogTable>(
      `select c.relname::text as name,
              (select array_agg(a.attname::text order by a.attnum) from pg_attribute a
                where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped) as columns,
              has_table_privilege('erp_admin', c.oid, 'INSERT')
                and has_table_privilege('erp_admin', c.oid, 'DELETE') as writes,
              exists (select 1 from pg_trigger g
                       where g.tgrelid = c.oid and not g.tgisinternal) as trigger
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
        order by c.relname`,
    ),
  );

/**
 * What the restore functions must do with a table, or null when either answer is right: a table
 * that is never rewound, which erp_admin may write as it likes. With a trigger there it may not:
 * the trigger can refuse erp_admin a row and let erp_migrator, as whom the functions run, pass.
 */
const askedOf = (t: {
  kind: RestoreKind | undefined;
  /** Whether erp_admin may insert into the table and delete from it. */
  writes: boolean;
  trigger: boolean;
  /** Whether the table is on the list of those left alone (`leftAlone`). */
  left: boolean;
}): string | null => {
  if (t.left) return 'left alone';
  if (t.kind === 'restore') return 'replaced';
  if (t.kind === 'counter') return 'merged';
  // A `guard` table is only ever put back as it is (a run with other rows is refused), so leaving
  // it alone loses nothing; where a trigger narrows what erp_admin may write, it must be left alone.
  if (t.kind === 'guard') return t.writes && !t.trigger ? 'replaced' : 'left alone';
  if (!t.writes) return 'refused';
  if ((t.kind === 'keep' || t.kind === 'transient') && t.trigger) return 'refused';
  return null;
};

/** What a statement answered: 'accepted', the message of a P0001, else the SQLSTATE. */
const codeOf = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'accepted',
    (e: { code?: string; message?: string }) =>
      e.code === 'P0001' ? String(e.message) : String(e.code),
  );

/** One statement in a savepoint of the open transaction: its code, as `codeOf`. */
async function attempt(c: SqlRunner, text: string, params: readonly unknown[]): Promise<string> {
  await c.query('savepoint attempt');
  const code = await codeOf(c.query(text, params));
  await c.query(
    code === 'accepted' ? 'release savepoint attempt' : 'rollback to savepoint attempt',
  );
  return code;
}

async function insertRow(c: SqlRunner, table: string, row: Record<string, unknown>) {
  const { text, params } = insertSql(table, row as Parameters<typeof insertSql>[1]);
  await c.query(text, params);
}

/** The rows of the open transaction's tenant in one table, as JSON text and as a number. */
async function pageOf(c: SqlRunner, table: string): Promise<{ rows: string; n: number }> {
  const [row] = await c.query<{ rows: string; n: number }>(
    `select coalesce(jsonb_agg(to_jsonb(t)), '[]')::text as rows, count(*)::int as n
       from ${tbl(table)} t`,
  );
  return { rows: row?.rows ?? '[]', n: row?.n ?? 0 };
}

/** The very row versions of the tenant in one table: place, writer and content. */
const versionsOf = async (c: SqlRunner, table: string): Promise<string[]> =>
  (
    await c.query<{ r: string }>(
      `select t.ctid::text || '|' || t.xmin::text || '|' || t::text as r from ${tbl(table)} t
        order by 1`,
    )
  ).map((r) => r.r);

const stagedPages = async (c: SqlRunner): Promise<number> =>
  (await c.query<{ n: number }>('select count(*)::int as n from tenant.restore_stage'))[0]?.n ?? -1;

describe('the record layout of a tenant (tenant.storage_state)', () => {
  const a = newTenantId();
  /** A tenant without a row: it follows the default of its database. */
  const bare = newTenantId();
  const COLUMNS = ['tenant_id', 'key', 'value', 'updated_at'];
  const layout = (tenant: string, value: string, updated = '2026-03-04T05:06:07.123456+00:00') => ({
    tenant_id: tenant,
    key: 'records',
    value,
    updated_at: updated,
  });
  beforeAll(async () => {
    for (const db of DBS) {
      await inTenant(
        'migrator',
        db.target,
        a,
        async (c) => {
          await insertRow(c, 'storage_state', layout(a, 'legacy'));
          for (let i = 0; i < 2; i++) {
            await insertRow(c, 'user_groups', tenantRows.user_groups?.(a).row ?? {});
          }
        },
        true,
      );
    }
  });
  afterAll(async () => {
    for (const t of [a, bare]) await purgeTenant(t);
  });

  it('the restore functions cannot change the record layout of a tenant', async () => {
    const other = { ...layout(a, 'x'), key: 'another' };
    const attempts: [string, string, Record<string, unknown>[], string[], string[], object][] = [
      ['another value', a, [layout(a, 'split')], COLUMNS, ['storage_state'], {}],
      ['no row before', bare, [layout(bare, 'split')], COLUMNS, ['storage_state'], {}],
      ['an empty page', a, [], COLUMNS, ['storage_state'], {}],
      ['one row more', a, [layout(a, 'legacy'), other], COLUMNS, ['storage_state'], {}],
      ['a column left out', a, [layout(a, 'split')], ['tenant_id', 'value'], ['storage_state'], {}],
      ['the merge argument', a, [layout(a, 'split')], COLUMNS, [], { storage_state: ['value'] }],
      ['a merge of no column', bare, [layout(bare, 'split')], COLUMNS, [], { storage_state: [] }],
      // The compared columns are equal, the value beside them is not: let through, not written.
      ['a value not named', a, [layout(a, 'split')], ['tenant_id', 'key'], ['storage_state'], {}],
    ];
    for (const db of DBS) {
      for (const [label, tenant, rows, columns, replace, merge] of attempts) {
        const run = newId();
        const seen = await inTenant('admin', db.target, tenant, async (c) => {
          const before = await versionsOf(c, 'storage_state');
          const put = await attempt(c, PUT, [
            tenant,
            run,
            'storage_state',
            0,
            columns,
            JSON.stringify(rows),
          ]);
          const swap = await attempt(c, SWAP, [tenant, run, replace, JSON.stringify(merge)]);
          return { put, swap, before, after: await versionsOf(c, 'storage_state') };
        });
        expect(seen.before, `${db.id}: ${label}`).toHaveLength(tenant === bare ? 0 : 1);
        expect(seen.after, `${db.id}: ${label}: the row stays`).toEqual(seen.before);
        expect([seen.put, seen.swap], `${db.id}: ${label}`).toEqual([
          'accepted',
          label === 'a value not named' ? 'accepted' : LAYOUT_CHANGED,
        ]);
      }
    }
  });

  it('a layout that differs is refused before another table is touched', async () => {
    for (const db of DBS) {
      const run = newId();
      const seen = await inTenant('admin', db.target, a, async (c) => {
        const before = await versionsOf(c, 'user_groups');
        await c.query(PUT, [a, run, 'user_groups', 0, ['tenant_id', 'id'], '[]']);
        await c.query(PUT, [a, run, 'storage_state', 0, COLUMNS, '[]']);
        const swap = await attempt(c, SWAP, [a, run, ['user_groups', 'storage_state'], '{}']);
        return { swap, before, after: await versionsOf(c, 'user_groups') };
      });
      expect(seen.swap, db.id).toBe(LAYOUT_CHANGED);
      expect(seen.before, db.id).toHaveLength(2);
      expect(seen.after, db.id).toEqual(seen.before);
    }
  });

  it('equal rows of the layout let the swap go on', async () => {
    const groupColumns = async (target: DbTarget) =>
      (await catalogOf(target)).find((t) => t.name === 'user_groups')?.columns ?? [];
    for (const db of DBS) {
      const columns = await groupColumns(db.target);
      // The same moment, as a snapshot read in another time zone writes it; and the page of a
      // snapshot from before a column was there.
      const pages: [string, string[], unknown[]][] = [
        [a, COLUMNS, [layout(a, 'legacy', '2026-03-04T14:06:07.123456+09:00')]],
        [a, ['tenant_id', 'key', 'value'], [{ tenant_id: a, key: 'records', value: 'legacy' }]],
        [bare, COLUMNS, []],
      ];
      for (const [tenant, stateColumns, rows] of pages) {
        const run = newId();
        const seen = await inTenant('admin', db.target, tenant, async (c) => {
          const state = await versionsOf(c, 'storage_state');
          const groups = await versionsOf(c, 'user_groups');
          const live = await pageOf(c, 'user_groups');
          await c.query(PUT, [tenant, run, 'user_groups', 0, columns, live.rows]);
          await c.query(PUT, [tenant, run, 'storage_state', 0, stateColumns, JSON.stringify(rows)]);
          const result = (
            await c.query(SWAP, [tenant, run, ['storage_state', 'user_groups'], '{}'])
          )[0]?.result;
          return {
            result,
            state,
            groups,
            stateAfter: await versionsOf(c, 'storage_state'),
            groupsAfter: await versionsOf(c, 'user_groups'),
            again: await attempt(c, SWAP, [tenant, run, ['storage_state'], '{}']),
          };
        });
        const n = tenant === a ? 2 : 0;
        expect(seen.result, db.id).toEqual({
          storage_state: { deleted: 0, inserted: 0 },
          user_groups: { deleted: n, inserted: n },
        });
        expect(seen.stateAfter, db.id).toEqual(seen.state);
        // Control: the swap wrote the table beside it anew.
        if (n > 0) expect(seen.groupsAfter, db.id).not.toEqual(seen.groups);
        // The pages of the compared table are gone with the others.
        expect(seen.again, db.id).toBe('stage_missing');
      }
    }
  });
});

describe('the rule of the restore functions (tenant_fn.rule_of_restore)', () => {
  /** One tenant in each layout, and one without a state row (`none`). */
  const tenants = { legacy: newTenantId(), split: newTenantId(), none: newTenantId() };
  const LAYOUTS = Object.entries(tenants) as [keyof typeof tenants, string][];
  const tenant = tenants.legacy;
  beforeAll(async () => {
    for (const db of DBS) {
      for (const [layout, id] of LAYOUTS) {
        await inTenant(
          'migrator',
          db.target,
          id,
          async (c) => {
            if (layout !== 'none') {
              await insertRow(c, 'storage_state', { tenant_id: id, key: 'records', value: layout });
            }
            for (const [table, factory] of Object.entries(tenantRows)) {
              const made = factory(id);
              for (const p of [...(made.parents ?? []), { table, row: made.row }]) {
                await insertRow(c, p.table, p.row);
              }
            }
          },
          true,
        );
      }
    }
  });
  afterAll(async () => {
    for (const id of Object.values(tenants)) await purgeTenant(id);
  });
  /** The layout of one of the tenants: its own, else the default of the database. */
  const layoutIn = async (target: DbTarget, layout: keyof typeof tenants): Promise<string> => {
    if (layout !== 'none') return layout;
    const [row] = await withConn('migrator', target, (c) =>
      c.query<{ value: string }>(`select value from storage.defaults where key = 'records'`),
    );
    return String(row?.value);
  };

  it('a table erp_admin may not write is refused unless a restore needs it', async () => {
    for (const db of DBS) {
      const tables = await catalogOf(db.target);
      const closed = tables.filter((t) => !t.writes).map((t) => t.name);
      expect(closed, db.id).toEqual(expect.arrayContaining([...REFUSED, ...NEEDED]));
      const answers = await inTenant('admin', db.target, tenant, async (c) => {
        const out: Record<string, string[]> = {};
        for (const { name, columns } of tables.filter((t) => closed.includes(t.name))) {
          const run = newId();
          out[name] = [await attempt(c, PUT, [tenant, run, name, 0, columns, '[]'])];
          if (NEEDED.includes(name) || COMPARED.includes(name)) continue;
          out[name].push(
            await attempt(c, SWAP, [tenant, run, [name], '{}']),
            await attempt(c, SWAP, [tenant, newId(), [], JSON.stringify({ [name]: [] })]),
            // Before anything else about the table: no page, no column of it is looked at.
            await attempt(c, PUT, [tenant, run, name, 0, ['nope'], '{}']),
            await attempt(c, SWAP, [tenant, run, [], JSON.stringify({ [name]: ['nope'] })]),
          );
        }
        return out;
      });
      const accepted = [...NEEDED, ...COMPARED];
      expect(answers, db.id).toEqual(
        Object.fromEntries(
          closed.map((name) => [
            name,
            accepted.includes(name) ? ['accepted'] : Array(5).fill('invalid_table'),
          ]),
        ),
      );
    }
  });

  it('every table of the manifest has the treatment its kind asks for', async () => {
    const findings: string[] = [];
    for (const [db, [state, tenant]] of DBS.flatMap((db) =>
      LAYOUTS.map((entry) => [db, entry] as const),
    )) {
      const where = `${db.id} (${state})`;
      const left = leftAlone(await layoutIn(db.target, state));
      const tables = await catalogOf(db.target);
      const pages = await inTenant('migrator', db.target, tenant, async (c) => {
        const out: Record<string, { rows: string; n: number }> = {};
        for (const { name } of tables) out[name] = await pageOf(c, name);
        return out;
      });
      const isCounter = (name: string) => TENANT_TABLES[name]?.restore === 'counter';
      // What the functions do with each table, seen from outside: whether a page is taken, and
      // the counts of one swap of every table taken, with the live rows as its pages.
      const { taken, counts } = await inTenant('admin', db.target, tenant, async (c) => {
        const run = newId();
        const ok: string[] = [];
        for (const { name, columns } of tables) {
          const code = await attempt(c, PUT, [tenant, run, name, 0, columns, pages[name]?.rows]);
          if (code === 'accepted') ok.push(name);
          else if (code !== 'invalid_table') findings.push(`${where} ${name}: put: ${code}`);
        }
        const merge = Object.fromEntries(
          ok.filter(isCounter).map((name) => [name, TENANT_TABLES[name]?.columns ?? []]),
        );
        const [row] = await c.query(SWAP, [
          tenant,
          run,
          ok.filter((name) => !isCounter(name)),
          JSON.stringify(merge),
        ]);
        return {
          taken: new Set(ok),
          counts: row?.result as Record<string, { deleted: number; inserted: number }>,
        };
      });
      for (const { name, writes, trigger } of tables) {
        const kind = TENANT_TABLES[name]?.restore;
        const n = pages[name]?.n ?? 0;
        if (n === 0) findings.push(`${where} ${name}: no row in packages/db/test/tenant-rows.ts`);
        const { deleted, inserted } = counts[name] ?? { deleted: -1, inserted: -1 };
        let treatment = `deleted ${deleted} and inserted ${inserted} of ${n}`;
        if (!taken.has(name)) treatment = 'refused';
        else if (deleted === n && inserted === n) treatment = 'replaced';
        else if (deleted === 0 && inserted === n) treatment = 'merged';
        else if (deleted === 0 && inserted === 0) treatment = 'left alone';
        const asked = askedOf({ kind, writes, trigger, left: left.includes(name) });
        if (asked !== null && treatment !== asked) {
          findings.push(
            `${where} ${name} (kind ${kind}, erp_admin ${writes ? 'may' : 'may not'} write it,` +
              ` ${trigger ? 'a' : 'no'} trigger):` +
              ` ${treatment}, must be ${asked}`,
          );
        }
      }
    }
    expect(findings, WHAT_TO_DO).toEqual([]);
  });

  it('a kept table that a trigger guards must be refused', () => {
    // No table of today shows this line of `askedOf`, so it is called here by itself.
    const open = { writes: true, left: false };
    for (const kind of ['keep', 'transient'] as const) {
      expect(askedOf({ ...open, kind, trigger: true }), kind).toBe('refused');
      expect(askedOf({ ...open, kind, trigger: false }), kind).toBeNull();
    }
    // A restore needs its table back, whatever trigger it has.
    expect(askedOf({ ...open, kind: 'restore', trigger: true })).toBe('replaced');
    // A `guard` table is never rewound to other rows, so it loses nothing by being left alone: with
    // a trigger it must be, whatever erp_admin holds on it.
    expect(askedOf({ ...open, kind: 'guard', trigger: true })).toBe('left alone');
    expect(askedOf({ ...open, kind: 'guard', trigger: false })).toBe('replaced');
    expect(askedOf({ ...open, kind: 'guard', writes: false, trigger: false })).toBe('left alone');
    const left = leftAlone('split');
    expect(left).toHaveLength(5);
    for (const { table } of NARROWED) {
      const kind = TENANT_TABLES[table]?.restore;
      expect(
        askedOf({ kind, writes: true, trigger: true, left: left.includes(table) }),
        table,
      ).toBe('left alone');
    }
  });

  it('no table is named in the rule without need', async () => {
    // The rule asked for a role that may write no table of the schema: what it still replaces is
    // named in it. Each such name is one a restore needs, because erp_admin lacks a right there.
    // What it leaves alone is named in it too: exactly the list above, in each layout.
    for (const [db, [state, tenant]] of DBS.flatMap((db) =>
      LAYOUTS.map((entry) => [db, entry] as const),
    )) {
      const where = `${db.id} (${state})`;
      const left = leftAlone(await layoutIn(db.target, state));
      const tables = await catalogOf(db.target);
      const answers = await inTenant('migrator', db.target, tenant, async (c) => {
        const [rule] = await c.query<{ def: string }>(
          `select pg_get_functiondef('tenant_fn.rule_of_restore(text)'::regprocedure) as def`,
        );
        const probe = String(rule?.def)
          .replace('tenant_fn.rule_of_restore(', 'tenant_fn.k1_rule_probe(')
          .replaceAll('staff_reach.staff_role()', "'erp_dispatch'");
        expect(probe).toContain('tenant_fn.k1_rule_probe(');
        expect(probe).toContain("'erp_dispatch'");
        // Neither role by name: which of the two holds the rights differs by database (4581).
        expect(String(rule?.def).replace(/--[^\n]*/g, '')).not.toMatch(/erp_(?:admin|ops)/);
        await c.query(probe);
        const rows = await c.query<{ name: string; rule: string; writes: boolean }>(
          `select t.name, tenant_fn.k1_rule_probe(t.name) as rule,
                  has_table_privilege('erp_dispatch', format('tenant.%I', t.name), 'INSERT')
                    and has_table_privilege('erp_dispatch', format('tenant.%I', t.name), 'DELETE')
                    as writes
             from unnest($1::text[]) as t(name) order by 1`,
          [tables.map((t) => t.name)],
        );
        expect(rows.filter((r) => r.writes)).toEqual([]);
        return rows;
      });
      const named = answers.filter((r) => r.rule === 'replace').map((r) => r.name);
      expect(named, where).toEqual(
        expect.arrayContaining(NEEDED.filter((name) => !left.includes(name))),
      );
      const needless = named.filter((name) => {
        const kind = TENANT_TABLES[name]?.restore;
        const writes = tables.find((t) => t.name === name)?.writes;
        return writes || (kind !== 'restore' && kind !== 'counter');
      });
      expect(needless, `${where}: ${WHAT_TO_DO}`).toEqual([]);
      const leaves = answers.filter((r) => r.rule === 'leave').map((r) => r.name);
      expect(leaves.sort(), `${where}: ${WHAT_TO_DO}`).toEqual(left);
    }
    // Each name of the list has the trigger it stands there for, switched on (the notes: none yet).
    const triggers = NARROWED.flatMap((t) => (t.trigger ? [`${t.table}.${t.trigger}`] : []));
    expect(triggers).toHaveLength(NARROWED.length - 1);
    for (const db of DBS) {
      const found = await withConn('migrator', db.target, (c) =>
        c.query<{ name: string }>(
          `select c.relname::text || '.' || g.tgname::text as name
             from pg_trigger g join pg_class c on c.oid = g.tgrelid
             join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and not g.tgisinternal and g.tgenabled = 'O'`,
        ),
      );
      expect(
        found.map((r) => r.name),
        db.id,
      ).toEqual(expect.arrayContaining(triggers));
    }
  });

  it('a table that is left alone keeps its rows', async () => {
    // With tables of its own: the rule is replaced here, in a transaction rolled back.
    for (const db of DBS) {
      const t = newTenantId();
      const seen = await inTenant('migrator', db.target, t, async (c) => {
        for (const name of ['k1left', 'k1other']) {
          await c.query(
            `create table tenant.${name} (tenant_id uuid not null, id uuid not null, v integer,
               primary key (tenant_id, id))`,
          );
          await c.query('select tenant_fn.protect($1::regclass)', [`tenant.${name}`]);
        }
        await c.query(
          `create or replace function tenant_fn.rule_of_restore(p_table pg_catalog.text)
             returns pg_catalog.text language sql stable set search_path = pg_catalog, pg_temp
             as $$ select case p_table when 'k1left' then 'leave' when 'k1other' then 'replace'
                                       else 'refuse' end $$`,
        );
        const id = newId();
        const cells = ['tenant_id', 'id', 'v'];
        for (const name of ['k1left', 'k1other']) {
          await c.query(`insert into tenant.${name} values ($1::uuid, $2::uuid, 1)`, [t, id]);
        }
        const before = await versionsOf(c, 'k1left');
        const staged = JSON.stringify([
          { tenant_id: t, id, v: 2 },
          { tenant_id: t, id: newId(), v: 3 },
        ]);
        const swap = async (replace: string[], merge: object) => {
          const run = newId();
          for (const name of [...replace, ...Object.keys(merge)]) {
            await c.query(PUT, [t, run, name, 0, cells, staged]);
          }
          return (await c.query(SWAP, [t, run, replace, JSON.stringify(merge)]))[0]?.result;
        };
        return {
          replaced: await swap(['k1left', 'k1other'], {}),
          merged: await swap(['k1other'], { k1left: ['v'] }),
          before,
          after: await versionsOf(c, 'k1left'),
          pages: await stagedPages(c),
          // A page is asked for as for every table, and another tenant's row is refused.
          missing: await attempt(c, SWAP, [t, newId(), ['k1left'], '{}']),
          foreign: await attempt(c, PUT, [
            t,
            newId(),
            'k1left',
            0,
            cells,
            JSON.stringify([{ tenant_id: newTenantId(), id, v: 2 }]),
          ]),
        };
      });
      expect(seen, db.id).toEqual({
        replaced: {
          k1left: { deleted: 0, inserted: 0 },
          k1other: { deleted: 1, inserted: 2 },
        },
        merged: {
          k1left: { deleted: 0, inserted: 0 },
          k1other: { deleted: 2, inserted: 2 },
        },
        before: seen.before,
        after: seen.before,
        pages: 0,
        missing: 'stage_missing',
        foreign: 'wrong_tenant',
      });
      expect(seen.before, db.id).toHaveLength(1);
    }
  });

  it('a rule that answers nothing or an unknown word refuses the table', async () => {
    for (const db of DBS) {
      const codes = await inTenant('migrator', db.target, tenant, async (c) => {
        const out: string[] = [];
        for (const answer of ['null::pg_catalog.text', `'other'::pg_catalog.text`]) {
          await c.query(
            `create or replace function tenant_fn.rule_of_restore(p_table pg_catalog.text)
               returns pg_catalog.text language sql stable set search_path = pg_catalog, pg_temp
               as $$ select ${answer} $$`,
          );
          out.push(
            await attempt(c, PUT, [tenant, newId(), 'records', 0, ['tenant_id'], '[]']),
            await attempt(c, SWAP, [tenant, newId(), ['records'], '{}']),
          );
        }
        return out;
      });
      expect(codes, db.id).toEqual(Array(4).fill('invalid_table'));
    }
  });

  it('the rule is asked behind the tenant of the call', async () => {
    // A later rule looks at the record layout of the tenant, so both functions set `app.tenant_id`
    // before they ask. The rule is replaced here, in a transaction rolled back, by one that says
    // `replace` only behind the tenant `t`; the caller's own setting is the other tenant each time.
    for (const db of DBS) {
      const t = newTenantId();
      const other = newTenantId();
      const callFrom = (caller: string, called: string) =>
        inTenant('migrator', db.target, caller, async (c) => {
          await c.query(
            `create or replace function tenant_fn.rule_of_restore(p_table pg_catalog.text)
               returns pg_catalog.text language sql stable set search_path = pg_catalog, pg_temp
               as $$ select case when pg_catalog.current_setting('app.tenant_id', true) = '${t}'
                                 then 'replace' else 'refuse' end $$`,
          );
          const run = newId();
          const cells = ['tenant_id', 'id'];
          const put = await attempt(c, PUT, [called, run, 'user_groups', 0, cells, '[]']);
          const replace = await attempt(c, SWAP, [called, run, ['user_groups'], '{}']);
          await attempt(c, PUT, [called, run, 'user_groups', 0, cells, '[]']);
          const merge = await attempt(c, SWAP, [called, run, [], '{"user_groups":[]}']);
          const [setting] = await c.query(`select current_setting('app.tenant_id', true) as id`);
          return { put, replace, merge, setting: setting?.id };
        });
      expect(await callFrom(other, t), `${db.id}: a call for the tenant`).toEqual({
        put: 'accepted',
        replace: 'accepted',
        merge: 'accepted',
        // The caller's own setting is put back, after a refusal too.
        setting: other,
      });
      expect(await callFrom(t, other), `${db.id}: a call for another tenant`).toEqual({
        put: 'invalid_table',
        replace: 'invalid_table',
        merge: 'invalid_table',
        setting: t,
      });
    }
  });

  it('no app role may run the rule', async () => {
    for (const db of DBS) {
      const [rule] = await withConn('migrator', db.target, (c) =>
        c.query(
          `select p.prosecdef as definer, p.provolatile::text as volatility,
                  pg_get_userbyid(p.proowner)::text as owner,
                  array(select r.rolname::text from pg_roles r
                         where not r.rolsuper and r.rolname not like 'pg\\_%'
                           and has_function_privilege(r.oid, p.oid, 'EXECUTE') order by 1) as may_run,
                  has_function_privilege('public', p.oid, 'EXECUTE') as public_runs
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'tenant_fn' and p.proname = 'rule_of_restore'`,
        ),
      );
      expect(rule, db.id).toEqual({
        definer: false,
        volatility: 's',
        owner: 'erp_migrator',
        may_run: ['erp_migrator'],
        public_runs: false,
      });
      for (const role of ['client', 'admin'] as const) {
        const code = await withConn(role, db.target, (c) =>
          codeOf(c.query(`select tenant_fn.rule_of_restore('records')`)),
        );
        expect(code, `${db.id} ${role}`).toBe(DENIED);
      }
    }
  });
});
