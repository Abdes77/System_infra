// The five advertising tables of TADSS04 (migrations 4113 and 4114, widened by 4116, docs/design/part-41.md
// section 7, Q41.1111, Q41.1115 and Q41.1116): the mirror `ads_objects`, `ads_budget_days`,
// `ads_assets`, `ads_figures` and `ads_reads`, written as the app roles inside a tenant context.
// Every check of the catalog refuses its wrong value and accepts the values at its limits; one
// object of a platform is one row per account; only `erp_client` may delete, and only figures and
// readings; tenant B sees and changes nothing of tenant A.
import { describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant, tbl } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const TABLES = [
  'ads_assets',
  'ads_budget_days',
  'ads_figures',
  'ads_objects',
  'ads_reads',
] as const;
type Table = (typeof TABLES)[number];
type Case = [Table, string, string, JsonObject];
const ROLES: DbRole[] = ['client', 'admin'];
const AT = '2030-01-01T00:00:00Z';
const DAY = '2030-01-01';
const KINDS = ['campaign', 'ad_group', 'ad', 'keyword', 'lead_form', 'conversion'];

/** The factory's valid row of `table` for `tenant`, with `over` set on it. */
const rowOf = (table: Table, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};

/** 'accepted', or the name of the constraint or index that refused the row (else the SQLSTATE). */
const answerOf = (e: unknown): string => {
  // postgres.js names the constraint of a refused row in `constraint_name`.
  const { constraint_name, code } = e as { constraint_name?: string; code?: string };
  return constraint_name ?? String(code);
};
async function tryIn(c: SqlRunner, text: string, params: readonly unknown[] = []): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return answerOf(e);
  }
}
const put = (c: SqlRunner, table: Table, row: JsonObject): Promise<string> => {
  const { text, params } = insertSql(table, row);
  return tryIn(c, text, params);
};

// `{"text": "..."}` is 12 bytes and `["..."]` 4 bytes besides the text.
const KIB_64 = 65_536;
const big = (bytes: number): JsonObject => ({ text: 'x'.repeat(bytes - 12) });
const bigList = (bytes: number): string[] => ['x'.repeat(bytes - 4)];

/** A text column refuses the empty text and one character more than `max`. */
const lengths = (table: Table, column: string, max: number): Case[] =>
  ['', 'x'.repeat(max + 1)].map((text) => [
    table,
    `${table}_${column}_length`,
    `${column} of ${text.length} characters`,
    { [column]: text },
  ]);

