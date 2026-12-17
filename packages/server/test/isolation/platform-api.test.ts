// K1, the platform functions: every function of schema `platform_api` that `erp_client` may
// execute (from the catalog), called as erp_client with ids of tenant B in place of A's, among
// them B's member, invitation and subscription ids. The registry
// (packages/server/test/isolation-inputs/platform-api.ts) gives each argument and the ids to swap;
// a function without an entry fails. A swapped call answers nothing of B, or refuses, unless the
// contract has the function trust that id (tenancy.md §3); nothing of B changes either way.
// A function erp_client may not execute has no entry; `branding_set` (F-02) has its own case.
// A function that takes no id and answers data of no tenant (`ACROSS_TENANTS`) has an entry that
// swaps nothing and its own case below.
import './faults.ts';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { ACROSS_TENANTS } from '../isolation-inputs/platform-api.ts';
import type { PlatformArg } from '../isolation-inputs/types.ts';
import { platformInputs } from './registry.ts';
import { changed, createWorld, fingerprint, leaksOf, PLAN, type World } from './world.ts';

const catalog = (
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `select p.proname::text as name from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api'
          and has_function_privilege('erp_client', p.oid, 'EXECUTE') order by 1`,
    ),
  )
).map((r) => String(r.name));

let w: World;
let before: Record<string, string>;
beforeAll(async () => {
  w = await createWorld(testApp());
  before = await fingerprint(w.b);
}, 180_000);

/** A jsonb argument as JSON text; a `uuid[]` argument as an array literal (`{a,b}`). */
const encode = (arg: PlatformArg, value: unknown): unknown => {
  if (arg.type === 'jsonb' && value !== null) return JSON.stringify(value);
  if (arg.type === 'uuid[]' && Array.isArray(value)) return `{${value.join(',')}}`;
  return value;
};

/** The rows the call answers as erp_client, or the SQLSTATE it is refused with. */
async function callAsClient(name: string, args: PlatformArg[], values: unknown[]) {
  const params = args.map((a, i) => `$${i + 1}::${a.type}`).join(', ');
  return withConn('client', 'platform', (c) =>
    c
      .query(
        `select * from platform_api.${name}(${params})`,
        values.map((v, i) => encode(args[i] as PlatformArg, v)),
      )
      .then(
        (rows) => ({ rows, code: null as string | null }),
        (e: { code?: string }) => ({ rows: [], code: String(e.code ?? e) }),
      ),
  );
}

/**
 * Runs `fn` on one connection of `role` in a transaction that is always rolled back: the functions
 * that act on every tenant (`billing_advance`, `billing_notices_claim`) leave the shared test
 * database as it was for the files that run beside this one.
 */
