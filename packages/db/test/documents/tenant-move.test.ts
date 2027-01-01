// The repair of the guards (migration 1515; docs/design/part-15.md 3.2, track T15D): no statement of
// an app role moves a row of a guarded table to another tenant. The statement of the attack changes
// the setting `app.tenant_id` while it runs, so by the time the guard and row security look, the
// new row belongs to the current tenant. On the real invoice tables and on a dated table made here,
// in one scratch database. Every case makes two tenants of its own and is rolled back, but for the
// ones that need the owner functions of a purge and a restore.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { defaultMigrationsDir } from '../../src/migrate.ts';
import { newTenantId } from '../../src/testing.ts';
import { DENIED } from '../contract/support.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  type ScratchRole,
  scratchDatabases,
} from '../dated/scratch.ts';
import { tenantRows } from '../tenant-rows.ts';
import {
  closedInvoice,
  documentWrite,
  draftInvoice,
  fullRow,
  lockPeriod,
  newEntity,
  OK,
  outcome,
  put,
  setTenant,
} from './support.ts';

const dbs = scratchDatabases('erp_docmove_');
const GUARDS = ['document_guard', 'document_line_guard', 'period_guard'] as const;
const DATED = `
  create table tenant.g_dated (
    tenant_id uuid not null,
    id uuid not null,
    entity_id uuid,
    paid_on date,
    note text,
    primary key (tenant_id, id)
  );
  select tenant_fn.protect('tenant.g_dated');
  create trigger g_dated_guard before insert or update on tenant.g_dated
    for each row execute function tenant_fn.period_guard('sales', 'paid_on', 'entity_id');`;

let db: ScratchDb;
const conns = {} as Record<ScratchRole, SqlRunner>;
const open: postgres.Sql[] = [];

/** One connection of its own to the scratch database, its json parameters sent as they are. */
function runner(role: ScratchRole): SqlRunner {
  const text = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
  const sql = postgres(db.env[`${role.toUpperCase()}_TENANT_DATABASE_URL`] as string, {
    max: 1,
    max_lifetime: null,
    onnotice: () => {},
    types: { jsonb: { to: 3802, from: [3802], serialize: text, parse: JSON.parse } },
  });
  open.push(sql);
  return {
    query: async <R extends Record<string, unknown>>(
      statement: string,
      params: readonly unknown[] = [],
    ) => [...(await sql.unsafe(statement, params as never[]))] as unknown as R[],
  };
}
// Runs before the scratch helper drops the database.
afterAll(async () => {
  for (const sql of open.splice(0)) await sql.end({ timeout: 5 });
});
beforeAll(async () => {
  db = await dbs.createMigrated();
  for (const role of ['client', 'admin', 'migrator'] as const) conns[role] = runner(role);
  await db.connect('migrator').unsafe(DATED);
}, SCRATCH_TIMEOUT_MS);

const TABLES = ['rt_invoice', 'rt_invoice_line', 'rt_invoice_tax', 'g_dated'] as const;
type Table = (typeof TABLES)[number];
/** A text column of each table that a person writes. */
const TEXT: Record<Table, string> = {
  rt_invoice: 'note',
  rt_invoice_line: 'description',
  rt_invoice_tax: 'exemption_text',
  g_dated: 'note',
};

interface World {
  c: SqlRunner;
  /** The tenant that is attacked, and the one the row would be moved to. */
  a: string;
  b: string;
  /** A posted invoice of A with a line and a tax row, and a draft of A with a line. */
  posted: string;
  line: string;
  tax: string;
  draft: string;
  /** A dated row of A in a closed month. */
  dated: string;
}

/** Runs `fn` in one transaction of `c`, committed on request. */
async function tx<T>(c: SqlRunner, fn: () => Promise<T>, commit = false): Promise<T> {
  await c.query('begin');
  let done = false;
  try {
    const result = await fn();
    done = commit;
    return result;
  } finally {
    await c.query(done ? 'commit' : 'rollback');
  }
}

/**
 * Two tenants. B has what made the attack work: a draft with the id of A's posted invoice, and a
 * legal entity with the id of A's, whose months are open. A is the current tenant afterwards.
 */