// [table, constraint, what is wrong, the wrong values]
const BAD: Case[] = [
  ['ads_objects', 'ads_objects_kind_check', 'an unknown kind', { kind: 'asset_group' }],
  ...lengths('ads_objects', 'external_id', 200),
  ...[
    'a'.repeat(11),
    'a'.repeat(13),
    'A'.repeat(12),
    `${'a'.repeat(11)}1`,
    `${'a'.repeat(12)}\n`,
  ].map(
    (marker): Case => [
      'ads_objects',
      'ads_objects_marker_check',
      `the marker ${JSON.stringify(marker)}`,
      { marker },
    ],
  ),
  ...lengths('ads_objects', 'plan_key', 300),
  ['ads_objects', 'ads_objects_status_check', 'an unknown status', { status: 'ended' }],
  ...KINDS.filter((kind) => kind !== 'conversion').map(
    (kind): Case => [
      'ads_objects',
      'ads_objects_ready_kind',
      `a ${kind} that is ready`,
      { kind, status: 'ready' },
    ],
  ),
  ['ads_objects', 'ads_objects_review_check', 'an unknown review', { review: 'ok' }],
  ...(['review_reasons', 'edits'] as const).flatMap((column): Case[] => [
    ['ads_objects', `ads_objects_${column}_check`, `${column} as an object`, { [column]: {} }],
    [
      'ads_objects',
      `ads_objects_${column}_check`,
      `${column} over 64 KiB`,
      { [column]: bigList(KIB_64 + 1) },
    ],
  ]),
  ['ads_objects', 'ads_objects_daily_min', 'a daily budget below 0', { daily_minor: -1 }],
  ['ads_objects', 'ads_objects_lifetime_min', 'a whole budget below 0', { lifetime_minor: -1 }],
  ...lengths('ads_objects', 'shared_budget_id', 200),
  ['ads_objects', 'ads_objects_budget_since_together', 'the day alone', { budget_since: DAY }],
  [
    'ads_objects',
    'ads_objects_budget_since_together',
    'the budget alone',
    { budget_previous_max: 1 },
  ],
  [
    'ads_objects',
    'ads_objects_budget_previous_max_min',
    'a budget below 0',
    { budget_since: DAY, budget_previous_max: -1 },
  ],
  [
    'ads_objects',
    'ads_objects_end_day_moved_since',
    'a moved end day without a change',
    { end_day_moved: true },
  ],
  ['ads_objects', 'ads_objects_paused_by_check', 'the basis runner', { paused_by: 'runner' }],
  ...lengths('ads_objects', 'final_url', 8_192),
  [
    'ads_objects',
    'ads_objects_content_hash_check',
    '63 characters',
    { content_hash: 'a'.repeat(63) },
  ],
  ['ads_objects', 'ads_objects_content_hash_check', 'capitals', { content_hash: 'A'.repeat(64) }],
  ['ads_objects', 'ads_objects_data_check', 'a list', { data: [] }],
  ['ads_objects', 'ads_objects_data_check', 'over 64 KiB', { data: big(KIB_64 + 1) }],

  ['ads_budget_days', 'ads_budget_days_max_min', 'a budget below 0', { max_minor: -1 }],

  ['ads_assets', 'ads_assets_kind_check', 'an unknown kind', { kind: 'logo' }],
  ...lengths('ads_assets', 'asset_key', 200),
  ...lengths('ads_assets', 'platform_id', 200),
  ['ads_assets', 'ads_assets_label_length', '501 characters', { label: 'l'.repeat(501) }],
  ['ads_assets', 'ads_assets_state_check', 'an unknown state', { state: 'failed' }],
  ['ads_assets', 'ads_assets_platform_id_state', 'ready without an id', { platform_id: null }],
  ['ads_assets', 'ads_assets_platform_id_state', 'forgotten with its id', { state: 'none' }],
  ...['us', 'USA', '', 'US\n', 'unassigned'].map(
    (country): Case => [
      'ads_assets',
      'ads_assets_country_check',
      `the country ${JSON.stringify(country)}`,
      { country },
    ],
  ),

  ['ads_figures', 'ads_figures_level_check', 'an unknown level', { level: 'lead_form' }],
  ...lengths('ads_figures', 'external_id', 200),
  ['ads_figures', 'ads_figures_spend_min', 'a spend below 0', { spend_minor: -1 }],
  ['ads_figures', 'ads_figures_impressions_min', 'views below 0', { impressions: -1 }],
  ['ads_figures', 'ads_figures_clicks_min', 'clicks below 0', { clicks: -1 }],
  ['ads_figures', 'ads_figures_platform_leads_check', 'leads below 0', { platform_leads: -0.5 }],
  ['ads_figures', 'ads_figures_platform_leads_check', 'no number', { platform_leads: 'NaN' }],
  [
    'ads_figures',
    'ads_figures_platform_value_min',
    'a value below 0',
    { platform_value_minor: -1 },
  ],

  ['ads_reads', 'ads_reads_kind_check', 'an unknown kind', { kind: 'figures' }],
  ['ads_reads', 'ads_reads_cursor_check', 'a text', { cursor: '"next"' }],
  ['ads_reads', 'ads_reads_cursor_check', 'over 64 KiB', { cursor: big(KIB_64 + 1) }],
  ['ads_reads', 'ads_reads_failures_min', 'failures -1', { failures: -1 }],
  ...lengths('ads_reads', 'last_error', 200),
  ...lengths('ads_reads', 'report_id', 500),
];

