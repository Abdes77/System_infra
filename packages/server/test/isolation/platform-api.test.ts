// K1, the platform functions: every function of schema `platform_api` that `erp_client` may
// execute (from the catalog), called as erp_client with ids of tenant B in place of A's, among
// them B's member, invitation and subscription ids. The registry
// (packages/server/test/isolation-inputs/platform-api.ts) gives each argument and the ids to swap;
// a function without an entry fails. A swapped call answers nothing of B, or refuses, unless the
// contract has the function trust that id (tenancy.md §3); nothing of B changes either way.
// A function erp_client may not execute has no entry; `branding_set` (F-02) has its own case.
// A function that takes no id and answers data of no tenant (`ACROSS_TENANTS`) has an entry that
// swaps nothing and its own case below.
// A function that takes no argument (`design_default`) can be given no id of B: its entry is
// `args: []`, and its case calls it as erp_client, which must succeed (so the function really
// takes no argument), answer nothing of B and change nothing of B.
import './faults.ts';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { ACROSS_TENANTS } from '../isolation-inputs/platform-api.ts';
import type { PlatformArg } from '../isolation-inputs/types.ts';
import { platformInputs } from './registry.ts';
import {
  changed,
  createWorld,
  fingerprint,
  leaksOf,
  PLAN,
  SIGNUP_PLAN,
  type World,
} from './world.ts';

const signatures = await withConn('migrator', 'platform', (c) =>
  c.query<{ name: string; nargs: number }>(
    `select p.proname::text as name, p.pronargs::int as nargs
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'platform_api'
        and has_function_privilege('erp_client', p.oid, 'EXECUTE') order by 1, 2`,
  ),
);
const catalog = signatures.map((r) => String(r.name));

/** The UTC day `ago` days before today. */
const dayOf = (ago: number): string =>
  new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);

/**
 * The world asked the model for A and B: that use is from before their plans billed it and is never
 * owed. Taken out of the open transaction, so that the amounts below are the cases' own. Yesterday's
 * too: a world made before midnight asked on the day before, and a subscription that began a day ago
 * bills that day.
 */
