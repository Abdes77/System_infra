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
    // The functions that take no id at all are pinned by name and each has its own case below;
    // an entry without arguments has its own case below too.
    expect(Object.keys(ACROSS_TENANTS)).toEqual([
      'plans_public',
      'billing_advance',
      'billing_notices_claim',
      'billing_notices_claim_region',
      'intake_profiles_by_signature',
      'meter_due',
      'ads_slot_extra',
      'ads_slots_waiting',
      'ads_managed_setting',
      'ads_unknown_accounts',
      'ads_look_note',
      'ads_look_end',
      'ads_need_sum',
      'ads_trades_put',
      'ads_watch_next',
      'ads_watch_note',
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

  // ACROSS_TENANTS: `ads_slot_extra` (migration 4121) takes an account id and no tenant. In a
  // transaction that is rolled back: with B's account id it answers false and writes nothing; with
  // a new one it answers true and inserts one slot that names no tenant and is closed at once; the
  // same again answers true and writes nothing; A cannot take that id afterwards.
  it('platform function ads_slot_extra: in a rolled-back transaction, refuses an id a slot has and inserts one slot of no tenant for a new one', async () => {
    expect(catalog, 'erp_client may execute it').toContain('ads_slot_extra');
    expect(platformInputs.ads_slot_extra?.args.some((a) => a.swap?.length)).toBe(false);
    const now = new Date().toISOString();
    const fresh = `k1-extra-${newId()}`;
    const extra = (c: SqlRunner, id: string) =>
      c.query(
        `select * from platform_api.ads_slot_extra('google', $1::text, null, null, null,
           $2::timestamptz)`,
        [id, now],
      );
    const calls = async (c: SqlRunner) => {
      const was = await writesOf(c);
      expect(await extra(c, `k1-slot-${w.b.ids.tenantId}`)).toEqual([{ ads_slot_extra: false }]);
      expect(written(was, await writesOf(c))).toEqual([]);
      expect(await extra(c, fresh)).toEqual([{ ads_slot_extra: true }]);
      expect(written(was, await writesOf(c))).toEqual(['platform.ads_slots insert']);
      const mid = await writesOf(c);
      expect(await extra(c, fresh)).toEqual([{ ads_slot_extra: true }]);
      expect(written(mid, await writesOf(c))).toEqual([]);
      const used = await c.query(
        `select * from platform_api.ads_slot_used('google', $1::uuid, $2::text, null, null, null,
           $3::timestamptz)`,
        [w.a.ids.tenantId, fresh, now],
      );
      expect(used).toEqual([{ ads_slot_used: false }]);
    };
    await rolledBack('client', calls);
    await rolledBack('migrator', async (c) => {
      const was = await rowsOf(c, 'ads_slots', 'id');
      await calls(c);
      const mine = Object.entries(await rowsOf(c, 'ads_slots', 'id')).filter(([, r]) => r.mine);
      expect(mine).toHaveLength(1);
      expect(Object.keys(was)).not.toContain(mine[0]?.[0]);
      expect(mine[0]?.[1].row).toMatchObject({
        platform: 'google',
        tenant_id: null,
        state: 'used',
        asked_at: null,
        external_id: fresh,
      });
      expect(mine[0]?.[1].row.closed_at).toBe(mine[0]?.[1].row.taken_at);
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `ads_slots_waiting` (migration 4121) takes a platform and a time. In a
  // transaction that is rolled back, with a place of B waiting at a platform, it answers one row
  // with one number, one more than before, and writes nothing.
  it('platform function ads_slots_waiting: in a rolled-back transaction, answers one number, never who waits', async () => {
    expect(catalog, 'erp_client may execute it').toContain('ads_slots_waiting');
    expect(platformInputs.ads_slots_waiting?.args.some((a) => a.swap?.length)).toBe(false);
    const now = new Date().toISOString();
    const waiting = async (c: SqlRunner) => {
      const was = await writesOf(c);
      const rows = await c.query(
        `select * from platform_api.ads_slots_waiting('linkedin', $1::timestamptz)`,
        [now],
      );
      expect(written(was, await writesOf(c))).toEqual([]);
      expect(rows).toEqual([{ ads_slots_waiting: expect.any(Number) }]);
      expect(leaksOf(rows, w.b, [])).toEqual([]);
      return Number(rows[0]?.ads_slots_waiting);
    };
    await rolledBack('client', waiting);
    await rolledBack('migrator', async (c) => {
      const was = await waiting(c);
      await c.query(
        `insert into platform.ads_slots (id, platform, tenant_id, state, asked_at, seen_at)
         values ($1::uuid, 'linkedin', $2::uuid, 'waiting', $3::timestamptz, $3::timestamptz)`,
        [newId(), w.b.ids.tenantId, now],
      );
      expect(await waiting(c)).toBe(was + 1);
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `ads_managed_setting` (migration 4121) takes a key. In a transaction that is
  // rolled back it answers the value of that key alone, null for a key nobody set and for an id of
  // B, and writes nothing.
  it('platform function ads_managed_setting: in a rolled-back transaction, answers the value of one key and nothing of a tenant', async () => {
    expect(catalog, 'erp_client may execute it').toContain('ads_managed_setting');
    expect(platformInputs.ads_managed_setting?.args.some((a) => a.swap?.length)).toBe(false);
    const setting = async (c: SqlRunner, key: string) => {
      const was = await writesOf(c);
      const rows = await c.query('select * from platform_api.ads_managed_setting($1::text)', [key]);
      expect(written(was, await writesOf(c))).toEqual([]);
      return rows;
    };
    const key = `k1Test${newId().replaceAll('-', '')}`;
    await rolledBack('client', async (c) => {
      for (const unset of [key, w.b.ids.tenantId, `k1-slot-${w.b.ids.tenantId}`]) {
        expect(await setting(c, unset), unset).toEqual([{ ads_managed_setting: null }]);
      }
    });
    await rolledBack('migrator', async (c) => {
      await c.query(
        `insert into platform.ads_managed_settings (key, value, set_by)
         values ($1, '{"all": false}', $2::uuid)`,
        [key, newId()],
      );
      expect(await setting(c, key)).toEqual([{ ads_managed_setting: { all: false } }]);
      expect(await setting(c, `${key}x`)).toEqual([{ ads_managed_setting: null }]);
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // The three functions of migration 4122 without a tenant, which their entries cannot swap in: in a
  // transaction that is rolled back, a put writes one task of no tenant and an end ends that one,
  // though B has an open task with the same platform, code and subject; the list of nobody is empty.
  it('platform functions ads_task_put, ads_task_end and ads_tasks_of: in a rolled-back transaction, a null tenant reaches only a task of no tenant', async () => {
    const now = new Date().toISOString();
    const subject = `k1-task-${w.b.ids.tenantId}`;
    const calls = async (c: SqlRunner) => {
      const end = () =>
        c.query(
          `select * from platform_api.ads_task_end('google', null, 'k1_task', null, $1::text,
             $2::timestamptz)`,
          [subject, now],
        );
      const was = await writesOf(c);
      expect(await end()).toEqual([{ ads_task_end: false }]);
      expect(written(was, await writesOf(c))).toEqual([]);
      await c.query(
        `select platform_api.ads_task_put('google', null, 'tenant', 'k1_task', null, $1::text,
           $2::timestamptz)`,
        [subject, now],
      );
      expect(written(was, await writesOf(c))).toEqual(['platform.ads_tasks insert']);
      expect(await c.query('select * from platform_api.ads_tasks_of(null)')).toEqual([]);
      expect(await end()).toEqual([{ ads_task_end: true }]);
      expect(await end()).toEqual([{ ads_task_end: false }]);
    };
    await rolledBack('client', calls);
    await rolledBack('migrator', async (c) => {
      await calls(c);
      const mine = Object.values(await rowsOf(c, 'ads_tasks', 'id')).filter((r) => r.mine);
      expect(mine).toHaveLength(1);
      expect(mine[0]?.row).toMatchObject({ tenant_id: null, subject, state: 'done', count: 1 });
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `ads_unknown_accounts` (migration 4123) takes a platform and account ids. In a
  // transaction that is rolled back it answers those of the given ids that no slot of that platform
  // has, never another one, whose slot it is or that there is one; more than 500 are refused.
  it('platform function ads_unknown_accounts: in a rolled-back transaction, answers only ids it was given and writes nothing', async () => {
    expect(catalog, 'erp_client may execute it').toContain('ads_unknown_accounts');
    expect(platformInputs.ads_unknown_accounts?.args.some((a) => a.swap?.length)).toBe(false);
    const [idOfB, fresh] = [`k1-slot-${w.b.ids.tenantId}`, `k1-unknown-${newId()}`];
    const ask = (c: SqlRunner, platform: string, ids: string[]) =>
      c.query('select * from platform_api.ads_unknown_accounts($1::text, $2::text[])', [
        platform,
        `{${ids.join(',')}}`,
      ]);
    await rolledBack('client', async (c) => {
      const was = await writesOf(c);
      expect(await ask(c, 'google', [idOfB, fresh])).toEqual([{ external_id: fresh }]);
      // B's tenant id is no account id: it comes back as it was given.
      expect(await ask(c, 'google', [w.b.ids.tenantId])).toEqual([
        { external_id: w.b.ids.tenantId },
      ]);
      expect(await ask(c, 'google', [])).toEqual([]);
      expect(await ask(c, 'microsoft', [idOfB])).toEqual([{ external_id: idOfB }]);
      expect(written(was, await writesOf(c))).toEqual([]);
      const many = Array.from({ length: 501 }, (_, i) => String(i));
      await expect(ask(c, 'google', many)).rejects.toMatchObject({ code: '23514' });
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `ads_look_note` (migration 4123) takes a platform, an instant and account ids.
  // In a transaction that is rolled back: B's account id at another platform, and an id no slot has,
  // write nothing; A's id writes `listed_at` of A's slot and nothing else; it never answers anything.
  it('platform function ads_look_note: in a rolled-back transaction, stamps only the slots of the ids and the platform given', async () => {
    expect(catalog, 'erp_client may execute it').toContain('ads_look_note');
    expect(platformInputs.ads_look_note?.args.some((a) => a.swap?.length)).toBe(false);
    const now = new Date().toISOString();
    const note = (c: SqlRunner, platform: string, ids: string[]) =>
      c.query('select * from platform_api.ads_look_note($1::text, $2::timestamptz, $3::text[])', [
        platform,
        now,
        `{${ids.join(',')}}`,
      ]);
    const nothing = [{ ads_look_note: '' }];
    const idOfB = `k1-slot-${w.b.ids.tenantId}`;
    const calls = async (c: SqlRunner) => {
      const was = await writesOf(c);
      expect(await note(c, 'microsoft', [idOfB])).toEqual(nothing);
      expect(await note(c, 'google', [`k1-unknown-${newId()}`, w.b.ids.tenantId])).toEqual(nothing);
      expect(written(was, await writesOf(c))).toEqual([]);
      expect(await note(c, 'google', [`k1-slot-${w.a.ids.tenantId}`])).toEqual(nothing);
      expect(written(was, await writesOf(c))).toEqual(['platform.ads_slots update']);
    };
    await rolledBack('client', calls);
    await rolledBack('migrator', async (c) => {
      const was = await rowsOf(c, 'ads_slots', 'id');
      await calls(c);
      const now = await rowsOf(c, 'ads_slots', 'id');
      const cols = columnsWritten(was, now);
      expect(Object.values(cols)).toEqual([['listed_at']]);
      expect(now[Object.keys(cols)[0] as string]?.row.tenant_id).toBe(w.a.ids.tenantId);
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `ads_look_end` (migration 4123) takes a platform and an instant and looks at all
  // its slots. In a transaction that is rolled back, with an account of B at microsoft that no list
  // has: it answers one row of two numbers; it writes `missing_since` of slots of that platform and
  // the staff task of B, which B's own list of tasks does not show; B's slot at google stays.
  it('platform function ads_look_end: in a rolled-back transaction, answers two numbers, never whose account is gone', async () => {
    expect(catalog, 'erp_client may execute it').toContain('ads_look_end');
    expect(platformInputs.ads_look_end?.args.some((a) => a.swap?.length)).toBe(false);
    const now = new Date().toISOString();
    const end = async (c: SqlRunner) => {
      const rows = await c.query(
        `select * from platform_api.ads_look_end('microsoft', $1::timestamptz)`,
        [now],
      );
      expect(rows).toEqual([{ gone: expect.any(Number), used: expect.any(Number) }]);
      return rows[0] as { gone: number; used: number };
    };
    const empty = await rolledBack('client', async (c) => {
      const was = await writesOf(c);
      const answer = await end(c);
      const allowed = [
        'platform.ads_slots update',
        'platform.ads_tasks insert',
        'platform.ads_tasks update',
      ];
      expect(written(was, await writesOf(c)).filter((t) => !allowed.includes(t))).toEqual([]);
      return answer;
    });
    await rolledBack('migrator', async (c) => {
      const [slotId, externalId] = [newId(), `k1-gone-${w.b.ids.tenantId}`];
      await c.query(
        `insert into platform.ads_slots
           (id, platform, tenant_id, state, asked_at, seen_at, taken_at, external_id)
         values ($1::uuid, 'microsoft', $2::uuid, 'used', $3::timestamptz, $3::timestamptz,
           $3::timestamptz, $4)`,
        [slotId, w.b.ids.tenantId, daysAgo(3), externalId],
      );
      const slots = await rowsOf(c, 'ads_slots', 'id');
      const answer = await end(c);
      expect(answer).toEqual({ gone: empty.gone + 1, used: empty.used + 1 });
      expect(leaksOf([answer], w.b, [])).toEqual([]);
      const after = await rowsOf(c, 'ads_slots', 'id');
      const cols = columnsWritten(slots, after);
      expect(cols[slotId]).toEqual(['missing_since']);
      for (const [id, changedCols] of Object.entries(cols)) {
        expect([after[id]?.row.platform, changedCols]).toEqual(['microsoft', ['missing_since']]);
      }
      // Written in a subtransaction of `ads_task_put`, so `mine` does not know it.
      const tasks = Object.values(await rowsOf(c, 'ads_tasks', 'id')).filter(
        (r) => r.row.tenant_id === w.b.ids.tenantId && r.row.code !== 'k1_task',
      );
      expect(tasks.map((r) => r.row)).toMatchObject([
        { platform: 'microsoft', for: 'staff', code: 'account_gone', subject: externalId },
      ]);
      const listed = await c.query('select * from platform_api.ads_tasks_of($1::uuid)', [
        w.b.ids.tenantId,
      ]);
      expect(listed.map((r) => r.code)).toEqual(['k1_task']);
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `ads_need_sum` (migration 4123) takes a platform. In a transaction that is
  // rolled back, with an account of B at linkedin that needs 1234, it answers one number, that much
  // more than before, and writes nothing.
  it('platform function ads_need_sum: in a rolled-back transaction, answers one number, never who needs it', async () => {
    expect(catalog, 'erp_client may execute it').toContain('ads_need_sum');
    expect(platformInputs.ads_need_sum?.args.some((a) => a.swap?.length)).toBe(false);
    const sum = async (c: SqlRunner) => {
      const was = await writesOf(c);
      const rows = await c.query(`select * from platform_api.ads_need_sum('linkedin')`);
      expect(written(was, await writesOf(c))).toEqual([]);
      expect(Object.keys(rows[0] ?? {})).toEqual(['ads_need_sum']);
      expect(rows).toHaveLength(1);
      expect(leaksOf(rows, w.b, [])).toEqual([]);
      return Number(rows[0]?.ads_need_sum);
    };
    expect(await rolledBack('client', sum)).toBeGreaterThanOrEqual(0);
    await rolledBack('migrator', async (c) => {
      const was = await sum(c);
      const now = new Date().toISOString();
      await c.query(
        `insert into platform.ads_slots (id, platform, tenant_id, state, asked_at, seen_at,
           taken_at, external_id, need_minor, need_at)
         values ($1::uuid, 'linkedin', $2::uuid, 'used', $3::timestamptz, $3::timestamptz,
           $3::timestamptz, $4, 1234, $3::timestamptz)`,
        [newId(), w.b.ids.tenantId, now, `k1-need-${w.b.ids.tenantId}`],
      );
      expect(await sum(c)).toBe(was + 1234);
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `ads_trades_put` (migration 4123) takes TikTok's list of trades. In a
  // transaction that is rolled back it writes the setting `tiktokTradeList` and no other row, and
  // answers nothing; what is no such list is refused.
  it('platform function ads_trades_put: in a rolled-back transaction, writes one staff setting and nothing of a tenant', async () => {
    expect(catalog, 'erp_client may execute it').toContain('ads_trades_put');
    expect(platformInputs.ads_trades_put?.args.some((a) => a.swap?.length)).toBe(false);
    const put = (c: SqlRunner, list: unknown) =>
      c.query('select * from platform_api.ads_trades_put($1::text::jsonb, $2::timestamptz)', [
        JSON.stringify(list),
        new Date().toISOString(),
      ]);
    const list = [{ id: '290101', name: 'Restaurants', parentId: null }];
    await rolledBack('client', async (c) => {
      const was = await writesOf(c);
      expect(await put(c, list)).toEqual([{ ads_trades_put: '' }]);
      const what = written(was, await writesOf(c));
      expect([
        'platform.ads_managed_settings insert',
        'platform.ads_managed_settings update',
      ]).toEqual(expect.arrayContaining(what));
      expect(what).toHaveLength(1);
      await expect(put(c, { tenant: w.b.ids.tenantId })).rejects.toMatchObject({ code: '23514' });
    });
    await rolledBack('migrator', async (c) => {
      await put(c, list);
      const mine = Object.entries(await rowsOf(c, 'ads_managed_settings', 'key')).filter(
        ([, r]) => r.mine,
      );
      expect(mine.map(([key, r]) => [key, r.row.value])).toEqual([['tiktokTradeList', list]]);
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `ads_watch_next` (migration 4126) takes a platform and an instant and answers an
  // account id that it was not given. In transactions that are rolled back: B's account is open and
  // is never answered; closed, it is answered once, with no id of B but the account's own name; it
  // writes the look's instants of slots that are watched and nothing else.
  it('platform function ads_watch_next: in a rolled-back transaction, answers closed accounts only, never an open one or a tenant', async () => {
    expect(catalog, 'erp_client may execute it').toContain('ads_watch_next');
    expect(platformInputs.ads_watch_next?.args.some((a) => a.swap?.length)).toBe(false);
    const now = new Date().toISOString();
    const columns =
      'cap_minor close_ok_at closed closed_at currency external_id missing_since parent_external_id slot_id time_zone watch_from';
    const drain = async (c: SqlRunner) => {
      const out: Record<string, unknown>[] = [];
      for (;;) {
        const rows = await c.query(
          `select * from platform_api.ads_watch_next('google', $1::timestamptz)`,
          [now],
        );
        expect(rows.length).toBeLessThanOrEqual(1);
        if (!rows[0]) return out;
        expect(Object.keys(rows[0]).sort().join(' ')).toBe(columns);
        out.push(rows[0]);
      }
    };
    const idOfB = `k1-slot-${w.b.ids.tenantId}`;
    await rolledBack('client', async (c) => {
      await c.query('select platform_api.ads_slot_free($1, $2::uuid, $3::timestamptz)', [
        'google',
        w.a.ids.tenantId,
        now,
      ]);
      const was = await writesOf(c);
      const rows = await drain(c);
      expect(rows.map((r) => r.external_id)).toContain(`k1-slot-${w.a.ids.tenantId}`);
      expect(leaksOf(rows, w.b, [])).toEqual([]);
      expect(written(was, await writesOf(c))).toEqual(['platform.ads_slots update']);
    });
    await rolledBack('migrator', async (c) => {
      await c.query('update platform.ads_slots set closed_at = $2 where external_id = $1', [
        idOfB,
        daysAgo(2),
      ]);
      const was = await rowsOf(c, 'ads_slots', 'id');
      const rows = await drain(c);
      const ofB = rows.filter((r) => r.external_id === idOfB);
      expect(ofB).toHaveLength(1);
      expect(leaksOf([{ ...ofB[0], external_id: null }], w.b, [])).toEqual([]);
      const written = columnsWritten(was, await rowsOf(c, 'ads_slots', 'id'));
      expect(written[String(ofB[0]?.slot_id)]).toEqual(['read_at', 'watch_due_at', 'watch_since']);
      const answered = rows.map((r) => String(r.slot_id));
      expect(Object.keys(written).filter((id) => !answered.includes(id))).toEqual([]);
    });
    expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
  });

  // ACROSS_TENANTS: `ads_watch_note` (migration 4126) takes the id of a slot. In transactions that
  // are rolled back: for an id no slot has and for B's open account it writes nothing; for B's closed
  // account it writes what was seen of that slot and one staff task of B, which B's own list does not
  // show; it never answers anything.
  it('platform function ads_watch_note: in a rolled-back transaction, writes only a slot that is watched and answers nothing', async () => {
    expect(catalog, 'erp_client may execute it').toContain('ads_watch_note');
    expect(platformInputs.ads_watch_note?.args.some((a) => a.swap?.length)).toBe(false);
    const now = new Date().toISOString();
    const nothing = [{ ads_watch_note: '' }];
    const note = (c: SqlRunner, slotId: unknown) =>
      c.query(
        `select * from platform_api.ads_watch_note($1::uuid, $2::timestamptz, true,
           '{"2020-01-02": 500}', 0, true, null, false, false, null, null, null)`,
        [slotId, now],
      );
    const idOfB = `k1-slot-${w.b.ids.tenantId}`;
    const [slotOfB] = await withConn('migrator', 'platform', (c) =>
      c.query('select id from platform.ads_slots where external_id = $1', [idOfB]),
    );
    const nobody = async (c: SqlRunner) => {
      const was = await writesOf(c);
      for (const id of [newId(), w.b.ids.tenantId, slotOfB?.id]) {
        expect(await note(c, id)).toEqual(nothing);
      }
      expect(written(was, await writesOf(c))).toEqual([]);
    };
    await rolledBack('client', nobody);
    await rolledBack('migrator', async (c) => {
      await nobody(c);
      await c.query('update platform.ads_slots set closed_at = $2 where id = $1::uuid', [
        slotOfB?.id,
        daysAgo(2),
      ]);
      const was = await rowsOf(c, 'ads_slots', 'id');
      expect(await note(c, slotOfB?.id)).toEqual(nothing);
      expect(columnsWritten(was, await rowsOf(c, 'ads_slots', 'id'))).toEqual({
        [String(slotOfB?.id)]: [
          'new_at',
          'new_days',
          'new_minor',
          'read_ok_at',
          'running',
          'watch_due_at',
        ],
      });
      // Written in a subtransaction of `ads_task_put`, so `mine` does not know it.
      const tasks = Object.values(await rowsOf(c, 'ads_tasks', 'id')).filter(
        (r) => r.row.subject === idOfB,
      );
      expect(tasks.map((r) => r.row)).toMatchObject([
        { tenant_id: w.b.ids.tenantId, for: 'staff', code: 'close_by_hand', count: 1 },
      ]);
      const listed = await c.query('select * from platform_api.ads_tasks_of($1::uuid)', [
        w.b.ids.tenantId,
      ]);
      expect(listed.map((r) => r.code)).toEqual(['k1_task']);
    });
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