// Every listed value, and every value at its limit.
const ID_200 = 'e'.repeat(200);
const GOOD: [Table, JsonObject][] = [
  ...KINDS.flatMap((kind) =>
    ['active', 'paused', 'removed'].map((status): [Table, JsonObject] => [
      'ads_objects',
      { kind, status },
    ]),
  ),
  // `noteConversion` (TADSS10a): a target for results that may be used.
  ['ads_objects', { kind: 'conversion', status: 'ready', data: { source: 'results' } }],
  ...['pending', 'approved', 'limited', 'rejected', 'unknown'].map(
    (review): [Table, JsonObject] => ['ads_objects', { review }],
  ),
  ...['plan', 'policy', 'staff', 'safety', 'platform', null].map(
    (paused_by): [Table, JsonObject] => ['ads_objects', { paused_by }],
  ),
  ['ads_objects', { daily_minor: 0, lifetime_minor: 0, end_day: DAY, plan_last_day: DAY }],
  ['ads_objects', { budget_since: DAY, budget_previous_max: 0 }],
  [
    'ads_objects',
    {
      external_id: ID_200,
      parent_id: newId(),
      marker: 'abcxyz234567',
      ours: true,
      plan_id: newId(),
      plan_key: 'k'.repeat(300),
      review_reasons: bigList(KIB_64),
      daily_minor: Number.MAX_SAFE_INTEGER,
      lifetime_minor: Number.MAX_SAFE_INTEGER,
      shared_budget_id: ID_200,
      budget_since: DAY,
      budget_previous_max: Number.MAX_SAFE_INTEGER,
      end_day_moved: true,
      edits: bigList(KIB_64),
      final_url: 'u'.repeat(8_192),
      content_hash: '0f'.repeat(32),
      data: big(KIB_64),
      seen_at: AT,
      changed_at: AT,
      unconfirmed_since: AT,
      budget_alarm_on: DAY,
    },
  ],

  ['ads_budget_days', { max_minor: 0 }],
  ['ads_budget_days', { max_minor: Number.MAX_SAFE_INTEGER }],

  ...['place', 'target', 'image', 'video', 'dataset', 'lead'].map((kind): [Table, JsonObject] => [
    'ads_assets',
    { kind },
  ]),
  // TADC's key (part A): free text, not only a hash.
  ['ads_assets', { kind: 'dataset', asset_key: 'results:x' }],
  ['ads_assets', { asset_key: ID_200, platform_id: ID_200, label: 'l'.repeat(500) }],
  ['ads_assets', { country: 'US' }],
  ['ads_assets', { state: 'running' }],
  ['ads_assets', { state: 'running', platform_id: null }],
  ['ads_assets', { state: 'none', platform_id: null }],

  ...['account', 'campaign', 'ad_group', 'ad', 'keyword'].map((level): [Table, JsonObject] => [
    'ads_figures',
    { level },
  ]),
  ['ads_figures', { spend_minor: 0, impressions: 0, clicks: 0, platform_leads: 0 }],
  ['ads_figures', { external_id: ID_200, platform_value_minor: 0 }],
  // Far beyond an integer.
  [
    'ads_figures',
    {
      spend_minor: 1e15,
      impressions: 1e15,
      clicks: 1e15,
      platform_leads: 9_999_999_999.9999,
      platform_value_minor: 1e15,
    },
  ],

  ...['structure', 'watch', 'daily', 'corrections', 'terms', 'country'].map(
    (kind): [Table, JsonObject] => ['ads_reads', { kind }],
  ),
  [
    'ads_reads',
    {
      cursor: big(KIB_64),
      day: DAY,
      wanted_until: DAY,
      lease_until: AT,
      complete_at: AT,
      // Tried without an end: far more often than a smallint can count.
      failures: 2_147_483_647,
      last_error: 'e'.repeat(200),
      report_id: 'r'.repeat(500),
    },
  ],
];

