// A region's copy of a tenant is made from what four functions of the platform answer and from the
// bodies of `region_snapshot`, which calls three of them (track TS7E, Q31.60; the plan's correction
// C1). This test reads their source from the catalog, follows every function of ours they call, and fails when a table they read, or a column of it, has no trigger
// that leaves a mark: then a change would not reach the region before the hourly round. A track
// that makes one of them read something new adds the trigger, or the column to its `when`, in a
// migration of its own. The last cases take a trigger and a column away and see the test fail.
// A table read without an alias, or under one that names no column, cannot be followed this way and is
// an issue of its own. The five tables the other bodies are read from (sessions, people, members,
// databases, credentials) are checked from the other side: every column of the catalog is compared
// by a `when` or stands in `NOT_SENT` with its reason.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { markTriggers, type Op, type Run } from './mark-triggers.ts';
import { type RegionScratch, regionScratch, SCRATCH_TIMEOUT_MS } from './scratch.ts';

/** `billing_stage` only calls `billing_state`. */
const READ_FOR_A_REGION = [
  'platform_api.resolve_host',
  'platform_api.tenant_runtime',
  'platform_api.billing_state',
  'platform_api.auth_subscription_seats',
  // The bodies themselves (3123).
  'platform_api.region_snapshot',
];

const USAGE = 'counted all day: the hourly round and every other change of the tenant carry it';
const SEEN = 'written only with what the region itself reported, and it knows that';
const REVOKED =
  'noted by the trigger of auth.session, which marks `revocations` beside it; deleted once told';
const REGION =
  'written by a migration alone, and a region in use keeps the one that serves it (trigger regions_serving_fixed, 3122)';
/** `<table> <insert|update|delete>` that needs no marking trigger, and why. */
const NO_TRIGGER: Record<string, string> = {
  'platform.usage_daily insert': USAGE,
  'platform.usage_daily update': USAGE,
  'platform.usage_daily delete': USAGE,
  'platform.region_usage_seen insert': SEEN,
  'platform.region_usage_seen update': SEEN,
  'platform.region_usage_seen delete': SEEN,
  'platform.region_revocations insert': REVOKED,
  'platform.region_revocations update': REVOKED,
  'platform.region_revocations delete': REVOKED,
  'platform.regions insert': REGION,
  'platform.regions update': REGION,
  'platform.regions delete': REGION,
  'platform.region_setups update':
    '`region_setup_put` marks by itself; a setup that is done is not sent, and a move marks the tenant',
  'platform.region_setups delete': 'goes with its tenant, or with its move to the control plane',
  'auth.user insert': 'a new person is no member and has no session yet: those mark',
  'auth.user delete': 'refused while the person is a member; each session it takes along marks',
};
/** `<table>.<column>` that the functions read and no `when` names, and why. */
const NO_COLUMN: Record<string, string> = {
  'platform.tenants.id': 'the id of a tenant never changes: every other table names it',
  'platform.plans.key': 'the foreign key of the tenants refuses it for a plan a tenant is on',
  'platform.trial_offers.id': 'the foreign key of tenant_billing refuses it for an offer in use',
  'auth.session.id': 'never changes; a session that ends is noted by it',
  'auth.session.created_at': 'never changes',
  'auth.user.id': 'never changes: members and sessions name it',
  'platform.databases.id': 'never changes (trigger of 3114)',
  'platform.databases.region': 'never changes (trigger databases_region_fixed, 3111)',
};

/**
 * Each column of the tables sessions, members and databases are copied from that no `when`
 * compares, and why its change need not reach a region.
 */
const NOT_SENT: Record<string, Record<string, string>> = {
  'auth.session': {
    id: 'never changes; a session that ends is noted by it',
    created_at: 'sent, and never changes',
    updated_at: 'bookkeeping of the sign-in library, not sent',
    ip_address: 'shown in the list of sessions, which the platform answers',
    user_agent: 'shown in the list of sessions, which the platform answers',
    active_organization_id: 'the tenant of a request comes from its host, never from here',
    handoff_id: 'names the hand-off the session came from, which only the platform reads',
  },
  'auth.user': {
    id: 'never changes',
    email_verified: 'asked when a person signs in, which the platform does',
    image: 'not sent: a region knows people by name and email address',
    created_at: 'not sent, and never changes',
    updated_at: 'bookkeeping of the sign-in library, not sent',
    stripe_customer_id: 'billing is done by the platform',
  },
  'auth.member': {
    id: 'not sent: a member is the pair of tenant and user',
    role: 'the roles of a tenant lie in its own database',
    created_at: 'not sent, and never changes',
  },
  'platform.databases': {
    id: 'never changes (the primary key tenants and credentials name)',
    region: 'never changes (trigger databases_region_fixed, 3111)',
    note: 'a remark for staff',
    accepts_new: 'asked when a tenant is placed, which the platform does',
    max_tenants: 'a limit of the placement, which the platform does',
    max_bytes: 'a limit of the placement, which the platform does',
    provider_ref: 'names the database at its provider, for staff',
    size_bytes: 'measured regularly: must leave no mark',
    size_measured_at: 'measured regularly: must leave no mark',
    touched_at: 'written regularly while the database is used: must leave no mark',
    created_at: 'not sent, and never changes',
    updated_at: 'bookkeeping, not sent',
  },
  'platform.database_credentials': {
    key_id:
      'not sent; a credential sealed with another key has another `sealed`, which is compared',
    updated_at: 'bookkeeping, not sent',
  },
};

