// The seven platform tables of the staff side of advertising (TADOS03, Q41.1901, migration
// `platform/4180_ads_overview.sql`), read from the catalog: columns, types, nullability and
// defaults, keys, indexes, checks and rights, and that `schema/platform.ts` describes the same.
// Then what the checks do: one value outside each is refused, a row with only its key shows null
// and not 0, the rank for each health. Rows are written by erp_admin in a transaction that is
// rolled back. The seeded values, the late arrival of a file with a lower number and the order of
// the sorts are proven on a copy of the migration in a scratch schema, so nothing here depends on
// what another file did to the shared rows.
import { readFileSync } from 'node:fs';
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { migrate } from '../src/migrate.ts';
import * as drizzlePlatform from '../src/schema/platform.ts';
import { createTestTenant, withConn } from '../src/testing.ts';
import { scratch } from './migrate/support.ts';

const FILE = '4180_ads_overview.sql';
const DENIED = '42501';
const CHECK = '23514';
const NOT_NULL = '23502';

type Column = [name: string, type: string, nullable: boolean, defaultValue: string | null];
const TIME = 'timestamp with time zone';
const key = (name: string, type: string): Column => [name, type, false, null];
const open = (type: string, ...names: string[]): Column[] =>
  names.map((n) => [n, type, true, null]);
const STAMPS: Column[] = [
  ['created_at', TIME, false, 'now()'],
  ['updated_at', TIME, false, 'now()'],
];

const TABLES: Record<string, Column[]> = {
  ads_overview: [
    key('tenant_id', 'uuid'),
    ...open(TIME, 'refreshed_at'),
    ...open('text', 'state', 'stopped_by', 'mode'),
    ...open('character(3)', 'currency'),
    ...open('bigint', 'budget_minor', 'ceiling_minor'),
    ...open('boolean', 'ceiling_default'),
    ...open('bigint', 'spent_minor', 'unlisted_minor', 'funds_left_minor', 'share_minor'),
    ...open('bigint', 'budget_usd_cents', 'spent_usd_cents', 'worst_usd_cents'),
    ...open('integer', 'managed', 'connected', 'campaigns', 'proposed', 'in_doubt', 'failed_day'),
    ...open('integer', 'open_tasks', 'tests_running'),
    ...open('date', 'figures_through'),
    ...open('text', 'health'),
    [
      'health_rank',
      'smallint',
      true,
      "CASE health WHEN 'bad'::text THEN 0 WHEN 'watch'::text THEN 1 WHEN 'ok'::text THEN 2 ELSE 3 END",
    ],
    ['reasons', 'jsonb', false, "'[]'::jsonb"],
    ...open(TIME, 'index_at'),
    ...open('uuid', 'index_id'),
    ...open(TIME, 'off_at'),
    ...STAMPS,
  ],
  ads_overview_platforms: [
    key('tenant_id', 'uuid'),
    key('platform', 'text'),
    key('origin', 'text'),
    key('accounts', 'integer'),
    key('paused', 'integer'),
    key('campaigns', 'integer'),
    ...open('bigint', 'spent_usd_cents'),
    ...open('date', 'figures_through'),
    ['stop_causes', 'jsonb', false, "'[]'::jsonb"],
    key('read_at', TIME),
    ...STAMPS,
  ],
  ads_change_index: [
    key('tenant_id', 'uuid'),
    key('change_id', 'uuid'),
    ...open('uuid', 'account_id'),
    key('platform', 'text'),
    key('kind', 'text'),
    ...open('text', 'basis', 'reason'),
    key('state', 'text'),
    ...open('text', 'wait_reason'),
    key('raising', 'boolean'),
    ...open('text', 'error_class', 'error_code'),
    ...open('uuid', 'undo_of'),
    key('made_at', TIME),
    key('moved_at', TIME),
    ...STAMPS,
  ],
  ads_quota_slots: [
    key('platform', 'text'),
    key('slot', TIME),
    key('used', 'bigint'),
    key('peak', 'integer'),
    ...STAMPS,
  ],
  ads_platform_facts: [
    key('platform', 'text'),
    ...open('date', 'version_ends_on'),
    ...open('text', 'version_for'),
    ...open(TIME, 'version_checked_at'),
    ...open('bigint', 'daily_limit'),
    ...open('uuid', 'set_by'),
    ...open('text', 'note'),
    ...STAMPS,
  ],
  ads_overview_state: [
    key('id', 'smallint'),
    ...open(TIME, 'off_at'),
    ...open('uuid', 'off_by'),
    ...open('text', 'reason'),
    ...open(TIME, 'on_since', 'last_walk_began_at'),
    ...STAMPS,
  ],
  ads_stop_checks: [
    key('tenant_id', 'uuid'),
    key('platform', 'text'),
    ...open(TIME, 'read_at', 'structure_at'),
    ...open('integer', 'open_accounts', 'campaigns', 'in_flight'),
    ...open(TIME, 'quiet_since'),
    ...open('boolean', 'key_off'),
    ...open('text', 'problem'),
    ...open(TIME, 'tried_at'),
    ...STAMPS,
  ],
};
const NAMES = Object.keys(TABLES);
const WITH_TENANT = NAMES.filter((t) => TABLES[t]?.some(([name]) => name === 'tenant_id'));