async function world(c: SqlRunner): Promise<World> {
  // The attacks "in the condition" touch their row only when it is found by the key: a scan of the
  // whole table evaluates the changed setting before row security and finds nothing.
  await c.query('set local enable_seqscan = off');
  const [a, b] = [newTenantId(), newTenantId()];
  await setTenant(c, a);
  const entity = await newEntity(c, a);
  const closed = await closedInvoice(c, a, entity);
  const draft = await draftInvoice(c, a, entity);
  await put(c, 'rt_invoice_line', {
    ...(tenantRows.rt_invoice_line?.(a).row as JsonObject),
    id: newId(),
    invoice_id: draft,
  });
  const dated = newId();
  const month = { entity_id: entity, paid_on: '2026-01-10' };
  await put(c, 'g_dated', { tenant_id: a, id: dated, ...month });
  await lockPeriod(c, a, entity, '2026-01-31');
  await setTenant(c, b);
  await put(c, 'legal_entities', {
    ...(tenantRows.legal_entities?.(b).row as JsonObject),
    id: entity,
  });
  await draftInvoice(c, b, entity, { id: closed.invoice });
  await setTenant(c, a);
  return { c, a, b, posted: closed.invoice, line: closed.line, tax: closed.tax, draft, dated };
}

/** Every row of the tables of both tenants; A is the current tenant afterwards. */
async function rowsOf(w: World): Promise<JsonObject> {
  const out: JsonObject = {};
  for (const tenant of [w.b, w.a]) {
    await setTenant(w.c, tenant);
    for (const table of TABLES) {
      const rows = await w.c.query<{ r: JsonObject }>(
        `select to_jsonb(t) as r from tenant.${table} t order by t.id`,
      );
      out[`${tenant} ${table}`] = rows.map((x) => x.r);
    }
  }
  return out;
}

/** The ways to move row `id` of a table to B, each with the setting changed as it runs. */
function attacks(w: World, table: Table, id: string): [string, string, unknown[]][] {
  const move = `set_config('app.tenant_id', $2, true)`;
  const text = TEXT[table];
  // The row an upsert proposes is one its insert half lets pass: only the update half is judged.
  const own: Record<Table, [columns: string, values: string]> = {
    rt_invoice: ['type_id', 'gen_random_uuid()'],
    rt_invoice_line: ['type_id, invoice_id', `gen_random_uuid(), '${w.draft}'`],
    rt_invoice_tax: ['type_id, invoice_id', `gen_random_uuid(), '${w.draft}'`],
    g_dated: ['entity_id, paid_on', `(select e.id from tenant.legal_entities e), '2026-03-15'`],
  };
  const [columns, values] = own[table];
  const upsert = `insert into tenant.${table} as t (tenant_id, id, ${columns})
      values ('${w.a}', $1::uuid, ${values}) on conflict (tenant_id, id) do update`;
  return [
    [
      'update',
      `update tenant.${table} set tenant_id = $2::text::uuid, ${text} = ${move} where id = $1::uuid`,
    ],
    [
      'update, in the condition',
      `update tenant.${table} set tenant_id = $2::text::uuid where id = $1::uuid and ${move} is not null`,
    ],
    ['upsert', `${upsert} set tenant_id = $2::text::uuid, ${text} = ${move}`],
    [
      'upsert, in the condition',
      `${upsert} set tenant_id = $2::text::uuid where ${move} is not null`,
    ],
    // Without the trick, as row security refused it before.
    ['plain', `update tenant.${table} set tenant_id = $2::text::uuid where id = $1::uuid`],
  ].map(([name, sql]) => [name as string, sql as string, [id, w.b]]);
}

/** What each attack on a row answers, by its name and the setting of the system's writes. */
async function answers(w: World, table: Table, id: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const on of [false, true]) {
    await documentWrite(w.c, on);
    for (const [name, sql, params] of attacks(w, table, id)) {
      await w.c.query('savepoint one');
      out[`${name}, setting ${on ? 'on' : 'off'}`] = await outcome(w.c, sql, params);
      await w.c.query('rollback to savepoint one');
    }
  }
  await documentWrite(w.c, false);
  return out;
}