async function rolledBack<T>(
  role: 'client' | 'migrator',
  fn: (c: SqlRunner) => Promise<T>,
): Promise<T> {
  return withConn(role, 'platform', async (c) => {
    await c.query('begin');
    try {
      await c.query(`set local lock_timeout = '10s'`);
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}

/** Rows this transaction inserted, updated and deleted so far, per table (any role may read it). */
async function writesOf(c: SqlRunner): Promise<Record<string, number[]>> {
  const rows = await c.query(
    `select schemaname::text || '.' || relname::text as t,
            n_tup_ins::int as i, n_tup_upd::int as u, n_tup_del::int as d
       from pg_stat_xact_user_tables`,
  );
  return Object.fromEntries(
    rows.map((r) => [String(r.t), [Number(r.i), Number(r.u), Number(r.d)]]),
  );
}

/** `<table> insert|update|delete` for each count that grew between the two readings. */
function written(before: Record<string, number[]>, after: Record<string, number[]>): string[] {
  const verbs = ['insert', 'update', 'delete'];
  const out: string[] = [];
  for (const [table, counts] of Object.entries(after)) {
    counts.forEach((n, i) => {
      if (n > (before[table]?.[i] ?? 0)) out.push(`${table} ${verbs[i]}`);
    });
  }
  return out.sort();
}

type Snapshot = Record<string, { row: Record<string, unknown>; mine: boolean }>;

/** Every row of a platform table by its key, and whether this transaction wrote it. */
async function rowsOf(c: SqlRunner, table: string, key: string): Promise<Snapshot> {
  const rows = await c.query(
    `select x.${key}::text as id, to_jsonb(x) as row,
            (x.xmin::text)::int8 = txid_current() % 4294967296 as mine
       from platform.${table} x`,
  );
  return Object.fromEntries(
    rows.map((r) => [
      String(r.id),
      { row: r.row as Record<string, unknown>, mine: r.mine === true },
    ]),
  );
}

/** The columns that differ from `before` in each row this transaction wrote. */
function columnsWritten(before: Snapshot, after: Snapshot): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [id, now] of Object.entries(after)) {
    if (!now.mine) continue;
    const old = before[id]?.row ?? {};
    const cols = Object.keys(now.row).filter(
      (k) => JSON.stringify(now.row[k]) !== JSON.stringify(old[k]),
    );
    if (cols.length > 0) out[id] = cols.sort();
  }
  return out;
}

const BIG = 1_000_000;
const daysAgo = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString();

describe('the platform functions, as erp_client', () => {
  it('reads the functions from the catalog, and the registry names no other', () => {
    expect(catalog.length).toBeGreaterThan(10);
    expect(Object.keys(platformInputs).filter((n) => !catalog.includes(n))).toEqual([]);
    // An entry that swaps no id would make no case: the function would be covered in name only.
    // The functions that take no id at all are pinned by name and each has its own case below.
    expect(Object.keys(ACROSS_TENANTS)).toEqual([
      'plans_public',
      'billing_advance',
      'billing_notices_claim',
    ]);
    const swapless = Object.entries(platformInputs)
      .filter(([n]) => !Object.hasOwn(ACROSS_TENANTS, n))
      .filter(([, e]) => !e.args.some((a) => (a.swap ?? []).length > 0))
      .map(([n]) => n);
    expect(swapless, 'functions whose entry swaps no id of B').toEqual([]);
  });

  for (const name of catalog) {
    const entry = platformInputs[name];
    if (!entry) {
      it(`platform function ${name}: has an entry in packages/server/test/isolation-inputs/platform-api.ts`, () => {
        expect.fail(`no isolation input for platform_api.${name}`);
      });
      continue;
    }
    entry.args.forEach((arg, index) => {
      for (const kind of arg.swap ?? []) {
        it(`platform function ${name}: argument ${index + 1} is B's ${kind} in place of A's ${arg.id}`, async () => {
          if (!arg.id) throw new Error(`argument ${index + 1} of ${name} swaps but names no id`);
          const swapped = w.b.ids[kind];
          const ids = { ...w.a.ids, [arg.id]: swapped };
          const values = entry.args.map((a, i) => (i === index ? a.value(ids) : a.value(w.a.ids)));
          expect(JSON.stringify(values[index]), 'the argument carries the swapped id').toContain(
            String(swapped),
          );
          const answer = await callAsClient(name, entry.args, values);
          if (!entry.trusted?.includes(kind)) {
            expect(leaksOf(answer.rows, w.b, [String(swapped)]), JSON.stringify(answer)).toEqual(
              [],
            );
          }
          expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
        });
      }
    });
  }

  // ACROSS_TENANTS: `plans_public` (migration 0641) takes no id. As erp_client it answers the
  // active public plans, each row exactly the plan columns, and no id of A or B; nothing of B
  // changes.
  it('platform function plans_public: answers plan data only, no id of either tenant', async () => {
    expect(catalog, 'erp_client may execute it').toContain('plans_public');
    expect(platformInputs.plans_public?.args).toEqual([]);
    const answer = await callAsClient('plans_public', [], []);
    expect(answer.code).toBeNull();
    const columns = 'description features key limits name seat_max seat_min sort';
    for (const row of answer.rows) expect(Object.keys(row).sort().join(' ')).toBe(columns);
    // Every plan it answers is active and public; the world's own plan is neither.
    const keys = answer.rows.map((r) => String(r.key));
    const hidden = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select key from platform.plans
          where key = any($1::text[]) and not (status = 'active' and public)`,
        [keys],
      ),
    );
    expect(hidden).toEqual([]);
    expect(keys).not.toContain('isolation');
    expect(leaksOf(answer.rows, w.b, [])).toEqual([]);
    expect(leaksOf(answer.rows, w.a, [])).toEqual([]);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `billing_advance` (migration 0644) takes no id and acts on every tenant, so
  // every call runs in a transaction that is rolled back. As erp_client: with A overdue for 60
  // days (`billing_set_past_due`, in the same transaction) it stores A as `shut` and writes
  // nothing but `tenant_billing` rows and, for an ended card-less trial of the shared database,
  // `tenants` rows; A stays active (a failed payment never closes a tenant). Its rows are exactly
  // tenant id and two state names, none of B (B's state is in line). As the migrator, with three
  // planted tenants: every row the call wrote differs from before only in
  // `tenant_billing.state`/`state_since` or `tenants.status`/`closed_at`, and only a tenant whose
  // card-less trial ended is closed. Nothing of B changes.
  it('platform function billing_advance: in a rolled-back transaction, changes only the stored state and closes only an ended card-less trial', async () => {
    expect(catalog, 'erp_client may execute it').toContain('billing_advance');
    expect(platformInputs.billing_advance?.args.some((a) => a.swap?.length)).toBe(false);
    await rolledBack('client', async (c) => {
      await c.query('select platform_api.billing_set_past_due($1::uuid, $2::timestamptz)', [
        w.a.ids.tenantId,
        daysAgo(60),
      ]);
      const was = await writesOf(c);
      const rows = await c.query('select * from platform_api.billing_advance($1::int)', [BIG]);
      const what = written(was, await writesOf(c));
      expect(what.filter((t) => t !== 'platform.tenants update')).toEqual([
        'platform.tenant_billing update',
      ]);
      for (const row of rows) {
        expect(Object.keys(row).sort().join(' ')).toBe('from_state tenant_id to_state');
      }
      expect(rows).toContainEqual({
        tenant_id: w.a.ids.tenantId,
        from_state: 'active',
        to_state: 'shut',
      });
      const [runtime] = await c.query('select status from platform_api.tenant_runtime($1::uuid)', [
        w.a.ids.tenantId,
      ]);
      expect(runtime?.status).toBe('active');
      expect(leaksOf(rows, w.b, [])).toEqual([]);
      // Again in the same transaction: nothing more to change for A.
      const again = await c.query('select * from platform_api.billing_advance($1::int)', [BIG]);
      expect(again.map((r) => r.tenant_id)).not.toContain(w.a.ids.tenantId);
    });

    await rolledBack('migrator', async (c) => {
      const plant = async (pastDue: string | null, trialEnds: string | null) => {
        const id = newId();
        await c.query(
          `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
           values ($1::uuid, 'K1 billing', $2, 'active', 'eu', 'main', $3)`,
          [id, `k1b${id.replaceAll('-', '').slice(-14)}`, PLAN],
        );
        await c.query(
          `insert into platform.tenant_billing (tenant_id, past_due_since, trial_ends_at)
           values ($1::uuid, $2::timestamptz, $3::timestamptz)`,
          [id, pastDue, trialEnds],
        );
        return id;
      };
      const ended = await plant(null, daysAgo(40));
      const unpaid = await plant(daysAgo(60), null);
      const readOnly = await plant(null, daysAgo(5));
      const billing = await rowsOf(c, 'tenant_billing', 'tenant_id');
      const tenants = await rowsOf(c, 'tenants', 'id');
      const was = await writesOf(c);
      const rows = await c.query('select * from platform_api.billing_advance($1::int)', [BIG]);
      const what = written(was, await writesOf(c));
      expect(what).toEqual(['platform.tenant_billing update', 'platform.tenants update']);
      const to = Object.fromEntries(rows.map((r) => [String(r.tenant_id), r.to_state]));
      expect([to[ended], to[unpaid], to[readOnly]]).toEqual(['closed', 'shut', 'restricted']);
      const billingCols = columnsWritten(billing, await rowsOf(c, 'tenant_billing', 'tenant_id'));
      expect(Object.keys(billingCols).sort()).toEqual(rows.map((r) => String(r.tenant_id)).sort());
      for (const cols of Object.values(billingCols)) {
        expect(cols.filter((k) => k !== 'state' && k !== 'state_since')).toEqual([]);
      }
      const tenantCols = columnsWritten(tenants, await rowsOf(c, 'tenants', 'id'));
      expect(Object.keys(tenantCols)).toContain(ended);
      expect(Object.keys(tenantCols)).not.toContain(unpaid);
      expect(Object.keys(tenantCols)).not.toContain(readOnly);
      for (const [id, cols] of Object.entries(tenantCols)) {
        expect(cols).toEqual(['closed_at', 'status']);
        // Only an active tenant whose card-less trial ended, never one with an overdue payment.
        const b = billing[id]?.row ?? {};
        expect([tenants[id]?.row.status, b.past_due_since, b.trial_ends_at !== null]).toEqual([
          'active',
          null,
          true,
        ]);
        expect(to[id]).toBe('closed');
      }
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `billing_notices_claim` (migration 0644) takes no id and acts on every
  // tenant: as erp_client, in a transaction that is rolled back, with A overdue for 8 days it
  // claims A's newest reminder (`past_due:<date>:d7`, kind `payment_failed`) once, writes nothing
  // but `billing_notices`, and answers exactly tenant id, key and kind, nothing of B (B has
  // nothing due). `billing_notice_sent` then writes only that notice's row. Nothing of B changes.
  it('platform function billing_notices_claim: in a rolled-back transaction, writes only billing_notices and answers only tenant id, key and kind', async () => {
    expect(catalog, 'erp_client may execute it').toContain('billing_notices_claim');
    expect(platformInputs.billing_notices_claim?.args.some((a) => a.swap?.length)).toBe(false);
    await rolledBack('client', async (c) => {
      const since = daysAgo(8);
      await c.query('select platform_api.billing_set_past_due($1::uuid, $2::timestamptz)', [
        w.a.ids.tenantId,
        since,
      ]);
      const was = await writesOf(c);
      const claim = 'select * from platform_api.billing_notices_claim($1::int)';
      const rows = await c.query(claim, [BIG]);
      const what = written(was, await writesOf(c));
      expect(what.filter((t) => t !== 'platform.billing_notices update')).toEqual([
        'platform.billing_notices insert',
      ]);
      for (const row of rows) expect(Object.keys(row).sort().join(' ')).toBe('key kind tenant_id');
      const key = `past_due:${since.slice(0, 10)}:d7`;
      const ofA = rows.filter((r) => r.tenant_id === w.a.ids.tenantId);
      expect(ofA).toEqual([{ tenant_id: w.a.ids.tenantId, key, kind: 'payment_failed' }]);
      expect(leaksOf(rows, w.b, [])).toEqual([]);
      const again = await c.query(claim, [BIG]);
      expect(again.filter((r) => r.tenant_id === w.a.ids.tenantId)).toEqual([]);
      const mid = await writesOf(c);
      await c.query('select platform_api.billing_notice_sent($1::uuid, $2::text)', [
        w.a.ids.tenantId,
        key,
      ]);
      expect(written(mid, await writesOf(c))).toEqual(['platform.billing_notices update']);
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // F-02 (tenancy.md §1.4, migration 0102): `branding_set` is granted to erp_admin only, so the
  // catalog above does not list it and the registry has no entry. The refusal is pinned here.
  it("platform function branding_set: erp_client with B's tenantId is refused with 42501, B's branding stays", async () => {
    expect(catalog, 'erp_client may not execute it').not.toContain('branding_set');
    expect(Object.keys(platformInputs)).not.toContain('branding_set');
    const brandingOfB = async (): Promise<unknown> =>
      (
        await withConn('migrator', 'platform', (c) =>
          c.query('select branding from platform.tenants where id = $1::uuid', [w.b.ids.tenantId]),
        )
      )[0]?.branding;
    const was = await brandingOfB();
    expect(was, 'the world set a logo for B (as erp_admin)').toEqual({
      logoFileId: w.b.ids.fileId,
    });
    const args: PlatformArg[] = [
      { type: 'uuid', value: (t) => t.tenantId },
      { type: 'jsonb', value: () => ({ colors: { primary: '#123456' } }) },
    ];
    const answer = await callAsClient(
      'branding_set',
      args,
      args.map((a) => a.value(w.b.ids)),
    );
    expect(answer).toEqual({ rows: [], code: '42501' });
    expect(await brandingOfB()).toEqual(was);
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });
});