const KEYS: Record<string, string> = {
  ads_overview: 'tenant_id',
  ads_overview_platforms: 'tenant_id, platform, origin',
  ads_change_index: 'tenant_id, change_id',
  ads_quota_slots: 'platform, slot',
  ads_platform_facts: 'platform',
  ads_overview_state: 'id',
  ads_stop_checks: 'tenant_id, platform',
};

/** `K` of Q41.1901. */
const K = 'made_at DESC, tenant_id DESC, change_id DESC';
const INDEXES: Record<string, string> = {
  ads_overview_worst_idx:
    "ads_overview (COALESCE(worst_usd_cents, '-1'::integer::bigint) DESC, tenant_id DESC)",
  ads_overview_spent_idx:
    "ads_overview (COALESCE(spent_usd_cents, '-1'::integer::bigint) DESC, tenant_id DESC)",
  ads_overview_health_idx: 'ads_overview (health_rank, tenant_id)',
  ads_overview_platforms_platform_idx: 'ads_overview_platforms (platform, tenant_id)',
  ads_change_index_made_idx: `ads_change_index (${K})`,
  ads_change_index_platform_idx: `ads_change_index (platform, ${K})`,
  ads_change_index_state_idx: `ads_change_index (state, ${K})`,
  ads_change_index_platform_state_idx: `ads_change_index (platform, state, ${K})`,
  ads_change_index_open_idx:
    "ads_change_index (tenant_id, updated_at) WHERE state = ANY (ARRAY['proposed'::text, 'waiting'::text, 'ready'::text, 'sending'::text, 'unknown'::text])",
  ads_stop_checks_tried_idx: 'ads_stop_checks (platform, tried_at)',
};

type Row = Record<string, unknown>;
/** A row of each table with a value in every column that has a check. */
const full = (tenantId: string): Record<string, Row> => ({
  ads_overview: {
    tenant_id: tenantId,
    state: 'on',
    stopped_by: 'staff',
    mode: 'by_itself',
    currency: 'EUR',
    ...Object.fromEntries(OVERVIEW_AMOUNTS.map((c) => [c, 0])),
    health: 'ok',
    reasons: '["near_budget", "funds_low"]',
  },
  ads_overview_platforms: {
    tenant_id: tenantId,
    platform: 'google',
    origin: 'managed',
    accounts: 0,
    paused: 0,
    campaigns: 0,
    spent_usd_cents: 0,
    stop_causes: '["stopped"]',
    read_at: 'now',
  },
  ads_change_index: {
    tenant_id: tenantId,
    change_id: newId(),
    platform: 'google',
    kind: 'set_budget',
    basis: 'runner',
    reason: 'pace',
    state: 'failed',
    wait_reason: 'rate',
    raising: true,
    error_class: 'other',
    error_code: 'quotaError.RESOURCE_EXHAUSTED',
    made_at: 'now',
    moved_at: 'now',
  },
  // A slot long before any that the fleet part writes.
  ads_quota_slots: { platform: 'google', slot: '2001-01-01T00:00:00Z', used: 0, peak: 0 },
  ads_platform_facts: { platform: 'amazon', version_for: 'v27.0', daily_limit: 0, note: 'n' },
  ads_overview_state: { id: 1, reason: 'r' },
  ads_stop_checks: {
    tenant_id: tenantId,
    platform: 'google',
    open_accounts: 0,
    campaigns: 0,
    in_flight: 0,
    problem: 'slow',
  },
});
const OVERVIEW_AMOUNTS = (TABLES.ads_overview ?? [])
  .filter(([name, type]) => ['bigint', 'integer'].includes(type) && name !== 'health_rank')
  .map(([name]) => name);