let db: RegionScratch;
beforeAll(async () => {
  db = await regionScratch();
}, SCRATCH_TIMEOUT_MS);
afterAll(async () => {
  await db?.drop();
}, SCRATCH_TIMEOUT_MS);

/**
 * The tables the functions read, each with the columns they name through its alias; `blind`: where a
 * table is read in a way that hides its columns from this test.
 */
async function reads(sql: Run): Promise<{ found: Map<string, Set<string>>; blind: string[] }> {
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
  const blind = new Set<string>();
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
      let names = false;
      for (const [, column] of text.matchAll(new RegExp(`\\b${alias}\\.(\\w+)`, 'g'))) {
        if (!has.has(column as string)) continue;
        named.add(column as string);
        names = true;
      }
      if (!names) blind.add(`${full}: read in ${name} without an alias that names a column`);
    }
  }
  return { found, blind: [...blind] };
}

/** One line per change of a table or column the functions read that would leave no mark. */
async function unmarked(sql: Run): Promise<string[]> {
  const triggers = await markTriggers(sql);
  const { found, blind } = await reads(sql);
  const out: string[] = [...blind];
  for (const [table, columns] of found) {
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

/** One line per column of the tables of `NOT_SENT` that is neither compared nor explained, or both. */
async function unclassified(sql: Run): Promise<string[]> {
  const triggers = (await markTriggers(sql)).filter((t) => t.ops.includes('update'));
  const columns = await sql<{ table: string; column: string }>(
    `select n.nspname || '.' || c.relname as "table", a.attname::text as "column"
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      where c.relkind = 'r' and n.nspname || '.' || c.relname = any($1::text[])`,
    [Object.keys(NOT_SENT)],
  );
  const out: string[] = [];
  for (const [table, reasons] of Object.entries(NOT_SENT)) {
    const own = columns.filter((c) => c.table === table).map((c) => c.column);
    const marks = triggers.filter((t) => t.table === table);
    for (const column of new Set([...own, ...Object.keys(reasons)])) {
      const name = `${table}.${column}`;
      const compared = marks.some((t) => t.compares === null || t.compares.includes(column));
      if (!own.includes(column)) out.push(`${name}: no such column`);
      else if (compared && reasons[column]) out.push(`${name}: compared, and named as not sent`);
      else if (!compared && !reasons[column]) out.push(`${name}: not classified`);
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
    const { found, blind } = await reads(db.sql);
    expect(blind).toEqual([]);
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
      'platform.service_credits: read in platform_api.region_test_more without an alias that names a column',
    ]);
  });

  it('are missed when a function reads a table in a way that hides its columns', async () => {
    const issues = (body: string) =>
      undone(
        `create or replace function platform_api.auth_subscription_seats(p_tenant_id uuid)
         returns integer language sql security definer set search_path = pg_catalog, auth, pg_temp
         as $fn$ ${body} $fn$`,
        () => unmarked(db.sql),
      );
    const hidden = [
      'auth.subscription: read in platform_api.auth_subscription_seats without an alias that names a column',
    ];
    expect(await issues('select seats from auth.subscription where cancel_at is null')).toEqual(
      hidden,
    );
    expect(await issues('select seats from auth.subscription s where cancel_at is null')).toEqual(
      hidden,
    );
  });

  it('compare every column of the sessions, people, members, databases and credentials, or say why not', async () => {
    expect(await unclassified(db.sql)).toEqual([]);
    expect(
      await undone('alter table auth.session add column frozen_at timestamptz', () =>
        unclassified(db.sql),
      ),
    ).toEqual(['auth.session.frozen_at: not classified']);
    expect(
      await undone('drop trigger region_mark_member_update on auth.member', () =>
        unclassified(db.sql),
      ),
    ).toEqual([
      'auth.member.organization_id: not classified',
      'auth.member.user_id: not classified',
    ]);
  });
});