const ROWS = [
  ['a line of a posted invoice', 'rt_invoice_line', 'line'],
  ['a tax row of a posted invoice', 'rt_invoice_tax', 'tax'],
  ['a draft invoice', 'rt_invoice', 'draft'],
  ['a posted invoice', 'rt_invoice', 'posted'],
  ['a dated row of a closed month', 'g_dated', 'dated'],
] as const;

describe.each(['client', 'admin'] as const)('as erp_%s', (role) => {
  it.each(ROWS)('tenant move: %s stays with its tenant (42501)', (_name, table, key) =>
    tx(conns[role], async () => {
      const w = await world(conns[role]);
      const before = await rowsOf(w);
      const id = w[key];
      for (const on of [false, true]) {
        await documentWrite(w.c, on);
        for (const [name, sql, params] of attacks(w, table, id)) {
          // Without the setting a tax row is not even proposed: its columns are the system's.
          const due =
            table === 'rt_invoice_tax' && name.startsWith('upsert') && !on
              ? 'DOCUMENT_SYSTEM_COLUMN'
              : DENIED;
          expect(await outcome(w.c, sql, params), `${name}, setting ${on}`).toBe(due);
        }
      }
      expect(await rowsOf(w)).toEqual(before);
    }),
  );

  it('tenant move: an update that writes the same tenant again passes', () =>
    tx(conns[role], async () => {
      const w = await world(conns[role]);
      const same = (table: Table, id: string, more: string) =>
        outcome(
          w.c,
          `update tenant.${table} set tenant_id = '${w.a}', ${more} where id = $1::uuid`,
          [id],
        );
      expect(await same('rt_invoice', w.draft, `note = 'x'`)).toBe(OK);
      expect(await same('rt_invoice', w.posted, 'version = version + 1')).toBe(OK);
      const [line] = await w.c.query<{ id: string }>(
        'select id from tenant.rt_invoice_line where invoice_id = $1::uuid',
        [w.draft],
      );
      expect(await same('rt_invoice_line', String(line?.id), `description = 'x'`)).toBe(OK);
      // What the guards refused before, they refuse with the same code.
      expect(await same('rt_invoice', w.posted, `note = 'x'`)).toBe('DOCUMENT_POSTED');
      expect(await same('rt_invoice_line', w.line, `description = 'x'`)).toBe('DOCUMENT_POSTED');
      expect(await same('g_dated', w.dated, `note = 'x'`)).toBe('PERIOD_LOCKED');
      await documentWrite(w.c, true);
      const tax = await fullRow(w.c, 'rt_invoice_tax', w.a, { invoice_id: w.draft });
      await put(w.c, 'rt_invoice_tax', tax);
      expect(await same('rt_invoice_tax', String(tax.id), 'rate = 6')).toBe(OK);
      await put(w.c, 'g_dated', {
        ...{ tenant_id: w.a, id: w.draft, paid_on: '2026-03-15' },
        entity_id: (await w.c.query<{ id: string }>('select id from tenant.legal_entities'))[0]
          ?.id as string,
      });
      expect(await same('g_dated', w.draft, `note = 'x'`)).toBe(OK);
    }));
});

describe('the owner', () => {
  it('tenant move: the owner of the tables still passes', () =>
    tx(conns.migrator, async () => {
      const w = await world(conns.migrator);
      for (const [name, table, key] of ROWS) {
        // B already has an invoice with the id of the posted one.
        if (key === 'posted') continue;
        const got = await answers(w, table, w[key]);
        expect(got['update, setting off'], name).toBe(OK);
        expect(got['upsert, setting off'], name).toBe(OK);
      }
    }));

  it('tenant move: a purge and the swap of a restore still pass', async () => {
    const w = await tx(conns.client, () => world(conns.client), true);
    const tables = [...TABLES].reverse();
    const read = () => tx(conns.migrator, () => rowsOf({ ...w, c: conns.migrator }));
    const before = await read();
    const run = newId();
    const c = conns.admin;
    for (const t of tables) {
      const rows = before[`${w.a} ${t}`] as JsonObject[];
      expect(rows.length, t).toBeGreaterThan(0);
      await c.query(
        `select tenant_fn.restore_stage_put($1::uuid, $2::uuid, $3, 0,
           array(select jsonb_array_elements_text($4::jsonb)), $5::jsonb)`,
        [w.a, run, t, JSON.stringify(Object.keys(rows[0] as JsonObject)), JSON.stringify(rows)],
      );
    }
    await c.query(
      `select tenant_fn.restore_swap($1::uuid, $2::uuid,
         array(select jsonb_array_elements_text($3::jsonb)), '{}'::jsonb)`,
      [w.a, run, JSON.stringify(tables)],
    );
    expect(await read()).toEqual(before);
    for (const tenant of [w.a, w.b]) {
      await c.query('select tenant_fn.close_tenant_writes($1::uuid)', [tenant]);
      await c.query('select tenant_fn.purge_tenant($1::uuid)', [tenant]);
    }
    for (const rows of Object.values(await read())) expect(rows).toEqual([]);
  });
});