const CODES_BAD = ['["Free text"]', '["ok", "x y"]', '[1]', '[null]', '[["ok"]]', '{"a": "ok"}'];
const CODE_BAD = ['Free text', 'x.y', '1x', '', 'x\n', 'x'.repeat(61)];
const PLATFORM_BAD = ['all', 'snapchat', 'Google', ''];
/** Per table and column with a check: values outside it. */
const REFUSED: Record<string, Record<string, unknown[]>> = {
  ads_overview: {
    state: ['paused', ''],
    stopped_by: ['platform'],
    mode: CODE_BAD,
    currency: ['eur', 'EU', 'E1R'],
    ...Object.fromEntries(OVERVIEW_AMOUNTS.map((c) => [c, [-1]])),
    health: ['good'],
    reasons: [...CODES_BAD, '"ok"', 'null'],
  },
  ads_overview_platforms: {
    platform: PLATFORM_BAD,
    origin: ['own'],
    accounts: [-1],
    paused: [-1],
    campaigns: [-1],
    spent_usd_cents: [-1],
    stop_causes: [...CODES_BAD, '"ok"', 'null'],
  },
  ads_change_index: {
    platform: PLATFORM_BAD,
    kind: CODE_BAD,
    basis: CODE_BAD,
    reason: CODE_BAD,
    state: CODE_BAD,
    wait_reason: CODE_BAD,
    error_class: ['not_found', 'timeout'],
    error_code: ['', 'two words', 'a@b.example', 'é', 'x\n', 'x'.repeat(101)],
  },
  ads_quota_slots: { platform: PLATFORM_BAD, used: [-1], peak: [-1] },
  ads_platform_facts: {
    platform: PLATFORM_BAD,
    version_for: ['', 'two words', 'v'.repeat(41)],
    daily_limit: [-1],
    note: ['n'.repeat(501)],
  },
  ads_overview_state: { id: [0, 2], reason: ['r'.repeat(501)] },
  ads_stop_checks: {
    platform: PLATFORM_BAD,
    open_accounts: [-1],
    campaigns: [-1],
    in_flight: [-1],
    problem: ['unknown'],
  },
};

const catalog = <R extends Row>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** Runs `fn` as erp_admin in a transaction that is always rolled back. */
const rolledBack = <T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn('admin', 'platform', async (c) => {
    await c.query('begin');
    try {
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });

const insert = (c: SqlRunner, table: string, row: Row) => {
  const names = Object.keys(row);
  const types = new Map((TABLES[table] ?? []).map(([name, type]) => [name, type]));
  return c.query<Row>(
    `insert into platform.${table} (${names.join(', ')})
     values (${names.map((n, i) => `$${i + 1}::text::${types.get(n)}`).join(', ')}) returning *`,
    names.map((n) => (row[n] === null ? null : String(row[n]))),
  );
};

/** 'accepted', or the SQLSTATE and the constraint that refused; the transaction goes on. */
async function attempt(c: SqlRunner, run: () => Promise<unknown>): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await run();
    return 'accepted';
  } catch (e) {
    const { code, constraint_name: name } = e as { code?: string; constraint_name?: string };
    return [code, name].filter(Boolean).join(' ');
  } finally {
    await c.query('rollback to savepoint attempt');
  }
}

