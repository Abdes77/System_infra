// A region's copy of a tenant is made from what four functions of the platform answer (track TS7E,
// Q31.60; the plan's correction C1). This test reads their source from the catalog, follows every
// function of ours they call, and fails when a table they read, or a column of it, has no trigger
// that leaves a mark: then a change would not reach the region before the hourly round. A track
// that makes one of them read something new adds the trigger, or the column to its `when`, in a
// migration of its own. The last cases take a trigger and a column away and see the test fail.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { markTriggers, type Op, type Run } from './mark-triggers.ts';
import { type RegionScratch, regionScratch, SCRATCH_TIMEOUT_MS } from './scratch.ts';

/** `billing_stage` only calls `billing_state`. */
const READ_FOR_A_REGION = [
  'platform_api.resolve_host',
  'platform_api.tenant_runtime',
  'platform_api.billing_state',
  'platform_api.auth_subscription_seats',
];

/** `<table> <insert|update|delete>` that needs no marking trigger, and why. */
const NO_TRIGGER: Record<string, string> = {};
/** `<table>.<column>` that the functions read and no `when` names, and why. */
const NO_COLUMN: Record<string, string> = {
  'platform.tenants.id': 'the id of a tenant never changes: every other table names it',
  'platform.plans.key': 'the foreign key of the tenants refuses it for a plan a tenant is on',
  'platform.trial_offers.id': 'the foreign key of tenant_billing refuses it for an offer in use',
};

let db: RegionScratch;
beforeAll(async () => {
  db = await regionScratch();
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);

/** The tables the functions read, each with the columns they name through its alias. */
async function reads(sql: Run): Promise<Map<string, Set<string>>> {
  const functions = new Map<string, string>();
  for (const f of await sql<{ name: string; src: string }>(
    `select n.nspname || '.' || p.proname as name, p.prosrc as src
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('platform_api', 'platform', 'auth')`,
  )) {
    functions.set(f.name, `${functions.get(f.name) ?? ''}\n${f.src}`);
  }
  const columns = new Map<string, Set<string>>();
  for (const c of await sql<{ table: string; column: string }>(
    `select n.nspname || '.' || c.relname as "table", a.attname as "column"
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      where n.nspname in ('platform', 'auth') and c.relkind in ('r', 'p', 'v', 'm')`,
  )) {
    columns.set(c.table, (columns.get(c.table) ?? new Set()).add(c.column));
  }

  const found = new Map<string, Set<string>>();
  const seen = new Set<string>();
  const todo = [...READ_FOR_A_REGION];
  for (let name = todo.pop(); name !== undefined; name = todo.pop()) {
    if (seen.has(name)) continue;
    seen.add(name);
    const src = functions.get(name);
    if (src === undefined) throw new Error(`${name} is not in the catalog`);
    const text = src.replace(/--[^\n]*/g, '').replaceAll('"', '');
    for (const [, schema, object, alias] of text.matchAll(
      /\b(platform_api|platform|auth)\.(\w+)(?:\s+(?:as\s+)?(\w+))?/g,
    )) {
      const full = `${schema}.${object}`;
      if (functions.has(full)) todo.push(full);
      const has = columns.get(full);
      if (!has) continue;
      const named = found.get(full) ?? new Set<string>();
      found.set(full, named);
      for (const [, column] of text.matchAll(new RegExp(`\\b${alias}\\.(\\w+)`, 'g'))) {
        if (has.has(column as string)) named.add(column as string);
      }
    }
  }
  return found;
}

/** One line per change of a table or column the functions read that would leave no mark. */
async function unmarked(sql: Run): Promise<string[]> {
  const triggers = await markTriggers(sql);
  const out: string[] = [];
  for (const [table, columns] of await reads(sql)) {
    const own = triggers.filter((t) => t.table === table);
    for (const op of ['insert', 'update', 'delete'] satisfies Op[]) {
      const pair = `${table} ${op}`;
      const some = own.filter((t) => t.ops.includes(op));
      if (some.length === 0) {
        if (!NO_TRIGGER[pair]) out.push(`${pair}: no marking trigger`);
      } else if (op === 'update') {
        for (const column of columns) {
          const marks = some.some((t) => t.compares === null || t.compares.includes(column));
          if (!marks && !NO_COLUMN[`${table}.${column}`]) out.push(`${table}.${column}: no mark`);
        }
      }
    }
  }
  return out.sort();
}

/** Runs `change` and `then` in one transaction and undoes it. */
async function undone<T>(change: string, then: () => Promise<T>): Promise<T> {
  await db.sql('begin');
  try {
    await db.sql(change);
    return await then();
  } finally {
    await db.sql('rollback');
  }
}

describe('the marking triggers', () => {
  it('cover every table and column the state of a regional tenant is read from', async () => {
    const found = await reads(db.sql);
    // The reading itself works: these nine are read today.
    expect([...found.keys()]).toEqual(
      expect.arrayContaining([
        'platform.tenants',
        'platform.tenant_domains',
        'platform.tenant_overrides',
        'platform.tenant_billing',
        'platform.plans',
        'platform.plan_features',
        'platform.billing_policy',
        'platform.trial_offers',
        'auth.subscription',
      ]),
    );
    expect([...(found.get('platform.tenant_overrides') ?? [])]).toContain('grace_until');
    expect(await unmarked(db.sql)).toEqual([]);
  });

  it('are missed when one is dropped or switched off', async () => {
    const issues = (change: string) => undone(change, () => unmarked(db.sql));
    expect(
      await issues('drop trigger region_mark_plan_features on platform.plan_features'),
    ).toEqual([
      'platform.plan_features delete: no marking trigger',
      'platform.plan_features insert: no marking trigger',
    ]);
    expect(
      await issues('alter table auth.subscription disable trigger region_mark_subscription_update'),
    ).toEqual(['auth.subscription update: no marking trigger']);
  });

  it('are missed when a function reads a new table or column, also through another function', async () => {
    const seats = (body: string) =>
      `create or replace function platform_api.auth_subscription_seats(p_tenant_id uuid)
       returns integer language sql security definer set search_path = pg_catalog, auth, pg_temp
       as $fn$ ${body} $fn$`;
    expect(
      await undone(seats('select s.seats from auth.subscription s where s.cancel_at is null'), () =>
        unmarked(db.sql),
      ),
    ).toEqual(['auth.subscription.cancel_at: no mark']);
    expect(
      await undone(
        `create function platform_api.region_test_more() returns bigint language sql
         as $fn$ select count(*) from platform.service_credits c $fn$;
         ${seats('select platform_api.region_test_more()::integer')}`,
        () => unmarked(db.sql),
      ),
    ).toEqual([
      'platform.service_credits delete: no marking trigger',
      'platform.service_credits insert: no marking trigger',
      'platform.service_credits update: no marking trigger',
    ]);
  });
});