describe('the repair', () => {
  const file = (name: string) => readFileSync(join(defaultMigrationsDir, 'tenant', name), 'utf8');
  const guards = file('1510_documents_guards.sql');
  /** The rule that 1515 adds, once in each function. */
  const RULE = `  if tg_op = 'UPDATE' and new.tenant_id is distinct from old.tenant_id then
    raise exception 'a row of % stays with its tenant', tg_table_name using errcode = '42501';
  end if;
`;
  /** The three functions of a file, from their name to the end of the body, by name. */
  const functionsOf = (sql: string): Record<string, string> =>
    Object.fromEntries(
      [...sql.matchAll(/function tenant_fn\.(\w+)\(\).*?\n\$fn\$;/gs)].map((m) => [m[1], m[0]]),
    );

  it('tenant move: 1515 differs from 1510 in the one rule only', async () => {
    const [was, is] = [functionsOf(guards), functionsOf(file('1515_documents_repair.sql'))];
    expect(Object.keys(was)).toEqual([...GUARDS]);
    expect(Object.keys(is)).toEqual([...GUARDS]);
    for (const name of GUARDS) {
      expect(is[name]?.split(RULE), name).toHaveLength(2);
      expect(is[name]?.replace(RULE, ''), name).toBe(was[name]);
      // The rule stands before everything that reads a setting.
      const body = is[name] as string;
      expect(body.indexOf(RULE)).toBeLessThan(body.indexOf('current_setting('));
    }
    // What the database runs is the text of 1515, with the options and the rights of 1510.
    const rows = await conns.migrator.query<Record<string, unknown>>(
      `select p.proname::text as name, p.prosrc as body, p.prosecdef as definer,
              array_to_string(p.proconfig, ';') as config, p.proowner::regrole::text as owner,
              has_function_privilege('erp_client', p.oid, 'execute') as client
         from pg_proc p where p.pronamespace = 'tenant_fn'::regnamespace
          and p.proname::text in ('${GUARDS.join("', '")}') order by p.proname`,
    );
    const digits = ';extra_float_digits=1';
    expect(rows).toEqual(
      GUARDS.map((name) => ({
        name,
        body: is[name]?.split('$fn$')[1],
        definer: false,
        config: `search_path=pg_catalog, pg_temp${name === 'period_guard' ? '' : digits}`,
        owner: 'erp_migrator',
        client: rows[0]?.client,
      })),
    );
  });

  it('tenant move: with the functions of 1510 the same attacks pass', async () => {
    const migrator = db.connect('migrator');
    const replace = (sql: string) =>
      migrator.unsafe(sql.replaceAll(/^create function/gm, 'create or replace function'));
    await replace(guards);
    try {
      await tx(conns.client, async () => {
        const w = await world(conns.client);
        for (const [name, table, key] of ROWS) {
          if (key === 'posted') continue;
          const got = await answers(w, table, w[key]);
          expect(got['update, setting on'], name).toBe(OK);
          expect(got['upsert, setting on'], name).toBe(OK);
          expect(got['plain, setting on'], name).toBe(DENIED);
        }
      });
    } finally {
      await replace(file('1515_documents_repair.sql'));
    }
  });
});