describe('the seven tables of 4180_ads_overview.sql, from the catalog', () => {
  it('have exactly the columns of Q41.1901, in order, with type, nullability and default', async () => {
    const rows = await catalog<{ t: string; n: string; type: string; nn: boolean; d: string }>(
      `select c.relname::text as t, a.attname::text as n, format_type(a.atttypid, a.atttypmod) as type,
              a.attnotnull as nn, pg_get_expr(d.adbin, d.adrelid) as d
         from pg_attribute a join pg_class c on c.oid = a.attrelid
         left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
        where c.relnamespace = 'platform'::regnamespace and c.relname = any($1::text[])
          and a.attnum > 0 and not a.attisdropped
        order by 1, a.attnum`,
      [NAMES],
    );
    for (const [table, columns] of Object.entries(TABLES)) {
      const real = rows
        .filter((r) => r.t === table)
        .map((r) => [r.n, r.type, !r.nn, r.d === null ? null : oneLine(r.d)]);
      expect(real, table).toEqual(columns);
    }
    const generated = await catalog(
      `select attrelid::regclass::text as t, attname::text as n from pg_attribute
        where attrelid = any($1::regclass[]) and attgenerated = 's'`,
      [NAMES.map((t) => `platform.${t}`)],
    );
    expect(generated).toEqual([{ t: 'platform.ads_overview', n: 'health_rank' }]);
  });

  it('have their keys; four name a tenant, reference platform.tenants alone and go with it', async () => {
    const rows = await catalog<{ t: string; type: string; def: string }>(
      `select c.relname::text as t, o.contype::text as type, pg_get_constraintdef(o.oid) as def
         from pg_constraint o join pg_class c on c.oid = o.conrelid
        where c.relnamespace = 'platform'::regnamespace and c.relname = any($1::text[])
          and o.contype <> 'c'`,
      [NAMES],
    );
    expect(WITH_TENANT).toHaveLength(4);
    for (const table of NAMES) {
      const of = (type: string) => rows.filter((r) => r.t === table && r.type === type);
      expect(
        of('p').map((r) => r.def),
        table,
      ).toEqual([`PRIMARY KEY (${KEYS[table]})`]);
      expect(
        of('f').map((r) => r.def),
        table,
      ).toEqual(
        WITH_TENANT.includes(table)
          ? ['FOREIGN KEY (tenant_id) REFERENCES platform.tenants(id) ON DELETE CASCADE']
          : [],
      );
    }
    expect(rows).toHaveLength(NAMES.length + WITH_TENANT.length);
  });

  it('have the indexes of Q41.1901 and no other', async () => {
    const rows = await catalog<{ name: string; def: string }>(
      `select i.relname::text as name, t.relname::text || ' ' ||
              regexp_replace(pg_get_indexdef(i.oid, 0, true), '^.* USING btree ', '') as def
         from pg_index x join pg_class i on i.oid = x.indexrelid join pg_class t on t.oid = x.indrelid
        where t.relnamespace = 'platform'::regnamespace and t.relname = any($1::text[])
          and not x.indisprimary`,
      [NAMES],
    );
    expect(Object.fromEntries(rows.map((r) => [r.name, r.def]))).toEqual(INDEXES);
  });

  it('are described the same in schema/platform.ts', async () => {
    const defined = Object.values(drizzlePlatform)
      .filter((t): t is PgTable => is(t, PgTable))
      .map((t) => getTableConfig(t));
    const names = await catalog<{ t: string; type: string; name: string }>(
      `select c.relname::text as t, 'c' as type, o.conname::text as name
         from pg_constraint o join pg_class c on c.oid = o.conrelid
        where c.relnamespace = 'platform'::regnamespace and o.contype = 'c'
       union all
       select t.relname::text, 'i', i.relname::text
         from pg_index x join pg_class i on i.oid = x.indexrelid join pg_class t on t.oid = x.indrelid
        where t.relnamespace = 'platform'::regnamespace and not x.indisprimary`,
    );
    for (const [table, columns] of Object.entries(TABLES)) {
      const t = defined.find((x) => x.name === table);
      if (!t) throw new Error(`schema/platform.ts does not declare ${table}`);
      expect(t.schema).toBe('platform');
      expect(
        t.columns.map((c) => [
          c.name,
          c.getSQLType().replace('char(3)', 'character(3)'),
          !c.notNull,
          c.default !== undefined || c.generated !== undefined,
        ]),
        table,
      ).toEqual(columns.map(([n, type, nullable, d]) => [n, type, nullable, d !== null]));
      const keyOf = [
        ...t.columns.filter((c) => c.primary).map((c) => c.name),
        ...t.primaryKeys.flatMap((k) => k.columns.map((c) => c.name)),
      ];
      expect(keyOf.join(', '), table).toBe(KEYS[table]);
      expect(
        t.foreignKeys.map((f) => f.onDelete),
        table,
      ).toEqual(WITH_TENANT.includes(table) ? ['cascade'] : []);
      const real = (type: string) =>
        names
          .filter((r) => r.t === table && r.type === type)
          .map((r) => r.name)
          .sort();
      expect(t.checks.map((c) => c.name).sort(), table).toEqual(real('c'));
      expect(t.indexes.map((i) => i.config.name).sort(), table).toEqual(real('i'));
    }
  });
});