describe('the checks of the mirror, the assets, the figures and the readings', () => {
  it.each(BAD)('%s: %s refuses %s', async (table, constraint, _what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) =>
        put(c, table, rowOf(table, tenant, over)),
      );
      expect(got, id).toBe(constraint);
    }
  });

  it('no check of the catalog is without a case above', async () => {
    const tested = [...new Set(BAD.map(([, name]) => name))].sort();
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select o.conname::text as name from pg_constraint o
            where o.contype = 'c' and o.conrelid = any($1::text[]::regclass[])`,
          [TABLES.map((t) => `tenant.${t}`)],
        ),
      );
      expect(rows.map((r) => r.name).sort(), id).toEqual(tested);
    }
  });

  it('accept every listed value and every value at its limit', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const refused = await inTenant('client', target, tenant, async (c) => {
        const out: unknown[] = [];
        for (const [table, over] of GOOD) {
          const got = await put(c, table, rowOf(table, tenant, over));
          if (got !== 'accepted') out.push([table, Object.keys(over), got]);
        }
        return out;
      });
      expect(refused, id).toEqual([]);
    }
  });

  it('keep 10^15 clicks and a fraction of a lead exactly', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        await put(
          c,
          'ads_figures',
          rowOf('ads_figures', tenant, { clicks: 1e15, platform_leads: 0.3333 }),
        );
        return c.query(
          `select clicks::text as clicks, platform_leads::text as leads from ${tbl('ads_figures')}`,
        );
      });
      expect(rows, id).toEqual([{ clicks: '1000000000000000', leads: '0.3333' }]);
    }
  });

  it('refuse an update that leaves half of what belongs together', async () => {
    const tenant = newTenantId();
    const since = { budget_since: DAY, budget_previous_max: 100, end_day_moved: true };
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        await put(
          c,
          'ads_objects',
          rowOf('ads_objects', tenant, { ...since, kind: 'conversion', status: 'ready' }),
        );
        await put(c, 'ads_assets', rowOf('ads_assets', tenant));
        const out: string[] = [];
        for (const [table, set] of [
          ['ads_objects', 'budget_since = null'],
          ['ads_objects', 'budget_since = null, budget_previous_max = null'],
          ['ads_objects', `kind = 'campaign'`],
          ['ads_assets', `state = 'none'`],
          ['ads_objects', 'budget_since = null, budget_previous_max = null, end_day_moved = false'],
          ['ads_objects', `status = 'removed'`],
          ['ads_assets', `state = 'none', platform_id = null`],
        ] as const) {
          out.push(await tryIn(c, `update ${tbl(table)} set ${set}`));
        }
        return out;
      });
      expect(got, id).toEqual([
        'ads_objects_budget_since_together',
        'ads_objects_end_day_moved_since',
        'ads_objects_ready_kind',
        'ads_assets_platform_id_state',
        'accepted',
        'accepted',
        'accepted',
      ]);
    }
  });

  it('give the defaults, and none for what the writer must say', async () => {
    const tenant = newTenantId();
    // Forgotten, a stop would pass our own campaign by, and a day without a figure read as free.
    const REQUIRED: [Table, string[]][] = [
      ['ads_objects', ['account_id', 'kind', 'external_id', 'ours', 'status', 'first_seen_at']],
      ['ads_budget_days', ['max_minor']],
      ['ads_assets', ['state', 'found_at']],
      ['ads_figures', ['spend_minor', 'impressions', 'clicks', 'platform_leads', 'read_at']],
    ];
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        for (const [table, columns] of REQUIRED) {
          for (const column of columns) {
            const { [column]: _left, ...row } = rowOf(table, tenant);
            expect(await put(c, table, row), `${id}: ${table}.${column}`).toBe('23502');
          }
        }
        const out: Record<string, JsonObject> = {};
        for (const t of TABLES) {
          const given = rowOf(t, tenant);
          expect(await put(c, t, given), `${id}: ${t}`).toBe('accepted');
          const [row] = await c.query<{ row: JsonObject }>(
            `select to_jsonb(t) - $1::text[] as row from ${tbl(t)} t
              where created_at is not null and updated_at is not null`,
            [[...Object.keys(given), 'created_at', 'updated_at']],
          );
          // Only what the database filled in; every other column is null.
          out[t] = Object.fromEntries(
            Object.entries(row?.row ?? {}).filter(([, value]) => value !== null),
          );
        }
        return out;
      });
      expect(rows, id).toEqual({
        ads_assets: { label: '' },
        ads_budget_days: {},
        ads_figures: {},
        ads_objects: {
          review: 'unknown',
          review_reasons: [],
          end_day_moved: false,
          edits: [],
          data: {},
        },
        ads_reads: { failures: 0 },
      });
    }
  });
});

describe('the keys and indexes of the mirror, the assets, the figures and the readings', () => {
  it('one object of a platform is one row, per tenant, account and kind', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const row = (tenant: string, over: JsonObject = {}) =>
      rowOf('ads_objects', tenant, { account_id: account, external_id: '22~44', ...over });
    const account = newId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, a, async (c) => {
        const out: string[] = [];
        for (const over of [
          { marker: 'a'.repeat(12) },
          { status: 'removed' },
          { kind: 'ad' },
          { account_id: newId() },
          // A copy that a person made carries our marker, too.
          { external_id: '22~45', marker: 'a'.repeat(12) },
        ]) {
          out.push(await put(c, 'ads_objects', row(a, over)));
        }
        out.push(
          await tryIn(
            c,
            `update ${tbl('ads_objects')} set external_id = '22~44' where external_id = '22~45'`,
          ),
        );
        await c.query(`select set_config('app.tenant_id', $1, true)`, [b]);
        out.push(await put(c, 'ads_objects', row(b)));
        return out;
      });
      expect(got, id).toEqual([
        'accepted',
        'ads_objects_external_key',
        'accepted',
        'accepted',
        'accepted',
        'ads_objects_external_key',
        'accepted',
      ]);
    }
  });

  it('each table has its key, which starts with the tenant, its indexes and no foreign key', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query(
          `select c.relname::text as name,
                  (select json_object_agg(i.indexname,
                                          substring(i.indexdef from 'USING btree (.*)$'))
                     from pg_indexes i
                    where i.schemaname = 'tenant' and i.tablename = c.relname) as indexes,
                  (select count(*)::int from pg_constraint o
                    where o.contype = 'f' and (o.conrelid = c.oid or o.confrelid = c.oid)) as fks
             from pg_class c where c.oid = any($1::text[]::regclass[]) order by c.relname`,
          [TABLES.map((t) => `tenant.${t}`)],
        ),
      );
      const indexes: Record<Table, Record<string, string>> = {
        ads_assets: { ads_assets_pkey: '(tenant_id, account_id, kind, asset_key)' },
        ads_budget_days: { ads_budget_days_pkey: '(tenant_id, object_id, day)' },
        ads_figures: {
          ads_figures_pkey: '(tenant_id, account_id, day, level, external_id)',
          ads_figures_day_idx: '(tenant_id, day)',
        },
        ads_objects: {
          ads_objects_pkey: '(tenant_id, id)',
          ads_objects_external_key: '(tenant_id, account_id, kind, external_id)',
          ads_objects_parent_idx: '(tenant_id, account_id, parent_id)',
          ads_objects_marker_idx: '(tenant_id, account_id, marker)',
        },
        ads_reads: { ads_reads_pkey: '(tenant_id, account_id, kind)' },
      };
      expect(rows, id).toEqual(TABLES.map((t) => ({ name: t, indexes: indexes[t], fks: 0 })));
    }
  });
});

describe('isolation and privileges of the mirror, the assets, the figures and the readings', () => {
  // The rights of both roles, as the brief of TADSS04 names them.
  const ALL = 'DELETE,INSERT,SELECT,UPDATE';
  const NO_DELETE = 'INSERT,SELECT,UPDATE';
  const HELD: Record<string, Record<Table, string>> = {
    client: {
      ads_assets: NO_DELETE,
      ads_budget_days: NO_DELETE,
      ads_figures: ALL,
      ads_objects: NO_DELETE,
      ads_reads: ALL,
    },
    admin: {
      ads_assets: NO_DELETE,
      ads_budget_days: NO_DELETE,
      ads_figures: NO_DELETE,
      ads_objects: NO_DELETE,
      ads_reads: NO_DELETE,
    },
  };
  /** `n` when the role may delete from the table, else the refusal. */
  const ifDelete = (role: DbRole, t: Table, n: number): number | string =>
    HELD[role]?.[t] === ALL ? n : DENIED;
  const counted = (dml: string) =>
    `with x as (${dml} returning 1) select count(*)::int as n from x`;

  it.each(ROLES)('erp_%s holds exactly the rights named for it, and no other', async (role) => {
    for (const { id, target } of tenantDatabases()) {
      const held = await withConn('migrator', target, (c) =>
        c.query<{ name: string; held: string }>(
          `select t as name, string_agg(v, ',' order by v) as held
             from unnest($1::text[]) t,
                  unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                               'TRIGGER']) v
            where has_table_privilege($2, 'tenant.' || t, v) group by t order by t`,
          [[...TABLES], `erp_${role}`],
        ),
      );
      expect(Object.fromEntries(held.map((r) => [r.name, r.held])), id).toEqual(HELD[role]);
    }
  });

  it.each(ROLES)('erp_%s: a row of its own, updated and deleted', async (role) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant(role, target, tenant, async (c) => {
        const out: Record<string, (number | string)[]> = {};
        for (const t of TABLES) {
          expect(await put(c, t, rowOf(t, tenant)), `${id}: ${t}`).toBe('accepted');
          out[t] = [
            await countOrCode(c, counted(`update ${tbl(t)} set updated_at = now()`)),
            await countOrCode(c, counted(`delete from ${tbl(t)}`)),
            await countOrCode(c, `truncate ${tbl(t)}`),
          ];
        }
        return out;
      });
      expect(got, id).toEqual(
        Object.fromEntries(TABLES.map((t) => [t, [1, ifDelete(role, t, 1), DENIED]])),
      );
    }
  });

  it.each(ROLES)('erp_%s: tenant B sees and changes nothing of tenant A', async (role) => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant(role, target, a, async (c) => {
        const rows = TABLES.map((t) => [t, rowOf(t, a)] as const);
        for (const [t, row] of rows) expect(await put(c, t, row), `${id}: ${t}`).toBe('accepted');
        const as = (tenant: string) =>
          c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
        const each = async (text: (t: Table) => string, params: readonly unknown[] = []) => {
          const out: (number | string)[] = [];
          for (const t of TABLES) out.push(await countOrCode(c, text(t), params));
          return out;
        };
        const reach = async () => ({
          read: await each((t) => `select count(*)::int as n from ${tbl(t)}`),
          update: await each((t) => counted(`update ${tbl(t)} set updated_at = updated_at`)),
        });
        const del = () => each((t) => counted(`delete from ${tbl(t)}`));
        await as(b);
        const foreign = { ...(await reach()), delete: await del() };
        const planted: string[] = [];
        for (const [t] of rows) planted.push(await put(c, t, rowOf(t, a)));
        // An upsert on the very key of A's row, as the readings write.
        const taken: string[] = [];
        for (const [t, row] of rows) {
          const { text, params } = insertSql(t, row);
          const upsert = `${text} on conflict on constraint ${t}_pkey do update set updated_at = now()`;
          taken.push(await tryIn(c, upsert, params));
        }
        await as('');
        const none = { ...(await reach()), delete: await del() };
        await as(a);
        const own = await reach();
        const moved = await each((t) => counted(`update ${tbl(t)} set tenant_id = $1::uuid`), [b]);
        return { foreign, planted, taken, none, own, moved };
      });
      const reached = (n: number) => ({ read: TABLES.map(() => n), update: TABLES.map(() => n) });
      const nothing = { ...reached(0), delete: TABLES.map((t) => ifDelete(role, t, 0)) };
      const denied = TABLES.map(() => DENIED);
      expect(got, id).toEqual({
        foreign: nothing,
        planted: denied,
        taken: denied,
        none: nothing,
        own: reached(1),
        moved: denied,
      });
    }
  });

  it('row security is on and forced, with the one policy of protect', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query(
          `select c.relrowsecurity as "on", c.relforcerowsecurity as forced,
                  (select string_agg(p.polname::text, ',') from pg_policy p
                    where p.polrelid = c.oid) as policies
             from pg_class c where c.oid = any($1::text[]::regclass[])`,
          [TABLES.map((t) => `tenant.${t}`)],
        ),
      );
      expect(rows, id).toEqual(
        TABLES.map(() => ({ on: true, forced: true, policies: 'tenant_isolation' })),
      );
    }
  });
});
