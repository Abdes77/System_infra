// The tables of the campaign planner (TADAS03a, autobuild/SPEC.md Q41.1401): `tenant.ads_briefs`
// and `tenant.ads_planner_state` of tenant migration 4140, written as erp_client inside a tenant
// context. Every check of both tables refuses its wrong value and is named by the refusal; a
// tenant has at most one open run; tenant B sees and changes nothing of tenant A.
import { describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

type Table = 'ads_briefs' | 'ads_planner_state';
const TABLES: Table[] = ['ads_briefs', 'ads_planner_state'];
const DENIED = '42501';
const T = '2026-12-01T10:00:00Z';

/** The factory's valid row of `table` for `tenant` (an ended run), with `over` set on it. */
const rowOf = (table: Table, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};
/** What makes the factory's run an open one. */
const OPEN: JsonObject = { status: 'open', ended_at: null };

/**
 * Runs a statement in a savepoint: how many rows it answered, or the constraint that refused it,
 * or the SQLSTATE when no constraint did.
 */
async function attempt(c: SqlRunner, text: string, params: unknown[] = []) {
  await c.query('savepoint attempt');
  try {
    const rows = await c.query(text, params);
    await c.query('release savepoint attempt');
    return rows.length;
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    const { constraint_name, code } = e as { constraint_name?: string; code?: string };
    return constraint_name || String(code ?? e);
  }
}
const put = (c: SqlRunner, table: Table, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return attempt(c, `${text} returning 1`, params);
};

/** An object, or a list, of exactly `bytes` bytes as `jsonb::text` prints it. */
const object = (bytes: number): JsonObject => ({ text: 'x'.repeat(bytes - 12) });
const list = (bytes: number): string[] => ['x'.repeat(bytes - 4)];
const entries = (n: number): JsonObject[] => Array.from({ length: n }, () => ({ id: newId() }));

const CODE_MAX = 'c'.repeat(60);
const BAD_CODES = ['', 'Staff', '1st', '_x', 'a-b', 'a b', `${CODE_MAX}c`, 'a\n'];
const BAD_HASHES = ['', 'a'.repeat(63), 'a'.repeat(65), 'A'.repeat(64), 'g'.repeat(64)];
const KIB_32 = 32_768;
const KIB_256 = 262_144;

/** Per constraint: the table and the wrong values, each wrong for this constraint alone. */
const CHECKS: [string, Table, JsonObject[]][] = [
  ['ads_briefs_status_check', 'ads_briefs', [{ status: 'running' }, { status: '' }]],
  ['ads_briefs_cause_shape', 'ads_briefs', BAD_CODES.map((cause) => ({ cause }))],
  ['ads_briefs_stage_shape', 'ads_briefs', BAD_CODES.map((stage) => ({ stage }))],
  [
    'ads_briefs_waiting_for_shape',
    'ads_briefs',
    BAD_CODES.map((waiting_for) => ({ ...OPEN, waiting_for, waiting_since: T })),
  ],
  ['ads_briefs_error_shape', 'ads_briefs', BAD_CODES.map((error) => ({ error }))],
  ['ads_briefs_brief_hash_shape', 'ads_briefs', BAD_HASHES.map((brief_hash) => ({ brief_hash }))],
  [
    'ads_briefs_instruction_hash_shape',
    'ads_briefs',
    BAD_HASHES.map((instruction_hash) => ({ instruction_hash })),
  ],
  ['ads_briefs_work_object', 'ads_briefs', [{ work: [] }, { work: 'text' }, { work: 1 }]],
  ['ads_briefs_work_size', 'ads_briefs', [{ work: object(KIB_256 + 1) }]],
  ['ads_briefs_brief_object', 'ads_briefs', [{ brief: [] }, { brief: 'text' }]],
  ['ads_briefs_asks_min', 'ads_briefs', [{ asks: -1 }]],
  ['ads_briefs_attempt_min', 'ads_briefs', [{ attempt: -1 }]],
  [
    'ads_briefs_ended_pair',
    'ads_briefs',
    [
      { status: 'open' },
      ...['needs', 'done', 'failed', 'dropped'].map((status) => ({ status, ended_at: null })),
    ],
  ],
  [
    'ads_briefs_lease_pair',
    'ads_briefs',
    [
      { ...OPEN, lease_id: newId() },
      { ...OPEN, lease_until: T },
    ],
  ],
  [
    'ads_briefs_waiting_pair',
    'ads_briefs',
    [
      { ...OPEN, waiting_for: 'approval' },
      { ...OPEN, waiting_since: T },
    ],
  ],
  ['ads_briefs_wait_until_waiting', 'ads_briefs', [{ ...OPEN, wait_until: T }]],
  ['ads_planner_state_values_object', 'ads_planner_state', [{ values: [] }, { values: 'on' }]],
  ['ads_planner_state_values_size', 'ads_planner_state', [{ values: object(KIB_32 + 1) }]],
  ['ads_planner_state_media_list', 'ads_planner_state', [{ media: {} }, { media: entries(21) }]],
  [
    'ads_planner_state_pending_list',
    'ads_planner_state',
    [{ pending: {} }, { pending: 'start' }, { pending: entries(51) }],
  ],
  ['ads_planner_state_last_object', 'ads_planner_state', [{ last: [] }]],
  ['ads_planner_state_last_size', 'ads_planner_state', [{ last: object(KIB_256 + 1) }]],
  ['ads_planner_state_claims_object', 'ads_planner_state', [{ claims: [] }]],
  ['ads_planner_state_claims_size', 'ads_planner_state', [{ claims: object(KIB_256 + 1) }]],
  ['ads_planner_state_refreshed_array', 'ads_planner_state', [{ refreshed: {} }]],
  ['ads_planner_state_refreshed_size', 'ads_planner_state', [{ refreshed: list(KIB_32 + 1) }]],
  [
    'ads_planner_state_month_done_shape',
    'ads_planner_state',
    ['2026-13', '2026-00', '2026-1', '26-01', '2026-01-01', ''].map((month_done) => ({
      month_done,
    })),
  ],
];

describe('the checks of the planner tables', () => {
  it.each(CHECKS)('%s refuses its wrong values', async (name, table, wrong) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        for (const over of wrong) out.push(await put(c, table, rowOf(table, tenant, over)));
        return out;
      });
      expect(got, id).toEqual(wrong.map(() => name));
    }
  });

  it('are all of them in the list above, and no foreign key beside them', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select conname::text as name from pg_constraint
            where conrelid in ('tenant.ads_briefs'::regclass, 'tenant.ads_planner_state'::regclass)
              and contype <> 'p'`,
        ),
      );
      expect(rows.map((r) => r.name).sort(), id).toEqual(CHECKS.map(([name]) => name).sort());
    }
  });

  it('accept every valid value at its limit', async () => {
    const tenant = newTenantId();
    const good: [Table, JsonObject][] = [
      ...['needs', 'done', 'failed', 'dropped'].map((status): [Table, JsonObject] => [
        'ads_briefs',
        { status },
      ]),
      ['ads_briefs', { cause: CODE_MAX, stage: 'c', error: 'no_facts_2', asks: 0, attempt: 0 }],
      [
        'ads_briefs',
        { work: object(KIB_256), brief: {}, brief_hash: '0123456789abcdef'.repeat(4) },
      ],
      ['ads_briefs', { work: {}, brief: null, instruction_hash: 'f'.repeat(64) }],
      ['ads_briefs', { ...OPEN, waiting_for: 'approval', waiting_since: T }],
    ];
    const states: JsonObject[] = [
      { values: object(KIB_32), media: entries(20), pending: entries(50), month_done: '2026-12' },
      { last: object(KIB_256), claims: object(KIB_256), refreshed: list(KIB_32) },
      { media: [], pending: [], refreshed: [], month_done: null },
    ];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        for (const [table, over] of good) out.push(await put(c, table, rowOf(table, tenant, over)));
        // The open run leaves its wait for a lease, then waits for something with an end.
        for (const set of [
          `waiting_for = null, waiting_since = null, lease_id = id, lease_until = now()`,
          `lease_id = null, lease_until = null, waiting_for = 'platform', waiting_since = now(),
           wait_until = now()`,
        ]) {
          out.push(
            await attempt(
              c,
              `update tenant.ads_briefs set ${set} where status = 'open' returning 1`,
            ),
          );
        }
        for (const over of states) {
          out.push(await put(c, 'ads_planner_state', rowOf('ads_planner_state', tenant, over)));
          await c.query('delete from tenant.ads_planner_state');
        }
        return out;
      });
      expect(got, id).toEqual(Array(good.length + 2 + states.length).fill(1));
    }
  });

  it('refuse a run without its cause, its stage or one of its three times', async () => {
    const tenant = newTenantId();
    const needed = ['cause', 'stage', 'started_at', 'deadline_at', 'progress_at'];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: (number | string)[] = [];
        for (const column of needed) {
          const { [column]: _left, ...row } = rowOf('ads_briefs', tenant);
          out.push(await put(c, 'ads_briefs', row));
        }
        return out;
      });
      expect(got, id).toEqual(needed.map(() => '23502'));
    }
  });

  it('give the defaults: an open run nobody holds, and an empty state', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const [run, state] = await inTenant('client', target, tenant, async (c) => {
        const row = {
          cause: 'start',
          stage: 'look',
          started_at: T,
          deadline_at: T,
          progress_at: T,
        };
        const brief = insertSql('ads_briefs', { tenant_id: tenant, id: newId(), ...row });
        await c.query(brief.text, brief.params);
        await c.query('insert into tenant.ads_planner_state (tenant_id) values ($1)', [tenant]);
        const one = async (table: Table) =>
          (
            await c.query<{ row: JsonObject; stamped: boolean }>(
              `select to_jsonb(t) - 'tenant_id' - 'updated_at' as row,
                      updated_at is not null as stamped from tenant.${table} t`,
            )
          )[0];
        return [await one('ads_briefs'), await one('ads_planner_state')];
      });
      expect(run?.stamped, id).toBe(true);
      expect(run?.row, id).toEqual({
        id: expect.any(String),
        status: 'open',
        cause: 'start',
        cause_mark: null,
        stage: 'look',
        work: {},
        brief: null,
        brief_hash: null,
        instruction_hash: null,
        plan_id: null,
        plan_version: null,
        asks: 0,
        attempt: 0,
        lease_id: null,
        lease_until: null,
        waiting_for: null,
        waiting_since: null,
        wait_until: null,
        woken_by: null,
        error: null,
        started_at: expect.any(String),
        deadline_at: expect.any(String),
        progress_at: expect.any(String),
        ended_at: null,
      });
      expect(state, id).toEqual({
        stamped: true,
        row: {
          values: {},
          media: [],
          version: 1,
          set_by: null,
          pending: [],
          last: {},
          claims: {},
          refreshed: [],
          split_open: false,
          month_done: null,
          looked_at: null,
        },
      });
    }
  });
});

describe('one run at a time, one state', () => {
  it('refuses a second open run of one tenant, not an ended one, nor the open run of another', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const own = await inTenant('client', target, a, async (c) => [
        await put(c, 'ads_briefs', rowOf('ads_briefs', a, OPEN)),
        await put(c, 'ads_briefs', rowOf('ads_briefs', a, OPEN)),
        await put(c, 'ads_briefs', rowOf('ads_briefs', a)),
        await put(c, 'ads_briefs', rowOf('ads_briefs', a, { status: 'failed' })),
        await attempt(
          c,
          `update tenant.ads_briefs set status = 'open', ended_at = null
            where status = 'failed' returning 1`,
        ),
        // Once the open one has ended, the next may begin.
        await attempt(
          c,
          `update tenant.ads_briefs set status = 'dropped', ended_at = now()
            where status = 'open' returning 1`,
        ),
        await put(c, 'ads_briefs', rowOf('ads_briefs', a, OPEN)),
        await put(c, 'ads_planner_state', rowOf('ads_planner_state', a)),
        await put(c, 'ads_planner_state', rowOf('ads_planner_state', a)),
      ]);
      const open = 'ads_briefs_open_idx';
      expect(own, id).toEqual([1, open, 1, 1, open, 1, 1, 1, 'ads_planner_state_pkey']);
    }
    // The index is per tenant: with A's open run stored, B opens its own.
    for (const { id, target } of tenantDatabases()) {
      await stored(target, a, async () => {
        const theirs = await inTenant('client', target, b, (c) =>
          put(c, 'ads_briefs', rowOf('ads_briefs', b, OPEN)),
        );
        expect(theirs, id).toBe(1);
      });
    }
  });
});

/** Runs `fn` while tenant `a` has an open run and a state stored; removes them afterwards. */
async function stored(target: DbTarget, a: string, fn: () => Promise<void>): Promise<void> {
  const write = async (c: SqlRunner) => {
    for (const [table, over] of [
      ['ads_briefs', OPEN],
      ['ads_planner_state', {}],
    ] as const) {
      const { text, params } = insertSql(table, rowOf(table, a, over));
      await c.query(text, params);
    }
  };
  try {
    await inTenant('client', target, a, write, true);
    await fn();
  } finally {
    const purge = (c: SqlRunner) => c.query('select tenant_fn.purge_tenant($1::uuid)', [a]);
    await inTenant('migrator', target, a, purge, true);
  }
}

describe('tenant B and the rows of tenant A', () => {
  it('sees and changes nothing, writes no row of A, and neither does a connection without a tenant', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const rowsOfA = (target: DbTarget) =>
      inTenant('client', target, a, async (c) => {
        const out: unknown[] = [];
        for (const table of TABLES) {
          out.push(await c.query(`select to_jsonb(t) as row from tenant.${table} t`));
        }
        return out;
      });
    for (const { id, target } of tenantDatabases()) {
      await stored(target, a, async () => {
        const before = await rowsOfA(target);
        expect(
          before.map((rows) => (rows as unknown[]).length),
          id,
        ).toEqual([1, 1]);
        for (const role of ['client', 'admin'] as const) {
          for (const tenant of [b, null]) {
            const got = await inTenant(
              role,
              target,
              tenant,
              async (c) => {
                const out: (number | string)[] = [];
                for (const t of TABLES) {
                  out.push(
                    await attempt(c, `select 1 from tenant.${t}`),
                    await attempt(c, `select 1 from tenant.${t} where tenant_id = $1`, [a]),
                    await attempt(c, `update tenant.${t} set updated_at = now() returning 1`),
                    await attempt(c, `delete from tenant.${t} returning 1`),
                    await put(c, t, rowOf(t, a)),
                  );
                }
                return out;
              },
              true,
            );
            expect(got, `${id} ${role} ${tenant === null ? 'no tenant' : 'B'}`).toEqual([
              ...[0, 0, 0, 0, DENIED],
              ...[0, 0, 0, 0, DENIED],
            ]);
          }
        }
        // A row of B cannot be handed to A either.
        const moved = await inTenant('client', target, b, async (c) => {
          const out: (number | string)[] = [];
          for (const t of TABLES) {
            out.push(await put(c, t, rowOf(t, b)));
            out.push(await attempt(c, `update tenant.${t} set tenant_id = $1 returning 1`, [a]));
          }
          return out;
        });
        expect(moved, id).toEqual([1, DENIED, 1, DENIED]);
        expect(await rowsOfA(target), id).toEqual(before);
      });
    }
  });

  it('is kept out by forced row security on a primary key that begins with the tenant', async () => {
    for (const { id, target } of tenantDatabases()) {
      const shape = await withConn('migrator', target, (c) =>
        c.query(
          `select c.relname::text as name, c.relrowsecurity and c.relforcerowsecurity as forced,
                  (select string_agg(a.attname::text, ',' order by k.n) from pg_index i
                     cross join unnest(i.indkey) with ordinality k(attnum, n)
                     join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
                    where i.indrelid = c.oid and i.indisprimary) as key
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relname = any($1::text[]) order by 1`,
          [TABLES],
        ),
      );
      expect(shape, id).toEqual([
        { name: 'ads_briefs', forced: true, key: 'tenant_id,id' },
        { name: 'ads_planner_state', forced: true, key: 'tenant_id' },
      ]);
    }
  });
});