describe('the rights on the seven tables', () => {
  it('erp_admin has the four verbs of the default privileges of 0001', async () => {
    const rows = await catalog<{ t: string; verbs: string[] }>(
      `select c.relname::text as t,
              array(select v from unnest(array['select', 'insert', 'update', 'delete']) v
                     where has_table_privilege('erp_admin', c.oid, v)) as verbs
         from pg_class c
        where c.relnamespace = 'platform'::regnamespace and c.relname = any($1::text[])`,
      [NAMES],
    );
    expect(Object.fromEntries(rows.map((r) => [r.t, r.verbs]))).toEqual(
      Object.fromEntries(NAMES.map((t) => [t, ['select', 'insert', 'update', 'delete']])),
    );
  });

  it.each(NAMES)('erp_client gets 42501 on platform.%s for every verb', async (table) => {
    const answers = await withConn('client', 'platform', async (c) => {
      const out: string[] = [];
      for (const text of [
        `select 1 from platform.${table}`,
        `insert into platform.${table} default values`,
        `update platform.${table} set updated_at = now()`,
        `delete from platform.${table}`,
      ]) {
        out.push(
          await c.query(text).then(
            () => 'accepted',
            (e: { code?: unknown }) => String(e.code),
          ),
        );
      }
      return out;
    });
    expect(answers).toEqual([DENIED, DENIED, DENIED, DENIED]);
    const [any] = await catalog<{ any: boolean }>(
      `select has_table_privilege('erp_client', $1, 'select, insert, update, delete, truncate, references, trigger')
              or has_any_column_privilege('erp_client', $1, 'select, insert, update, references') as any`,
      [`platform.${table}`],
    );
    expect(any).toEqual({ any: false });
  });
});