const noAiUseSoFar = (c: SqlRunner, tenantIds: string[]) =>
  c.query('select platform_api.usage_add($1::jsonb)', [
    JSON.stringify(
      tenantIds.flatMap((tenantId) =>
        [0, 1].map((ago) => ({
          tenantId,
          day: dayOf(ago),
          metric: 'ai_tokens',
          value: 0,
          set: true,
        })),
      ),
    ),
  ]);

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
  isolation: 'read committed' | 'repeatable read' = 'read committed',
): Promise<T> {
  return withConn(role, 'platform', async (c) => {
    await c.query(`begin isolation level ${isolation}`);
    try {
      await c.query(`set local lock_timeout = '10s'`);
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
}

/**
 * As `rolledBack` as the migrator, for a case that compares two pictures of whole tables: the
 * transaction sees nothing that another file commits between them. When a row it
 * writes was changed by another file since it began, PostgreSQL ends it with 40001: nothing was told
 * yet, and the case is done again from its beginning, on new pictures.
 */
async function rolledBackOnOnePicture(fn: (c: SqlRunner) => Promise<void>): Promise<void> {
  for (let more = 20; ; more -= 1) {
    try {
      return await rolledBack('migrator', fn, 'repeatable read');
    } catch (error) {
      if (more === 0 || (error as { code?: string }).code !== '40001') throw error;
    }
  }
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
    // The functions that take no id at all are pinned by name and each has its own case below;
    // an entry without arguments has its own case below too.
    expect(Object.keys(ACROSS_TENANTS)).toEqual([
      'plans_public',
      'billing_advance',
      'billing_notices_claim',
      'billing_notices_claim_region',
      'billing_ends_to_check',
      'billing_end_wishes_take',
      'tenant_prices_due',
      'hostnames_leaving',
      'hostnames_connected',
      'intake_profiles_by_signature',
      'meter_due',
      'plan_prices_in_use',
      'plan_price_get',
      'plan_price_by_stripe',
      'offer_price',
      'billing_price_differs',
    ]);
    const swapless = Object.entries(platformInputs)
      .filter(([n]) => !Object.hasOwn(ACROSS_TENANTS, n))
      .filter(([, e]) => e.args.length > 0 && !e.args.some((a) => (a.swap ?? []).length > 0))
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
    if (entry.args.length === 0) {
      it(`platform function ${name}: takes no argument, answers nothing of B and changes nothing of B`, async () => {
        // Every form of it in the catalog takes no argument: an entry `args: []` cannot hide a
        // function whose arguments all have defaults (TDSNS10).
        expect(
          signatures.filter((s) => s.name === name).map((s) => s.nargs),
          'the argument counts of its forms in the catalog',
        ).toEqual(signatures.filter((s) => s.name === name).map(() => 0));
        const answer = await callAsClient(name, [], []);
        expect(answer.code, 'the call without arguments succeeds').toBeNull();
        expect(leaksOf(answer.rows, w.b), JSON.stringify(answer)).toEqual([]);
        expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
      });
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

  // ACROSS_TENANTS: the price lines (migration 4220). As erp_client with an id of no line: nothing, or a
  // refusal. With a line of B's plan, planted in a transaction that is rolled back (a line cannot be
  // deleted): exactly the columns of a line, never who made it, and no id of a tenant; only the alert
  // writes, and only `alerts`.
  it('platform functions of price lines: answer lines without their maker and no id of either tenant; the alert writes only alerts', async () => {
    const [draft, line, maker] = [newId(), newId(), newId()];
    for (const name of [
      'plan_price_get',
      'plan_price_by_stripe',
      'offer_price',
      'billing_price_differs',
    ]) {
      const args = platformInputs[name]?.args ?? [];
      const answer = await callAsClient(
        name,
        args,
        args.map((a) => a.value(w.a.ids)),
      );
      expect(answer.rows, name).toEqual([]);
      expect(answer.code, name).toBe(name === 'billing_price_differs' ? 'P0001' : null);
    }
    const columns =
      'amount_minor currency id in_use interval livemode plan_key seller seller_name stripe_price_id tax used_from';
    const ofPlan = `${columns} ever_in_use sale_currency`.split(' ').sort().join(' ');
    const none = await callAsClient(
      'plan_prices_in_use',
      platformInputs.plan_prices_in_use?.args ?? [],
      ['isolation', false],
    );
    expect(none.rows).toHaveLength(1);
    expect(none.rows[0]).toMatchObject({ ever_in_use: false, sale_currency: null, id: null });
    await rolledBack('migrator', async (c) => {
      for (const id of [draft, line]) {
        await c.query(
          `select platform_api.plan_price_add(
             $1::uuid, $2, 'us', false, 'EUR', 900, 'month', 'exclusive', $3::uuid)`,
          [id, SIGNUP_PLAN, maker],
        );
      }
      await c.query('select platform_api.plan_price_ready($1::uuid, $2)', [line, `price_${line}`]);
      await c.query('select platform_api.plan_price_use($1::uuid)', [line]);
      const was = await writesOf(c);
      const inUse = await c.query(
        'select * from platform_api.plan_prices_in_use($1::text, $2::bool)',
        [SIGNUP_PLAN, false],
      );
      expect(inUse.map((r) => r.id)).toEqual([line]);
      expect(
        Object.keys(inUse[0] ?? {})
          .sort()
          .join(' '),
      ).toBe(ofPlan);
      const got = await c.query('select * from platform_api.plan_price_get($1::uuid)', [line]);
      const byStripe = await c.query('select * from platform_api.plan_price_by_stripe($1::text)', [
        `price_${line}`,
      ]);
      // The same line by a version of an offer that names it (migration 4240).
      const offerId = newId();
      await c.query(
        `insert into platform.trial_offers
           (id, scope, code, plan_key, days, card_required, price_id, created_by)
         values ($1::uuid, 'campaign', $2, $3, 14, true, $4::uuid, $5::uuid)`,
        [offerId, `k1price-${offerId.slice(-12)}`, SIGNUP_PLAN, line, maker],
      );
      const byOffer = await c.query('select * from platform_api.offer_price($1::uuid)', [offerId]);
      expect(written(was, await writesOf(c))).toEqual(['platform.trial_offers insert']);
      for (const rows of [got, byStripe, byOffer]) {
        expect(rows).toHaveLength(1);
        expect(
          Object.keys(rows[0] ?? {})
            .sort()
            .join(' '),
        ).toBe(columns);
      }
      await c.query(`select platform_api.billing_price_differs($1::uuid, 'differs')`, [line]);
      expect(written(was, await writesOf(c))).toEqual([
        'platform.alerts insert',
        'platform.trial_offers insert',
      ]);
      const alerts = await c.query('select * from platform.alerts where key = $1', [
        `billing_price_differs:${line}`,
      ]);
      expect(alerts).toHaveLength(1);
      for (const rows of [inUse, got, byStripe, byOffer, alerts]) {
        expect(JSON.stringify(rows)).not.toContain(maker);
        expect(leaksOf(rows, w.a, [])).toEqual([]);
        expect(leaksOf(rows, w.b, [])).toEqual([]);
      }
    });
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

    await rolledBackOnOnePicture(async (c) => {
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

  // ACROSS_TENANTS: `billing_notices_claim_region` (migration 3110) takes a region and no tenant id:
  // as erp_client, in a transaction that is rolled back, with A overdue for 8 days, `na` (which
  // serves no tenant here) claims and writes nothing; `eu` claims A's newest reminder once, writes
  // nothing but `billing_notices` and answers exactly tenant id, key and kind, nothing of B.
  it('platform function billing_notices_claim_region: in a rolled-back transaction, claims only for the region that serves the tenant, writes only billing_notices and answers only tenant id, key and kind', async () => {
    expect(catalog, 'erp_client may execute it').toContain('billing_notices_claim_region');
    const args = platformInputs.billing_notices_claim_region?.args ?? [];
    expect(args.some((a) => a.swap?.length)).toBe(false);
    await rolledBack('client', async (c) => {
      const since = daysAgo(8);
      await c.query('select platform_api.billing_set_past_due($1::uuid, $2::timestamptz)', [
        w.a.ids.tenantId,
        since,
      ]);
      const was = await writesOf(c);
      const claim = 'select * from platform_api.billing_notices_claim_region($1::text, $2::int)';
      expect(await c.query(claim, ['na', BIG])).toEqual([]);
      expect(written(was, await writesOf(c))).toEqual([]);
      const rows = await c.query(claim, ['eu', BIG]);
      const what = written(was, await writesOf(c));
      expect(what.filter((t) => t !== 'platform.billing_notices update')).toEqual([
        'platform.billing_notices insert',
      ]);
      for (const row of rows) expect(Object.keys(row).sort().join(' ')).toBe('key kind tenant_id');
      const key = `past_due:${since.slice(0, 10)}:d7`;
      const ofA = rows.filter((r) => r.tenant_id === w.a.ids.tenantId);
      expect(ofA).toEqual([{ tenant_id: w.a.ids.tenantId, key, kind: 'payment_failed' }]);
      expect(leaksOf(rows, w.b, [])).toEqual([]);
      const again = await c.query(claim, ['eu', BIG]);
      expect(again.filter((r) => r.tenant_id === w.a.ids.tenantId)).toEqual([]);
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `billing_ends_to_check` (migration 5991) takes a region and no tenant id: as
  // erp_client, in a transaction that is rolled back, with A's subscription cancelled to a day that passed,
  // `na` (which serves no tenant here) is given nothing and writes nothing; `eu` is given A's, writes nothing
  // but `billing_end_checks` and answers exactly four columns, nothing of B.
  it('platform function billing_ends_to_check: in a rolled-back transaction, answers only for the region that serves the tenant, writes only billing_end_checks and answers only tenant id, Stripe id, day and flag', async () => {
    expect(catalog, 'erp_client may execute it').toContain('billing_ends_to_check');
    const args = platformInputs.billing_ends_to_check?.args ?? [];
    expect(args.some((a) => a.swap?.length)).toBe(false);
    await rolledBack('client', async (c) => {
      const sub = 'sub_k1_late_end';
      const day = daysAgo(1);
      await c.query('select platform_api.auth_subscription_save($1::jsonb)', [
        JSON.stringify({
          id: newId(),
          plan: PLAN,
          reference_id: w.a.ids.tenantId,
          stripe_subscription_id: sub,
          status: 'active',
          period_end: day,
          cancel_at_period_end: true,
        }),
      ]);
      const was = await writesOf(c);
      const check = 'select * from platform_api.billing_ends_to_check($1::text, $2::int)';
      expect(await c.query(check, ['na', BIG])).toEqual([]);
      expect(written(was, await writesOf(c))).toEqual([]);
      const rows = await c.query(check, ['eu', BIG]);
      expect(
        written(was, await writesOf(c)).filter((t) => t !== 'platform.billing_end_checks update'),
      ).toEqual(['platform.billing_end_checks insert']);
      expect(rows.filter((r) => r.stripe_subscription_id === sub)).toEqual([
        {
          tenant_id: w.a.ids.tenantId,
          stripe_subscription_id: sub,
          planned_end: new Date(day),
          report: false,
        },
      ]);
      expect(leaksOf(rows, w.b, [])).toEqual([]);
      const mid = await writesOf(c);
      await c.query('select platform_api.billing_end_answered($1::text)', [sub]);
      expect(written(mid, await writesOf(c))).toEqual(['platform.billing_end_checks update']);
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `billing_end_wishes_take` (migration 5994), in the same way: a wish of A that is due is
  // given to `eu` alone, with exactly five columns and nothing of B, and writes only `billing_end_wishes`. The
  // two rows it rests on are planted: an `unpaid` subscription and a debt clock of A. By the migrator, since only
  // it can move the last try to an earlier day; the function runs with the same rights for whoever calls it.
  it('platform function billing_end_wishes_take: in a rolled-back transaction, answers only for the region that serves the tenant, writes only billing_end_wishes and answers only tenant id, Stripe id, day, what to do and time', async () => {
    expect(catalog, 'erp_client may execute it').toContain('billing_end_wishes_take');
    const args = platformInputs.billing_end_wishes_take?.args ?? [];
    expect(args.some((a) => a.swap?.length)).toBe(false);
    await rolledBack('migrator', async (c) => {
      const sub = 'sub_k1_wish';
      const day = daysAgo(-9);
      await c.query(
        'update platform.tenant_billing set past_due_since = now() where tenant_id = $1',
        [w.a.ids.tenantId],
      );
      // Nothing of A goes on: what runs is cancelled to its period's end.
      await c.query(
        `update auth.subscription set cancel_at_period_end = true where reference_id = $1`,
        [w.a.ids.tenantId],
      );
      await c.query(
        `insert into auth.subscription (id, plan, reference_id, stripe_subscription_id, status, seats)
         values ($1::uuid, $2, $3::uuid, $4, 'unpaid', 1)`,
        [newId(), PLAN, w.a.ids.tenantId, sub],
      );
      const wish =
        'select platform_api.billing_end_wish($1::uuid, $2::text, $3::timestamptz) as ok';
      expect(await c.query(wish, [w.b.ids.tenantId, sub, day])).toEqual([{ ok: false }]);
      expect(await c.query(wish, [w.a.ids.tenantId, sub, day])).toEqual([{ ok: true }]);
      await c.query('update platform.billing_end_wishes set tried_at = $1::timestamptz', [
        daysAgo(2),
      ]);
      const was = await writesOf(c);
      const take = 'select * from platform_api.billing_end_wishes_take($1::text, $2::int)';
      expect(await c.query(take, ['na', BIG])).toEqual([]);
      const rows = await c.query(take, ['eu', BIG]);
      expect(rows.filter((r) => r.stripe_subscription_id === sub)).toEqual([
        {
          tenant_id: w.a.ids.tenantId,
          stripe_subscription_id: sub,
          last_day: expect.any(Date),
          todo: 'ask',
          tried_at: expect.any(Date),
        },
      ]);
      expect(written(was, await writesOf(c))).toContain('platform.billing_end_wishes update');
      expect(
        written(was, await writesOf(c)).filter(
          (t) => !/^platform\.(billing_end_wishes|alerts) (update|delete)$/.test(t),
        ),
      ).toEqual([]);
      expect(leaksOf(rows, w.b, [])).toEqual([]);
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `hostnames_connected` (migration 6001) takes a region and a place to go on from, no
  // tenant id: the names that are connected, not those only asked for nor the workspace's own address,
  // for the region that serves them. In a transaction that is rolled back; it writes nothing.
  it('platform function hostnames_connected: answers only connected names, only for the region that serves them', async () => {
    expect(catalog, 'erp_client may execute it').toContain('hostnames_connected');
    expect(platformInputs.hostnames_connected?.args.some((a) => a.swap?.length)).toBe(false);
    const names = { a: `${newId()}.example.test`, asked: `${newId()}.example.test` };
    await rolledBack('migrator', async (c) => {
      const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
      const ask = async (region = 'eu') =>
        (
          await c.query('select * from platform_api.hostnames_connected($1::text, null, 1000)', [
            region,
          ])
        ).filter((r) => r.tenant_id === a || r.tenant_id === b);
      const before = await ask();
      await c.query(
        `insert into platform.portal_domains (hostname, tenant_id, status)
         values ($1, $3::uuid, 'active'), ($2, $4::uuid, 'pending')`,
        [names.a, names.asked, a, b],
      );
      const added = (rows: Record<string, unknown>[]) =>
        rows.filter((r) => !before.some((was) => was.hostname === r.hostname));
      for (const status of ['active', 'closed']) {
        await c.query('update platform.tenants set status = $2 where id = $1::uuid', [a, status]);
        expect(added(await ask())).toEqual([{ tenant_id: a, hostname: names.a }]);
      }
      expect(await ask('na')).toEqual([]);
    });
  });

  // ACROSS_TENANTS: `hostnames_leaving` (migrations 2091 and 4503) takes a region and no tenant id: nothing of a
  // workspace that is active, nor of a closed one whose deletion is at any other point; of one that
  // waits for its names just those, for the region that serves it. All of it in a transaction that is
  // rolled back; it writes nothing.
  it('platform function hostnames_leaving: answers only the names of a workspace whose deletion waits for them, only for its region', async () => {
    expect(catalog, 'erp_client may execute it').toContain('hostnames_leaving');
    expect(platformInputs.hostnames_leaving?.args.some((a) => a.swap?.length)).toBe(false);
    const own = () => `${newId()}.example.test`;
    const names = { a: own(), b: own(), site: own(), free: own(), siteOfB: own() };
    await rolledBack('migrator', async (c) => {
      const ask = async (region = 'eu') =>
        (await c.query('select * from platform_api.hostnames_leaving($1::text, 1000)', [region]))
          .filter((r) => Object.values(names).includes(String(r.hostname)))
          .map(({ tenant_id, kind, hostname, status }) => [tenant_id, kind, hostname, status]);
      const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
      await c.query(
        `insert into platform.tenant_domains (hostname, tenant_id, kind, status)
         values ($1, $2::uuid, 'custom', 'active')`,
        [names.a, a],
      );
      await c.query(
        `insert into platform.portal_domains (hostname, tenant_id, status)
         values ($1, $2::uuid, 'pending')`,
        [names.b, b],
      );
      // Never looked at, and after the workspace's in that order; the free address is ours.
      for (const [hostname, tenant, kind] of [
        [names.site, a, 'custom'],
        [names.free, a, 'subdomain'],
        [names.siteOfB, b, 'custom'],
      ]) {
        await c.query(
          `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status)
           values ($1, $2::uuid, $3::uuid, $4, 'active')`,
          [hostname, tenant, newId(), kind],
        );
      }
      expect(await ask()).toEqual([]);
      const operation = newId();
      await c.query(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor, not_before)
         values ($1::uuid, $2::uuid, 'delete', 'running', '{"phase":"names"}', now())`,
        [operation, a],
      );
      // Not while it is active, whatever an operation says.
      expect(await ask()).toEqual([]);
      await c.query(
        `update platform.tenants set status = 'closed' where id in ($1::uuid, $2::uuid)`,
        [a, b],
      );
      expect(await ask()).toEqual([
        [a, 'workspace', names.a, 'active'],
        [a, 'site', names.site, 'active'],
      ]);
      expect(await ask('na')).toEqual([]);
      for (const [state, phase] of [
        ['running', 'purge'],
        ['running', 'platform'],
        ['queued', 'names'],
        ['failed', 'names'],
      ]) {
        await c.query(
          `update platform.tenant_operations
              set state = $2, cursor = jsonb_build_object('phase', $3::text) where id = $1::uuid`,
          [operation, state, phase],
        );
        expect(await ask(), `${state} ${phase}`).toEqual([]);
      }
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `intake_profiles_by_signature` (migration 4030) takes no id. With the offers of
  // A and of B behind one published profile it answers the five members staff published and no id,
  // name or count of either tenant; it writes nothing. The profile and what stands behind it are
  // planted in a transaction of the migrator that is rolled back; as erp_client, afterwards, the
  // same call succeeds and finds nothing.
  it('platform function intake_profiles_by_signature: answers what staff published, no id, name or count of the tenants behind it', async () => {
    expect(catalog, 'erp_client may execute it').toContain('intake_profiles_by_signature');
    expect(platformInputs.intake_profiles_by_signature?.args.some((a) => a.swap?.length)).toBe(
      false,
    );
    const id = newId();
    const signature = `${newId()}${newId()}`.replaceAll('-', '');
    const profile = { name: 'K1 known system', body: { version: 1, from: ['k1 header'] } };
    await rolledBack('migrator', async (c) => {
      await c.query(
        `insert into platform.intake_profiles (id, name, state, signatures, body)
         values ($1::uuid, $2, 'published', array[$3::text], $4::text::jsonb)`,
        [id, profile.name, signature, JSON.stringify(profile.body)],
      );
      const behind = await c.query(
        `update platform.intake_profile_offers set state = 'published', profile_id = $1::uuid
          where id = any($2::uuid[]) returning id`,
        [id, [w.a.ids.intakeOfferId, w.b.ids.intakeOfferId]],
      );
      expect(behind).toHaveLength(2);
      const was = await writesOf(c);
      const rows = await c.query(
        'select * from platform_api.intake_profiles_by_signature($1::text[])',
        [[signature]],
      );
      expect(rows).toEqual([{ id, ...profile, version: 1, signatures: [signature] }]);
      expect(leaksOf(rows, w.b, [])).toEqual([]);
      expect(leaksOf(rows, w.a, [])).toEqual([]);
      expect(written(was, await writesOf(c))).toEqual([]);
    });
    const answer = await callAsClient(
      'intake_profiles_by_signature',
      platformInputs.intake_profiles_by_signature?.args ?? [],
      [`{${signature}}`],
    );
    expect(answer).toEqual({ rows: [], code: null });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // `meter_open` (no argument) and ACROSS_TENANTS: `meter_due` (migration 0670; its id only says
  // where a page starts), both over every tenant: as erp_client, in a transaction that is rolled
  // back. In it A gets a plan with an allowance of 100 tokens billed beyond, a subscription with a
  // customer and 150 tokens of use, all through functions the client role has. `meter_open` writes
  // nothing but `meter_reports`; `meter_due` writes nothing and answers exactly its named columns,
  // A's row and none of B (B has no row). Nothing of B changes.
  it('platform functions meter_open and meter_due: in a rolled-back transaction, write only meter_reports and nothing, and answer only the named columns, none of B', async () => {
    expect(catalog, 'erp_client may execute both').toEqual(
      expect.arrayContaining(['meter_due', 'meter_open']),
    );
    expect(platformInputs.meter_open?.args).toEqual([]);
    expect(platformInputs.meter_due?.args.some((a) => a.swap?.length)).toBe(false);
    const plan = `k1meter_${newId().slice(-12)}`;
    const [customer, subscription] = [`cus_${newId()}`, `sub_${newId()}`];
    await withConn('migrator', 'platform', (c) =>
      c.query('insert into platform.plans (key, name, limits) values ($1, $1, $2::jsonb)', [
        plan,
        JSON.stringify({ 'ai.overage': 1, 'ai.tokens_month': 100 }),
      ]),
    );
    try {
      await rolledBack('client', async (c) => {
        const [now] = await c.query(
          `select to_char(now() at time zone 'utc', 'YYYY-MM-DD') as day`,
        );
        const day = String(now?.day);
        // As in a run over midnight: the world of A asked the model on the day before.
        await c.query('select platform_api.usage_add($1::jsonb)', [
          JSON.stringify([
            { tenantId: w.a.ids.tenantId, day: dayOf(1), metric: 'ai_tokens', value: 7_803 },
          ]),
        ]);
        await noAiUseSoFar(c, [w.a.ids.tenantId]);
        // The change of the plan notes A at once (the triggers of 0670): its row is there from now on.
        const first = await writesOf(c);
        await c.query('select platform_api.tenant_set_plan($1::uuid, $2::text)', [
          w.a.ids.tenantId,
          plan,
        ]);
        expect(written(first, await writesOf(c))).toEqual([
          'platform.meter_reports insert',
          'platform.tenants update',
        ]);
        await c.query('select platform_api.auth_subscription_save($1::jsonb)', [
          JSON.stringify({
            id: newId(),
            plan,
            reference_id: w.a.ids.tenantId,
            stripe_customer_id: customer,
            stripe_subscription_id: subscription,
            status: 'active',
            period_start: daysAgo(1),
          }),
        ]);
        // Nothing left to open for A; other files' tenants may be noted.
        const was = await writesOf(c);
        await c.query('select platform_api.meter_open()');
        const what = written(was, await writesOf(c));
        expect(what.filter((t) => !t.startsWith('platform.meter_reports '))).toEqual([]);
        await c.query('select platform_api.usage_add($1::jsonb)', [
          JSON.stringify([
            { tenantId: w.a.ids.tenantId, day, metric: 'ai_tokens', value: 150, set: true },
          ]),
        ]);
        const used = await writesOf(c);
        await c.query('select platform_api.meter_open()');
        const opened = await writesOf(c);
        expect(written(used, opened)).toEqual(['platform.meter_reports update']);
        const due = 'select * from platform_api.meter_due($1::int, $2::uuid)';
        const rows = await c.query(due, [BIG, null]);
        expect(written(opened, await writesOf(c))).toEqual([]);
        for (const row of rows) {
          expect(Object.keys(row).sort().join(' ')).toBe(
            'allowance customer_id item_known live metric month owed pending plan_key reported subscription_id tenant_id used',
          );
        }
        const ofA = rows.filter((r) => r.tenant_id === w.a.ids.tenantId);
        expect(ofA).toHaveLength(1);
        expect(ofA[0]).toMatchObject({
          metric: 'ai_tokens',
          plan_key: plan,
          live: true,
          item_known: false,
          customer_id: customer,
          subscription_id: subscription,
        });
        expect([ofA[0]?.used, ofA[0]?.allowance, ofA[0]?.owed].map(Number)).toEqual([150, 100, 50]);
        expect(rows.filter((r) => r.tenant_id === w.b.ids.tenantId)).toEqual([]);
        expect(leaksOf(rows, w.b, [])).toEqual([]);
        // B's id as the start of a page: still nothing of B.
        expect(leaksOf(await c.query(due, [BIG, w.b.ids.tenantId]), w.b, [])).toEqual([]);
      });
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.plans where key = $1', [plan]),
      );
    }
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // The triggers of migration 0670 (step T06DR03): a change of A's plan, trial or payment notes A's use.
  // B has a row of its own and use that no pass has noted. Rolled back.
  it('the meter triggers: a change of A writes the meter row of A and nothing of B, whose use stays as noted last', async () => {
    const plans = [1, 2].map((n) => `k1note${n}_${newId().slice(-12)}`);
    const [plan = '', other = ''] = plans;
    await withConn('migrator', 'platform', async (c) => {
      for (const [n, key] of plans.entries()) {
        await c.query('insert into platform.plans (key, name, limits) values ($1, $1, $2::jsonb)', [
          key,
          JSON.stringify({ 'ai.overage': 1, 'ai.tokens_month': 100 + n * 50 }),
        ]);
      }
    });
    try {
      await rolledBack('migrator', async (c) => {
        const both = [w.a.ids.tenantId, w.b.ids.tenantId];
        await noAiUseSoFar(c, both);
        for (const id of both) {
          await c.query('select platform_api.tenant_set_plan($1::uuid, $2::text)', [id, plan]);
        }
        const rowsOfTenant = async (id: string) =>
          c.query(
            `select ctid::text as version, m.* from platform.meter_reports m where tenant_id = $1::uuid`,
            [id],
          );
        await c.query('select platform_api.usage_add($1::jsonb)', [
          JSON.stringify(
            both.map((tenantId) => ({
              tenantId,
              day: new Date().toISOString().slice(0, 10),
              metric: 'ai_tokens',
              value: 400,
              set: true,
            })),
          ),
        ]);
        const ofB = await rowsOfTenant(w.b.ids.tenantId);
        expect(ofB).toMatchObject([{ allowance: '100', owed: '0' }]);
        const was = await writesOf(c);
        await c.query('select platform_api.tenant_set_plan($1::uuid, $2::text)', [both[0], other]);
        expect(written(was, await writesOf(c))).toEqual([
          'platform.meter_reports update',
          'platform.tenants update',
        ]);
        await c.query('select platform_api.billing_set_past_due($1::uuid, now())', [both[0]]);
        expect(await rowsOfTenant(w.b.ids.tenantId)).toEqual(ofB);
        expect(await rowsOfTenant(w.a.ids.tenantId)).toMatchObject([{ owed: '250' }]);
      });
      // As erp_client, which has no right on the meter's table: through the functions it may call.
      await rolledBack('client', async (c) => {
        const was = await writesOf(c);
        await c.query('select platform_api.tenant_set_plan($1::uuid, $2::text)', [
          w.a.ids.tenantId,
          plan,
        ]);
        await c.query('select platform_api.auth_subscription_save($1::jsonb)', [
          JSON.stringify({
            id: newId(),
            plan,
            reference_id: w.a.ids.tenantId,
            stripe_subscription_id: `sub_${newId()}`,
            status: 'trialing',
            period_start: daysAgo(-1),
          }),
        ]);
        expect(written(was, await writesOf(c))).toEqual([
          'auth.subscription insert',
          'platform.meter_reports insert',
          'platform.meter_reports update',
          'platform.tenants update',
        ]);
      });
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.plans where key = any($1::text[])', [plans]),
      );
    }
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // The functions of track T06B (migrations 0641 to 0645) called as erp_client with tenant B's
  // own ids, each in a transaction that is rolled back: what the client role learns from each and
  // what it writes, written down and asserted (docs/design/part-06.md 5.3, K1). `plans_public`,
  // `billing_advance` and `billing_notices_claim` take no id and have their cases above.
  describe("what erp_client learns from the T06B functions with tenant B's own ids", () => {
    const callIn = async (c: SqlRunner, text: string, params: unknown[]) =>
      c.query(text, params).then(
        (rows) => ({ rows, code: null as string | null }),
        (e: { code?: string; message?: string }) => ({
          rows: [] as Record<string, unknown>[],
          code: String(e.message ?? e.code),
        }),
      );
    /** Runs the call in a savepoint, so a raised error leaves the transaction usable. */
    const tryCall = async (c: SqlRunner, text: string, params: unknown[]) => {
      await c.query('savepoint learn');
      const out = await callIn(c, text, params);
      await c.query(out.code ? 'rollback to savepoint learn' : 'release savepoint learn');
      return out;
    };
    const bUnchanged = async () =>
      expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);

    it("platform function billing_state: with B's tenantId learns B's billing state, stage, dates, policy key, reminder days, read-only features and trial rules, and writes nothing", async () => {
      await rolledBack('client', async (c) => {
        const was = await writesOf(c);
        const rows = await c.query('select * from platform_api.billing_state($1::uuid)', [
          w.b.ids.tenantId,
        ]);
        expect(written(was, await writesOf(c))).toEqual([]);
        expect(rows).toHaveLength(1);
        expect(Object.keys(rows[0] ?? {}).sort()).toEqual([
          'close_at',
          'policy_key',
          'readonly_features',
          'reminder_days',
          'restricted_at',
          'shut_at',
          'stage',
          'state',
          'trial_ends_at',
          'trial_features_off',
          'trial_limits',
        ]);
        // B pays (the world's active subscription): nothing but its own rules, no id of B.
        expect(rows[0]).toMatchObject({ state: 'active', stage: 'ok', trial_ends_at: null });
        expect(leaksOf(rows, w.b, [])).toEqual([]);
      });
      await bUnchanged();
    });

    it("platform function billing_stage: with B's tenantId learns B's stage and its two dates only, and writes nothing", async () => {
      await rolledBack('client', async (c) => {
        const was = await writesOf(c);
        const rows = await c.query('select * from platform_api.billing_stage($1::uuid)', [
          w.b.ids.tenantId,
        ]);
        expect(written(was, await writesOf(c))).toEqual([]);
        expect(rows).toEqual([{ stage: 'ok', restricted_at: null, shut_at: null }]);
      });
      await bUnchanged();
    });

    it("platform function tenant_set_plan: with B's tenantId learns nothing and writes only B's plan key (the server's trusted call)", async () => {
      await rolledBack('client', async (c) => {
        const was = await writesOf(c);
        const rows = await c.query(
          'select platform_api.tenant_set_plan($1::uuid, $2::text)::text as r',
          [w.b.ids.tenantId, PLAN],
        );
        expect(rows).toEqual([{ r: '' }]);
        expect(written(was, await writesOf(c))).toEqual(['platform.tenants update']);
        const unknown = await tryCall(
          c,
          'select platform_api.tenant_set_plan($1::uuid, $2::text)',
          [w.b.ids.tenantId, `k1-none-${newId()}`],
        );
        expect(unknown.code).toBe('UNKNOWN_PLAN');
      });
      await bUnchanged();
    });

    it("platform function trial_offer_resolve: with B's owner's address learns at most an offer's id, days and card rule, and writes nothing", async () => {
      await rolledBack('client', async (c) => {
        const was = await writesOf(c);
        const rows = await c.query(
          'select * from platform_api.trial_offer_resolve($1::text, $2::text, $3::text)',
          [PLAN, null, w.b.ids.ownerEmail],
        );
        expect(written(was, await writesOf(c))).toEqual([]);
        for (const row of rows)
          expect(Object.keys(row).sort()).toEqual(['card_required', 'days', 'id']);
        expect(leaksOf(rows, w.b, [])).toEqual([]);
      });
      await bUnchanged();
    });

    it("platform function offer_get: of an offer made to B's owner learns the texts, what is left out, two limits and the kinds, never the address, and writes nothing", async () => {
      const offerId = newId();
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.trial_offers (id, scope, plan_key, email, days, card_required, created_by)
           values ($1::uuid, 'prospect', $2, $3, 14, false, $4::uuid)`,
          [offerId, SIGNUP_PLAN, w.b.ids.ownerEmail.toLowerCase(), newId()],
        ),
      );
      try {
        await rolledBack('client', async (c) => {
          const was = await writesOf(c);
          const [row] = await c.query('select platform_api.offer_get($1::uuid) as offer', [
            offerId,
          ]);
          expect(written(was, await writesOf(c))).toEqual([]);
          const offer = row?.offer as { plan: object };
          expect(Object.keys(offer).sort()).toEqual([
            'description',
            'featuresOff',
            'limits',
            'next',
            'plan',
            'recordTypes',
            'title',
          ]);
          expect(Object.keys(offer.plan).sort()).toEqual(['description', 'limits', 'name']);
          expect(JSON.stringify(offer).toLowerCase()).not.toContain(
            w.b.ids.ownerEmail.toLowerCase(),
          );
          expect(leaksOf(offer, w.b, [])).toEqual([]);
        });
      } finally {
        await withConn('migrator', 'platform', (c) =>
          c.query('delete from platform.trial_offers where id = $1::uuid', [offerId]),
        );
      }
      await bUnchanged();
    });

    it("platform functions of 4201: with B's ids learn nothing of an offer B does not have, cannot take one for B, who pays, and write nothing", async () => {
      await rolledBack('client', async (c) => {
        const was = await writesOf(c);
        expect(
          await c.query('select platform_api.offer_family_lock($1::uuid, $2::text)::text as r', [
            w.b.ids.signupId,
            w.b.ids.host,
          ]),
        ).toEqual([{ r: '' }]);
        expect(
          await c.query('select platform_api.tenant_offer_kinds($1::uuid) as r', [
            w.b.ids.tenantId,
          ]),
        ).toEqual([{ r: null }]);
        const take = 'select platform_api.tenant_take_offer($1::uuid, $2::uuid)';
        for (const [tenantId, code] of [
          [w.b.ids.tenantId, 'HAS_SUBSCRIPTION'],
          [w.b.ids.signupId, 'TENANT_NOT_FOUND'],
        ]) {
          expect(await tryCall(c, take, [tenantId, newId()])).toEqual({ rows: [], code });
        }
        expect(written(was, await writesOf(c))).toEqual([]);
      });
      await bUnchanged();
    });

    it("platform functions of 4203: with B's ids learn nothing, for B pays and never went on with an offer, and write nothing", async () => {
      await rolledBack('client', async (c) => {
        const was = await writesOf(c);
        for (const fn of [
          'tenant_next_offer',
          'tenant_offer_after_end',
          'tenant_offer_change',
          'tenant_present_offer',
        ]) {
          const ask = `select platform_api.${fn}($1::uuid) as r`;
          expect(await c.query(ask, [w.b.ids.tenantId]), fn).toEqual([{ r: null }]);
        }
        expect(
          await tryCall(c, 'select platform_api.tenant_next_offer($1::uuid)', [w.b.ids.signupId]),
        ).toEqual({ rows: [], code: 'TENANT_NOT_FOUND' });
        expect(written(was, await writesOf(c))).toEqual([]);
      });
      await bUnchanged();
    });

    it("platform function signup_set_offer: with B's started signup and an offer of its plan learns B's signup row (as signup_get does) and writes only that signup's offer", async () => {
      const offerId = newId();
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, created_by)
           values ($1::uuid, 'campaign', $2, $3, 14, false, $4::uuid)`,
          [offerId, `k1offer-${offerId.slice(-12)}`, SIGNUP_PLAN, newId()],
        ),
      );
      try {
        await rolledBack('client', async (c) => {
          const was = await writesOf(c);
          const rows = await c.query(
            'select * from platform_api.signup_set_offer($1::uuid, $2::uuid)',
            [w.b.ids.signupId, offerId],
          );
          expect(written(was, await writesOf(c))).toEqual(['platform.signups update']);
          expect(rows).toHaveLength(1);
          expect(rows[0]).toMatchObject({
            id: w.b.ids.signupId,
            email: w.b.ids.ownerEmail,
            user_id: w.b.ids.ownerId,
            status: 'started',
            trial_offer_id: offerId,
          });
          const [signup] = await c.query('select * from platform_api.signup_get($1::uuid)', [
            w.b.ids.signupId,
          ]);
          expect(signup, 'signup_get reveals the same signup').toBeDefined();
          // Of that signup's plan `signup_plan_by_offer` (migration 5986) says the key and the bounds.
          expect(
            await c.query('select * from platform_api.signup_plan_by_offer($1::uuid)', [
              w.b.ids.signupId,
            ]),
          ).toEqual([{ key: SIGNUP_PLAN, seat_min: 1, seat_max: null }]);
        });
      } finally {
        await withConn('migrator', 'platform', (c) =>
          c.query('delete from platform.trial_offers where id = $1::uuid', [offerId]),
        );
      }
      await bUnchanged();
    });

    it("platform functions signup_offer_mine, signup_offer_close and signup_offer_release: with B's started signup learn no id but those of B's person and write only that signup's hold", async () => {
      const offerId = newId();
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.trial_offers
             (id, scope, code, plan_key, days, card_required, max_uses, created_by)
           values ($1::uuid, 'campaign', $2, $3, 14, true, 5, $4::uuid)`,
          [offerId, `k1place-${offerId.slice(-12)}`, SIGNUP_PLAN, newId()],
        ),
      );
      const mine = 'select * from platform_api.signup_offer_mine($1::uuid, $2::uuid)';
      const close = 'select platform_api.signup_offer_close($1::uuid) as r';
      const release = 'select platform_api.signup_offer_release($1::uuid) as r';
      try {
        await rolledBack('client', async (c) => {
          const was = await writesOf(c);
          expect(await c.query(mine, [w.b.ids.signupId, offerId])).toEqual([]);
          expect(await c.query(close, [w.b.ids.signupId])).toEqual([{ r: false }]);
          expect(await c.query(release, [w.b.ids.signupId])).toEqual([{ r: false }]);
          expect(written(was, await writesOf(c))).toEqual([]);
          await c.query('select 1 from platform_api.signup_set_offer($1::uuid, $2::uuid)', [
            w.b.ids.signupId,
            offerId,
          ]);
          // B's own signup is not named to itself, and the answer to a release says no more than yes.
          expect(await c.query(mine, [w.b.ids.signupId, offerId])).toEqual([]);
          expect(await c.query(close, [w.b.ids.signupId])).toEqual([{ r: true }]);
          expect(await c.query(release, [w.b.ids.signupId])).toEqual([{ r: true }]);
          expect(written(was, await writesOf(c))).toEqual(['platform.signups update']);
        });
      } finally {
        await withConn('migrator', 'platform', (c) =>
          c.query('delete from platform.trial_offers where id = $1::uuid', [offerId]),
        );
      }
      await bUnchanged();
    });

    it("platform functions signup_set_price, tenant_held_price and tenant_price_note (migration 4220): with B's ids learn yes, a line and nothing, and write only that signup's price and B's copy", async () => {
      const [line, foreign] = [newId(), newId()];
      await rolledBack('migrator', async (c) => {
        for (const [id, plan] of [
          [line, SIGNUP_PLAN],
          [foreign, PLAN],
        ] as const) {
          await c.query(
            `select platform_api.plan_price_add(
               $1::uuid, $2, 'us', false, 'EUR', 900, 'month', 'exclusive', null)`,
            [id, plan],
          );
          await c.query('select platform_api.plan_price_ready($1::uuid, $2)', [id, `price_${id}`]);
          await c.query('select platform_api.plan_price_use($1::uuid)', [id]);
        }
        const set = 'select platform_api.signup_set_price($1::uuid, $2::uuid) as r';
        let was = await writesOf(c);
        expect(await c.query(set, [w.b.ids.signupId, foreign]), 'of another plan').toEqual([
          { r: false },
        ]);
        expect(written(was, await writesOf(c))).toEqual([]);
        expect(await c.query(set, [w.b.ids.signupId, line])).toEqual([{ r: true }]);
        expect(written(was, await writesOf(c))).toEqual(['platform.signups update']);
        was = await writesOf(c);
        const held = await c.query('select * from platform_api.tenant_held_price($1::uuid, $2)', [
          w.b.ids.tenantId,
          false,
        ]);
        expect(leaksOf(held, w.b, [])).toEqual([]);
        expect(written(was, await writesOf(c))).toEqual([]);
        expect(
          await c.query('select platform_api.tenant_price_note($1::uuid, $2::uuid) as r', [
            w.b.ids.tenantId,
            line,
          ]),
        ).toEqual([{ r: '' }]);
        expect(written(was, await writesOf(c)).map((t) => t.split(' ')[0])).toEqual([
          'platform.tenant_billing',
        ]);
      });
      await bUnchanged();
    });

    it('platform functions tenant_held_price and tenant_price_note with a price staff gave B (migration 4245): say the line and never that it was given, why or by whom, and settle only B’s row', async () => {
      const [line, given, maker] = [newId(), newId(), newId()];
      await rolledBack('migrator', async (c) => {
        const [tenant] = await c.query<{ plan: string }>(
          'select plan_key as plan from platform.tenants where id = $1::uuid',
          [w.b.ids.tenantId],
        );
        await c.query(
          `select platform_api.plan_price_add(
             $1::uuid, $2, 'us', false, 'EUR', 900, 'month', 'exclusive', null)`,
          [line, tenant?.plan],
        );
        await c.query('select platform_api.plan_price_ready($1::uuid, $2)', [
          line,
          `price_${line}`,
        ]);
        await c.query('delete from auth.subscription where reference_id = $1::uuid', [
          w.b.ids.tenantId,
        ]);
        await c.query(
          `insert into platform.tenant_prices (id, tenant_id, price_id, reason, given_by)
           values ($1::uuid, $2::uuid, $3::uuid, 'B alone was promised it', $4::uuid)`,
          [given, w.b.ids.tenantId, line, maker],
        );
        const heldBy = (tenantId: string) =>
          c.query('select * from platform_api.tenant_held_price($1::uuid, false)', [tenantId]);
        const held = await heldBy(w.b.ids.tenantId);
        expect(held.map((r) => r.id)).toEqual([line]);
        expect(JSON.stringify(held)).not.toMatch(new RegExp(`promised|${maker}|${given}`));
        expect(leaksOf(held, w.b, [])).toEqual([]);
        expect((await heldBy(w.a.ids.tenantId)).map((r) => r.id)).not.toContain(line);
        // Noted for A it settles nothing of B.
        const note = 'select platform_api.tenant_price_note($1::uuid, $2::uuid) as r';
        let was = await writesOf(c);
        await c.query(note, [w.a.ids.tenantId, line]);
        expect(written(was, await writesOf(c)).join()).not.toContain('tenant_prices');
        was = await writesOf(c);
        await c.query(
          `insert into auth.subscription
             (id, plan, reference_id, stripe_subscription_id, status, seats, period_start)
           values ($1::uuid, 'x', $2::uuid, $3, 'active', 1, now())`,
          [newId(), w.b.ids.tenantId, `sub_${given}`],
        );
        expect(await c.query(note, [w.b.ids.tenantId, line])).toEqual([{ r: '' }]);
        expect(written(was, await writesOf(c))).toContain('platform.tenant_prices update');
        expect(
          await c.query(
            // (Since 4246 it is B's subscription's from then on, and applied only once that was read.)
            `select id::text as id from platform.tenant_prices
              where applied_at is null and stripe_subscription_id = 'sub_' || $1 and id = $1::uuid`,
            [given],
          ),
        ).toEqual([{ id: given }]);
      });
      await bUnchanged();
    });

    it('platform functions of a price staff gave B (migration 4246): named with A none finds or writes B’s row; the sweep of another region is not handed it, and never why or by whom', async () => {
      const [line, given, maker] = [newId(), newId(), newId()];
      const [a, b] = [w.a.ids.tenantId, w.b.ids.tenantId];
      await rolledBack('migrator', async (c) => {
        const [tenant] = await c.query<{ plan: string }>(
          'select plan_key as plan from platform.tenants where id = $1::uuid',
          [b],
        );
        await c.query(
          `select platform_api.plan_price_add(
             $1::uuid, $2, 'us', false, 'EUR', 900, 'month', 'exclusive', null)`,
          [line, tenant?.plan],
        );
        await c.query('select platform_api.plan_price_ready($1::uuid, $2)', [
          line,
          `price_${line}`,
        ]);
        await c.query('delete from auth.subscription where reference_id = $1::uuid', [b]);
        await c.query(
          `insert into platform.tenant_prices (id, tenant_id, price_id, reason, given_by)
           values ($1::uuid, $2::uuid, $3::uuid, 'B alone was promised it', $4::uuid)`,
          [given, b, line, maker],
        );
        const ofA: [string, unknown][] = [
          [`select * from platform_api.tenant_price_get($1::uuid, $2::uuid)`, []],
          [
            `select * from platform_api.tenant_price_telling(
               $1::uuid, $2::uuid, null, 1, 'EUR', 'month', 'exclusive')`,
            [],
          ],
          [`select platform_api.tenant_price_told($1::uuid, $2::uuid, null) as r`, [{ r: false }]],
          [`select platform_api.tenant_price_back_told($1::uuid, $2::uuid) as r`, [{ r: false }]],
          [
            `select platform_api.tenant_price_may_change(
               $1::uuid, $2::uuid, 'sub_x', 1, 'EUR', 'month', 'exclusive', now()) as r`,
            [{ r: 'gone' }],
          ],
          [
            `select platform_api.tenant_price_applied($1::uuid, $2::uuid, 'sub_x') as r`,
            [{ r: false }],
          ],
          [
            `select platform_api.tenant_price_missed($1::uuid, $2::uuid, 'nobody') as r`,
            [{ r: false }],
          ],
        ];
        const was = await writesOf(c);
        for (const [text, answer] of ofA) {
          expect(await c.query(text, [a, given]), text).toEqual(answer);
        }
        expect(written(was, await writesOf(c))).toEqual([]);

        const due = 'select * from platform_api.tenant_prices_due($1::text, $2::int)';
        expect(await c.query(due, ['na', BIG])).toEqual([]);
        const mid = await writesOf(c);
        const rows = (await c.query(due, ['eu', BIG])).filter((r) => r.tenant_id === b);
        expect(rows).toEqual([
          { tenant_id: b, id: given, todo: 'tell', stripe_subscription_id: null },
        ]);
        expect(written(mid, await writesOf(c))).toEqual(['platform.tenant_prices update']);
        // To B itself: what it is for and how far, never why or by whom.
        const own = await c.query(
          'select * from platform_api.tenant_price_get($1::uuid, $2::uuid)',
          [b, given],
        );
        expect(own).toHaveLength(1);
        expect(JSON.stringify(own)).not.toMatch(new RegExp(`promised|${maker}`));
      });
      await bUnchanged();
    });

    it("platform function signup_set_offer_price (migration 4240): with B's signup learns yes or no, and writes only that signup's price", async () => {
      const [line, offerId] = [newId(), newId()];
      await rolledBack('migrator', async (c) => {
        await c.query(
          `select platform_api.plan_price_add(
             $1::uuid, $2, 'us', false, 'EUR', 900, 'month', 'exclusive', null)`,
          [line, SIGNUP_PLAN],
        );
        await c.query('select platform_api.plan_price_ready($1::uuid, $2)', [
          line,
          `price_${line}`,
        ]);
        await c.query(
          `insert into platform.trial_offers
             (id, scope, code, plan_key, days, card_required, price_id, created_by)
           values ($1::uuid, 'campaign', $2, $3, 14, true, $4::uuid, $5::uuid)`,
          [offerId, `k1offer-${offerId.slice(-12)}`, SIGNUP_PLAN, line, newId()],
        );
        const set = 'select platform_api.signup_set_offer_price($1::uuid, $2::uuid, $3::uuid) as r';
        const was = await writesOf(c);
        expect(
          await c.query(set, [w.b.ids.signupId, offerId, newId()]),
          'a line the version does not name',
        ).toEqual([{ r: false }]);
        expect(written(was, await writesOf(c))).toEqual([]);
        expect(await c.query(set, [w.b.ids.signupId, offerId, line])).toEqual([{ r: true }]);
        expect(written(was, await writesOf(c))).toEqual(['platform.signups update']);
      });
      await bUnchanged();
    });

    // Neither table names a tenant in a column the catalog check knows (whole.ts): the entries of
    // `readFingerprint` (world.ts) are made by hand.
    it("a payment alert about B, and a payment page of B's signup, are changes of B", async () => {
      const sub = `sub_k1_${newId()}`;
      const before = await fingerprint(w.b);
      try {
        await withConn('client', 'platform', async (c) => {
          await c.query(
            `select platform_api.billing_unattached_open($1::uuid, $2::text, null, 'other_customer')`,
            [w.b.ids.tenantId, sub],
          );
          await c.query(
            'select platform_api.signup_checkout_store($1::uuid, 0, $2::text, $3::text)',
            [w.b.ids.signupId, 'cs_k1_page', '0'.repeat(64)],
          );
        });
        expect(changed(before, await fingerprint(w.b)).sort()).toEqual([
          'platform.alerts',
          'platform.signup_checkouts',
        ]);
      } finally {
        await withConn('migrator', 'platform', async (c) => {
          await c.query('delete from platform.alerts where key = $1', [
            `billing_unattached:${sub}`,
          ]);
          await c.query('delete from platform.signup_checkouts where signup_id = $1::uuid', [
            w.b.ids.signupId,
          ]);
        });
      }
      await bUnchanged();
    });

    it("platform function signup_mark_trial: with B's started signup (no offer) learns false and writes nothing", async () => {
      await rolledBack('client', async (c) => {
        const was = await writesOf(c);
        const rows = await c.query(
          'select platform_api.signup_mark_trial($1::uuid, $2::text) as r',
          [w.b.ids.signupId, `k1ip${newId()}`],
        );
        expect(rows).toEqual([{ r: false }]);
        expect(written(was, await writesOf(c))).toEqual([]);
      });
      await bUnchanged();
    });

    it("platform function provision_tenant: with B's started signup learns SIGNUP_NOT_PAID and writes nothing", async () => {
      await rolledBack('client', async (c) => {
        const was = await writesOf(c);
        const out = await tryCall(
          c,
          'select platform_api.provision_tenant($1::uuid, $2::uuid, $3::uuid, $4::text)',
          [w.b.ids.signupId, newId(), w.b.ids.ownerId, `${w.b.sentinel}s.erp.test`],
        );
        expect(out).toEqual({ rows: [], code: 'SIGNUP_NOT_PAID' });
        expect(written(was, await writesOf(c))).toEqual([]);
      });
      await bUnchanged();
    });

    it("platform function funnel_track: with B's signup learns whether the event was new, with B's tenantId alone that B has no signup; writes only funnel_events", async () => {
      await rolledBack('client', async (c) => {
        const was = await writesOf(c);
        const track = 'select platform_api.funnel_track($1::uuid, $2::uuid, $3::text) as r';
        const first = await c.query(track, [w.b.ids.signupId, null, 'trial_refused']);
        const again = await c.query(track, [w.b.ids.signupId, null, 'trial_refused']);
        expect([first, again]).toEqual([[{ r: true }], [{ r: false }]]);
        // The world's tenants were seeded, not signed up: no signup names B's tenant.
        expect(await c.query(track, [null, w.b.ids.tenantId, 'trial_refused'])).toEqual([
          { r: false },
        ]);
        expect(written(was, await writesOf(c))).toEqual(['platform.funnel_events insert']);
      });
      await bUnchanged();
    });

    const subscriptionRow = () => ({
      id: newId(),
      plan: PLAN,
      reference_id: w.b.ids.tenantId,
      stripe_subscription_id: `k1-sub-${newId()}`,
      status: 'active',
      seats: 1,
    });

    it("platform function auth_subscription_save: with B's tenantId learns only the row it was given back and writes only that subscription row", async () => {
      await rolledBack('client', async (c) => {
        const row = subscriptionRow();
        const was = await writesOf(c);
        const rows = await c.query(
          'select r from platform_api.auth_subscription_save($1::jsonb) r',
          [JSON.stringify(row)],
        );
        expect(written(was, await writesOf(c))).toEqual(['auth.subscription insert']);
        expect(rows).toHaveLength(1);
        const saved = rows[0]?.r as Record<string, unknown>;
        expect(saved).toMatchObject(row);
        expect(leaksOf(rows, w.b, [row.id, w.b.ids.tenantId])).toEqual([]);
      });
      await bUnchanged();
    });

    it("platform function billing_subscription_attach: with B's tenantId learns only whether B has a current subscription (it has: nothing answered, nothing written)", async () => {
      await rolledBack('client', async (c) => {
        const was = await writesOf(c);
        const rows = await c.query(
          'select r from platform_api.billing_subscription_attach($1::jsonb) r',
          [JSON.stringify(subscriptionRow())],
        );
        expect(rows).toEqual([]);
        expect(written(was, await writesOf(c))).toEqual([]);
      });
      await bUnchanged();
    });

    it("platform function billing_notice_sent: with B's tenantId and a key B does not hold learns nothing and writes nothing", async () => {
      await rolledBack('client', async (c) => {
        const was = await writesOf(c);
        const rows = await c.query(
          'select platform_api.billing_notice_sent($1::uuid, $2::text)::text as r',
          [w.b.ids.tenantId, `k1:${newId()}`],
        );
        // A `language sql` function returning void answers null.
        expect(rows).toEqual([{ r: null }]);
        expect(written(was, await writesOf(c))).toEqual([]);
      });
      await bUnchanged();
    });

    it("platform functions meter_item_noted, meter_claim and meter_reported (migration 0670): with B's tenantId, which has no meter row, learn nothing, create none and write nothing", async () => {
      await rolledBack('client', async (c) => {
        const [now] = await c.query(
          `select to_char(now() at time zone 'utc', 'YYYY-MM-01') as month`,
        );
        const id = [w.b.ids.tenantId, 'ai_tokens', now?.month];
        const was = await writesOf(c);
        const noted = await c.query(
          'select platform_api.meter_item_noted($1::uuid, $2, $3::text::date, $4)::text as r',
          [...id, `sub_k1:${PLAN}`],
        );
        const claimed = await c.query(
          'select * from platform_api.meter_claim($1::uuid, $2, $3::text::date, 5::int8, $4)',
          [...id, 'cus_k1'],
        );
        const reported = await c.query(
          'select platform_api.meter_reported($1::uuid, $2, $3::text::date, 5::int8)::text as r',
          id,
        );
        expect([noted, claimed, reported]).toEqual([[{ r: null }], [], [{ r: null }]]);
        expect(written(was, await writesOf(c))).toEqual([]);
      });
      await bUnchanged();
    });

    it("platform function meter_subscribed (migration 0670): with B's tenantId learns only whether B's use could be billed, and writes nothing", async () => {
      await rolledBack('client', async (c) => {
        // A subscription of B newer than any the world gave it.
        const save = (days: number, customer: string | null) =>
          c.query('select platform_api.auth_subscription_save($1::jsonb)', [
            JSON.stringify({
              id: newId(),
              plan: PLAN,
              reference_id: w.b.ids.tenantId,
              stripe_customer_id: customer,
              stripe_subscription_id: `sub_${newId()}`,
              status: 'active',
              period_start: daysAgo(-days),
            }),
          ]);
        for (const [days, customer, answer] of [
          [1, null, false],
          [2, `cus_${newId()}`, true],
        ] as const) {
          await save(days, customer);
          const was = await writesOf(c);
          const rows = await c.query('select * from platform_api.meter_subscribed($1::uuid)', [
            w.b.ids.tenantId,
          ]);
          expect(rows).toEqual([{ meter_subscribed: answer }]);
          expect(written(was, await writesOf(c))).toEqual([]);
        }
      });
      await bUnchanged();
    });

    it('names every function of migrations 0641 to 0645 that erp_client may execute', () => {
      const track = [
        'billing_advance',
        'billing_notice_sent',
        'billing_notices_claim',
        'billing_stage',
        'billing_state',
        'billing_subscription_attach',
        'auth_subscription_save',
        'funnel_track',
        'plans_public',
        'provision_tenant',
        'signup_mark_trial',
        'signup_set_offer',
        'tenant_set_plan',
        'trial_offer_resolve',
      ];
      for (const name of track) expect(catalog, name).toContain(name);
    });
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