describe('what the seven tables take', () => {
  let tenantId = '';
  beforeAll(async () => {
    tenantId = (await createTestTenant()).tenantId;
  });

  it('names a refused value for every check there is', async () => {
    const rows = await catalog<{ t: string; name: string }>(
      `select c.relname::text as t, o.conname::text as name
         from pg_constraint o join pg_class c on c.oid = o.conrelid
        where c.relnamespace = 'platform'::regnamespace and c.relname = any($1::text[])
          and o.contype = 'c' order by 1, 2`,
      [NAMES],
    );
    const named = Object.entries(REFUSED).flatMap(([t, columns]) =>
      Object.keys(columns).map((c) => `${t}_${c}_check`),
    );
    expect(rows.map((r) => r.name).sort()).toEqual(named.sort());
  });

  it.each(NAMES)(
    'platform.%s takes a full row and refuses a value outside each check',
    async (table) => {
      const base = full(tenantId)[table] ?? {};
      await rolledBack(async (c) => {
        // The one row of this table is there already; the case is about its checks.
        if (table === 'ads_overview_state')
          await c.query('delete from platform.ads_overview_state');
        expect(await attempt(c, () => insert(c, table, base))).toBe('accepted');
        const wrong: string[] = [];
        for (const [column, values] of Object.entries(REFUSED[table] ?? {})) {
          for (const value of values) {
            const got = await attempt(c, () => insert(c, table, { ...base, [column]: value }));
            const want = `${CHECK} ${table}_${column}_check`;
            if (got !== want) wrong.push(`${column} = ${JSON.stringify(value)}: ${got}`);
          }
        }
        expect(wrong).toEqual([]);
      });
    },
  );

  it('takes the closed lists whole, and refuses null where Q41.1901 has none', async () => {
    const rows = full(tenantId);
    const lists: [table: string, column: string, values: string[]][] = [
      ['ads_overview', 'state', ['off', 'starting', 'on', 'stopping']],
      ['ads_overview', 'stopped_by', ['tenant', 'staff']],
      ['ads_overview', 'health', ['ok', 'watch', 'bad']],
      ['ads_overview_platforms', 'origin', ['managed', 'connected']],
      ['ads_stop_checks', 'problem', ['unreadable', 'slow']],
      [
        'ads_change_index',
        'error_class',
        // `WireErrorClass` of the wire packages, and `other`.
        'auth permission rate quota policy billing invalid notFound conflict transient unknown other'.split(
          ' ',
        ),
      ],
      ...['ads_overview_platforms', 'ads_change_index', 'ads_quota_slots', 'ads_stop_checks'].map(
        (t): [string, string, string[]] => [
          t,
          'platform',
          ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'],
        ],
      ),
    ];
    await rolledBack(async (c) => {
      const wrong: string[] = [];
      for (const [table, column, values] of lists) {
        for (const value of values) {
          const got = await attempt(c, () => insert(c, table, { ...rows[table], [column]: value }));
          if (got !== 'accepted') wrong.push(`${table}.${column} = ${value}: ${got}`);
        }
      }
      for (const [table, columns] of Object.entries(TABLES)) {
        for (const [name, , nullable] of columns) {
          if (nullable) continue;
          const got = await attempt(c, () => insert(c, table, { ...rows[table], [name]: null }));
          if (!got.startsWith(NOT_NULL)) wrong.push(`${table}.${name} = null: ${got}`);
        }
      }
      expect(wrong).toEqual([]);
    });
  });

  it('a stop check that was only claimed shows null and not 0', async () => {
    const [row] = await rolledBack((c) =>
      insert(c, 'ads_stop_checks', { tenant_id: tenantId, platform: 'google', tried_at: 'now' }),
    );
    const { tenant_id, platform, tried_at, created_at, updated_at, ...rest } = row ?? {};
    expect([tenant_id, platform]).toEqual([tenantId, 'google']);
    for (const at of [tried_at, created_at, updated_at]) expect(at).toBeInstanceOf(Date);
    expect(rest).toEqual({
      read_at: null,
      structure_at: null,
      open_accounts: null,
      campaigns: null,
      in_flight: null,
      quiet_since: null,
      key_off: null,
      problem: null,
    });
  });

  it('an overview row that was never read goes in: everything else null; the rank per health', async () => {
    await rolledBack(async (c) => {
      const ranks: unknown[] = [];
      for (const health of ['bad', 'watch', 'ok', null]) {
        await c.query('savepoint one');
        const [row] = await insert(c, 'ads_overview', {
          tenant_id: tenantId,
          health,
          reasons: '["unreadable"]',
        });
        await c.query('rollback to savepoint one');
        const { health_rank, reasons, ...rest } = row ?? {};
        ranks.push([health, health_rank]);
        expect(reasons).toEqual(['unreadable']);
        const set = Object.entries(rest).filter(([, v]) => v !== null);
        expect(set.map(([n]) => n)).toEqual([
          'tenant_id',
          ...(health ? ['health'] : []),
          'created_at',
          'updated_at',
        ]);
      }
      expect(ranks).toEqual([
        ['bad', 0],
        ['watch', 1],
        ['ok', 2],
        [null, 3],
      ]);
      // It follows the health on an update and cannot be written.
      await insert(c, 'ads_overview', { tenant_id: tenantId });
      const mine = `where tenant_id = '${tenantId}'`;
      const [moved] = await c.query(
        `update platform.ads_overview set health = 'bad' ${mine} returning health_rank, reasons`,
      );
      expect(moved).toEqual({ health_rank: 0, reasons: [] });
      expect(
        await attempt(c, () => c.query(`update platform.ads_overview set health_rank = 3 ${mine}`)),
      ).toBe('428C9');
    });
  });

  it('the shared database holds the seeded rows', async () => {
    const facts = await catalog(
      'select platform from platform.ads_platform_facts order by platform',
    );
    expect(facts.map((r) => r.platform)).toEqual([
      'google',
      'linkedin',
      'meta',
      'microsoft',
      'tiktok',
    ]);
    expect(await catalog('select id from platform.ads_overview_state')).toEqual([{ id: 1 }]);
  });
});

describe('4180 in a scratch schema', () => {
  const s = scratch();
  afterAll(() => s.cleanup());
  const run = () =>
    migrate({
      target: 'test',
      migrationsDir: s.dir,
      schema: s.meta,
      log: () => {},
      retryPauseMs: 50,
    });
  const source = readFileSync(new URL(`../migrations/platform/${FILE}`, import.meta.url), 'utf8');
  const TENANTS = 3000;

  it('goes in before a file with a lower number, which is applied alone when it arrives', async () => {
    s.write(
      'platform',
      '0001_schema.sql',
      'create schema $S; create table $S.tenants (id uuid primary key);',
    );
    s.write('platform', FILE, source.replaceAll('platform.', '$S.'));
    const first = await run();
    expect(first.applied.map((a) => a.name)).toEqual(['0001_schema.sql', FILE]);
    // What TADH to TADM bring later (4100 to 4122).
    s.write('platform', '4100_late.sql', 'create table $S.ads_late (n int);');
    s.write('platform', '4122_late.sql', 'alter table $S.ads_late add column m int;');
    const late = await run();
    expect(late.applied.map((a) => a.name)).toEqual(['4100_late.sql', '4122_late.sql']);
    expect((await run()).applied).toEqual([]);
    const tables = await s.sql.unsafe(
      `select tablename as t from pg_tables where schemaname = '${s.schema}' and tablename like 'ads%'`,
    );
    expect(tables.map((r) => r.t).sort()).toEqual([...NAMES, 'ads_late'].sort());
  });

  it('inserts five platforms, 15,000 a day for google alone, and the one row of the state', async () => {
    const facts = await s.sql.unsafe(
      `select platform, daily_limit::int as "dailyLimit",
              num_nulls(version_ends_on, version_for, version_checked_at, set_by, note) as nulls
         from ${s.schema}.ads_platform_facts order by platform`,
    );
    expect(facts.map((r) => ({ ...r }))).toEqual([
      { platform: 'google', dailyLimit: 15000, nulls: 5 },
      { platform: 'linkedin', dailyLimit: null, nulls: 5 },
      { platform: 'meta', dailyLimit: null, nulls: 5 },
      { platform: 'microsoft', dailyLimit: null, nulls: 5 },
      { platform: 'tiktok', dailyLimit: null, nulls: 5 },
    ]);
    const state = await s.sql.unsafe(
      `select id, num_nulls(off_at, off_by, reason, on_since, last_walk_began_at) as nulls
         from ${s.schema}.ads_overview_state`,
    );
    expect(state.map((r) => ({ ...r }))).toEqual([{ id: 1, nulls: 5 }]);
  });

  it('serves the three sorts from their indexes, page by page, a null at the end', async () => {
    // A third of the tenants is not known in each money column; many amounts are equal.
    await s.sql
      .unsafe(
        `insert into ${s.schema}.tenants select gen_random_uuid() from generate_series(1, ${TENANTS});
       insert into ${s.schema}.ads_overview (tenant_id, worst_usd_cents, spent_usd_cents, health)
       select id, case when n % 3 > 0 then n % 40 end, case when n % 3 > 1 then n % 50 end,
              (array['bad', 'watch', 'ok', null])[n % 4 + 1]
         from (select id, row_number() over ()::int as n from ${s.schema}.tenants) t;
       analyze ${s.schema}.ads_overview`,
      )
      .simple();
    const sorts = [
      ['ads_overview_worst_idx', 'coalesce(worst_usd_cents, -1)', 'desc', '<', '-1'],
      ['ads_overview_spent_idx', 'coalesce(spent_usd_cents, -1)', 'desc', '<', '-1'],
      ['ads_overview_health_idx', 'health_rank', 'asc', '>', '3'],
    ] as const;
    for (const [index, value, direction, after, last] of sorts) {
      const page = (where: string, limit: number) =>
        `select ${value}::text as v, tenant_id::text as id from ${s.schema}.ads_overview ${where}
          order by ${value} ${direction}, tenant_id ${direction} limit ${limit}`;
      const seen: { v: string; id: string }[] = [];
      let where = '';
      let middle = '';
      for (;;) {
        const rows = await s.sql.unsafe<{ v: string; id: string }[]>(page(where, 500));
        seen.push(...rows);
        const end = rows.at(-1);
        if (rows.length < 500 || !end) break;
        where = `where (${value}, tenant_id) ${after} (${end.v}, '${end.id}'::uuid)`;
        if (seen.length === TENANTS / 2) middle = where;
      }
      expect(new Set(seen.map((r) => r.id)).size, index).toBe(TENANTS);
      expect(seen, index).toHaveLength(TENANTS);
      const values = seen.map((r) => Number(r.v));
      const sign = direction === 'desc' ? -1 : 1;
      expect(values, index).toEqual([...values].sort((a, b) => sign * (a - b)));
      expect(seen.at(-1)?.v, index).toBe(last);
      // The first page and a page in the middle both come from the index, without a sort.
      expect(middle, index).not.toBe('');
      for (const w of ['', middle]) {
        const plan = await s.sql.unsafe(`explain ${page(w, 50)}`);
        const text = plan.map((r) => r['QUERY PLAN']).join('\n');
        expect(text, index).toContain(`using ${index}`);
        expect(text, index).not.toContain('Sort');
      }
    }
  });
});
