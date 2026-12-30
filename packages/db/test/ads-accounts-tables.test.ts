// The four advertising tables of TADSS03a (migrations 4110 and 4111, columns of 4116, docs/design/part-41.md
// section 7, Q41.1111 to Q41.1113): `ads_settings`, `ads_accounts`, `ads_limits` and `ads_months`,
// written as the app roles inside a tenant context. Every check of the catalog refuses its wrong
// value and accepts the values at its limits; the two unique indexes hold per tenant and only for
// open accounts; tenant B sees and changes nothing of tenant A; neither app role may delete a row.
import { describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant, tbl } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const TABLES = ['ads_settings', 'ads_accounts', 'ads_limits', 'ads_months'] as const;
type Table = (typeof TABLES)[number];
const ROLES: DbRole[] = ['client', 'admin'];
const PLATFORMS = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon'];
const AT = '2030-01-01T00:00:00Z';

/** The factory's valid row of `table` for `tenant`, with `over` set on it. */
const rowOf = (table: Table, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};
const managed = (over: JsonObject = {}): JsonObject => ({
  origin: 'managed',
  connection_id: null,
  ...over,
});
const closed = (over: JsonObject = {}): JsonObject => ({
  status: 'closed',
  closed_at: AT,
  ...over,
});

/** 'accepted', or the name of the constraint or index that refused the row (else the SQLSTATE). */
async function put(c: SqlRunner, table: Table, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, row);
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    // postgres.js names the constraint of a refused row in `constraint_name`.
    const { constraint_name, code } = e as { constraint_name?: string; code?: string };
    return constraint_name ?? String(code);
  }
}

// `{"text": "..."}` is 12 bytes and `["..."]` 4 bytes besides the text.
const LIMIT = 65_536;
/** The size of the marks of our app that 4116 adds. */
const MARK_LIMIT = 2_048;
const owed = (bytes: number): JsonObject => ({
  what: 'stop',
  text: 'x'.repeat(bytes - '{"what": "stop", "text": ""}'.length),
});
const TERMS = { terms_version: '2.1500', terms_by: newId(), terms_at: AT };
const big = (bytes: number): JsonObject => ({ text: 'x'.repeat(bytes - 12) });
const bigList = (bytes: number): string[] => ['x'.repeat(bytes - 4)];

// [table, constraint, what is wrong, the wrong values]
type Case = [Table, string, string, JsonObject];
const BAD: Case[] = [
  ['ads_settings', 'ads_settings_state_check', 'an unknown state', { state: 'paused' }],
  ['ads_settings', 'ads_settings_only_platform_check', 'a platform', { only_platform: 'bing' }],
  ['ads_settings', 'ads_settings_terms_together', 'a version alone', { terms_version: '1.1500' }],
  [
    'ads_settings',
    'ads_settings_terms_together',
    'terms without who',
    { terms_version: '1.1500', terms_at: AT },
  ],
  [
    'ads_settings',
    'ads_settings_terms_version_length',
    'an empty version',
    { terms_version: '', terms_by: newId(), terms_at: AT },
  ],
  ['ads_settings', 'ads_settings_mode_check', 'an unknown mode', { mode: 'auto' }],
  ['ads_settings', 'ads_settings_budget_together', 'no currency', { budget_minor: 1 }],
  ['ads_settings', 'ads_settings_budget_together', 'no amount', { budget_currency: 'EUR' }],
  [
    'ads_settings',
    'ads_settings_budget_min',
    'a budget below 0',
    { budget_minor: -1, budget_currency: 'EUR' },
  ],
  [
    'ads_settings',
    'ads_settings_budget_currency_check',
    'a currency in lower case',
    { budget_minor: 1, budget_currency: 'eur' },
  ],
  ['ads_settings', 'ads_settings_ceiling_together', 'no currency', { ceiling_minor: 1 }],
  ['ads_settings', 'ads_settings_ceiling_together', 'no amount', { ceiling_currency: 'EUR' }],
  [
    'ads_settings',
    'ads_settings_ceiling_min',
    'a ceiling below 0',
    { ceiling_minor: -1, ceiling_currency: 'EUR' },
  ],
  [
    'ads_settings',
    'ads_settings_ceiling_currency_check',
    'a currency of four letters',
    { ceiling_minor: 1, ceiling_currency: 'EURO' },
  ],
  [
    'ads_settings',
    'ads_settings_stop_reason_length',
    '501 characters',
    { stop_reason: 'r'.repeat(501) },
  ],
  ['ads_settings', 'ads_settings_domains_check', 'an object', { domains: {} }],
  ['ads_settings', 'ads_settings_domains_check', 'over 64 KiB', { domains: bigList(LIMIT + 1) }],
  ['ads_settings', 'ads_settings_bindings_check', 'a list', { bindings: [] }],
  ['ads_settings', 'ads_settings_bindings_check', 'over 64 KiB', { bindings: big(LIMIT + 1) }],
  ['ads_settings', 'ads_settings_version_min', 'version 0', { version: 0 }],
  ...(
    [
      ['a list', ['stop']],
      ['a text', 'stop'],
      ['no what', { budgetMinor: 100 }],
      ['a what of null', { what: null }],
      ['an unknown what', { what: 'raise' }],
      ['over 2 KiB', owed(MARK_LIMIT + 1)],
    ] as const
  ).map(
    ([what, port_owed]): Case => [
      'ads_settings',
      'ads_settings_port_owed_check',
      `${what} as what is owed`,
      { port_owed } as JsonObject,
    ],
  ),
  [
    'ads_settings',
    'ads_settings_country_fees_terms',
    'country fees without a version of the terms',
    { country_fees_at: AT },
  ],
  [
    'ads_settings',
    'ads_settings_percent_country_fees',
    'our percentage on all without the country fees',
    { ...TERMS, percent_on_all_at: AT },
  ],

  ['ads_accounts', 'ads_accounts_origin_check', 'an unknown origin', { origin: 'bought' }],
  [
    'ads_accounts',
    'ads_accounts_connection_check',
    'a managed one with a connection',
    { origin: 'managed' },
  ],
  [
    'ads_accounts',
    'ads_accounts_connection_check',
    'a closed managed one with a connection',
    closed({ origin: 'managed' }),
  ],
  [
    'ads_accounts',
    'ads_accounts_connection_check',
    'an open connected one without',
    { connection_id: null },
  ],
  [
    'ads_accounts',
    'ads_accounts_connection_check',
    'a connected one in lost_access without',
    { connection_id: null, status: 'lost_access' },
  ],
  ['ads_accounts', 'ads_accounts_platform_check', 'an unknown platform', { platform: 'Google' }],
  ['ads_accounts', 'ads_accounts_external_id_length', 'an empty id', { external_id: '' }],
  [
    'ads_accounts',
    'ads_accounts_external_id_length',
    '201 characters',
    { external_id: 'e'.repeat(201) },
  ],
  [
    'ads_accounts',
    'ads_accounts_parent_external_id_length',
    '201 characters',
    { parent_external_id: 'e'.repeat(201) },
  ],
  [
    'ads_accounts',
    'ads_accounts_identity_id_length',
    '201 characters',
    { identity_id: 'e'.repeat(201) },
  ],
  ['ads_accounts', 'ads_accounts_name_length', '201 characters', { name: 'n'.repeat(201) }],
  ['ads_accounts', 'ads_accounts_currency_check', 'two letters', { currency: 'EU' }],
  ['ads_accounts', 'ads_accounts_time_zone_length', 'an empty zone', { time_zone: '' }],
  ['ads_accounts', 'ads_accounts_time_zone_length', '65 characters', { time_zone: 'z'.repeat(65) }],
  ['ads_accounts', 'ads_accounts_status_check', 'an unknown status', { status: 'paused' }],
  ['ads_accounts', 'ads_accounts_closed_at_check', 'closed without a time', { status: 'closed' }],
  ['ads_accounts', 'ads_accounts_closed_at_check', 'a time while active', { closed_at: AT }],
  ['ads_accounts', 'ads_accounts_mode_check', 'an unknown mode', { mode: 'off' }],
  ['ads_accounts', 'ads_accounts_needs_pattern', 'a sentence', { needs: 'Sign in again' }],
  ['ads_accounts', 'ads_accounts_needs_pattern', '61 characters', { needs: 'n'.repeat(61) }],
  [
    'ads_accounts',
    'ads_accounts_needs_who_check',
    'an unknown person',
    { needs: 'sign_in', needs_who: 'owner' },
  ],
  [
    'ads_accounts',
    'ads_accounts_needs_from_length',
    'an empty operation',
    { needs: 'sign_in', needs_from: '' },
  ],
  [
    'ads_accounts',
    'ads_accounts_needs_from_length',
    '61 characters',
    { needs: 'sign_in', needs_from: 'f'.repeat(61) },
  ],
  ['ads_accounts', 'ads_accounts_needs_together', 'who without a need', { needs_who: 'staff' }],
  [
    'ads_accounts',
    'ads_accounts_needs_together',
    'an operation without a need',
    { needs_from: 'getAccount' },
  ],
  ['ads_accounts', 'ads_accounts_stop_cause_pattern', 'a digit first', { stop_cause: '1limit' }],
  ['ads_accounts', 'ads_accounts_resume_plan_size', 'over 64 KiB', { resume_plan: big(LIMIT + 1) }],
  ['ads_accounts', 'ads_accounts_cap_min', 'a cap below 0', { cap_minor: -1 }],
  ['ads_accounts', 'ads_accounts_spent_archived_min', 'below 0', { spent_archived_minor: -1 }],
  ...(
    [
      ['a list', []],
      ['a number', 1],
      ['over 2 KiB', big(MARK_LIMIT + 1)],
    ] as const
  ).map(
    ([what, cap_reading]): Case => [
      'ads_accounts',
      'ads_accounts_cap_reading_check',
      `${what} as a reading`,
      { cap_reading } as unknown as JsonObject,
    ],
  ),

  ['ads_limits', 'ads_limits_amount_min', 'an amount below 0', { amount_minor: -1 }],
  ['ads_limits', 'ads_limits_currency_check', 'a currency in lower case', { currency: 'eur' }],
  ['ads_limits', 'ads_limits_set_by_check', 'an unknown setter', { set_by: 'system' }],
  ['ads_limits', 'ads_limits_peak_together', 'a month alone', { peak_month: '2030-01' }],
  ['ads_limits', 'ads_limits_peak_together', 'an amount alone', { peak_minor: 1 }],
  [
    'ads_limits',
    'ads_limits_peak_month_check',
    'month 13',
    { peak_month: '2030-13', peak_minor: 1 },
  ],
  ['ads_limits', 'ads_limits_peak_min', 'below 0', { peak_month: '2030-01', peak_minor: -1 }],
  ['ads_limits', 'ads_limits_base_min', 'below 0', { base_minor: -1 }],
  ['ads_limits', 'ads_limits_split_budget_only', "an account's row", { split_minor: 1 }],

  ['ads_months', 'ads_months_month_check', 'month 00', { month: '2030-00' }],
  ['ads_months', 'ads_months_month_check', 'a day', { month: '2030-01-01' }],
  ['ads_months', 'ads_months_month_check', 'a line end behind it', { month: '2030-01\n' }],
  ['ads_months', 'ads_months_currency_check', 'a digit', { currency: 'EU1' }],
  ['ads_months', 'ads_months_rates_check', 'a list', { rates: [] }],
  ['ads_months', 'ads_months_rates_check', 'over 64 KiB', { rates: big(LIMIT + 1) }],
];

/** The row of the tenant's budget. */
const budgetRow = (tenant: string, over: JsonObject = {}) =>
  rowOf('ads_limits', tenant, { scope_id: tenant, ...over });

describe('the checks of the advertising tables', () => {
  it.each(BAD)('%s: %s refuses %s', async (table, constraint, _what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) =>
        put(c, table, rowOf(table, tenant, over)),
      );
      expect(got, id).toBe(constraint);
    }
  });

  it('ads_limits: ads_limits_split_min refuses a total below 0 on the row of the budget', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) =>
        put(c, 'ads_limits', budgetRow(tenant, { split_minor: -1 })),
      );
      expect(got, id).toBe('ads_limits_split_min');
    }
  });

  it('no check of the catalog is without a case above', async () => {
    const tested = [...new Set([...BAD.map(([, name]) => name), 'ads_limits_split_min'])].sort();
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
    const settings: JsonObject[] = [
      ...['off', 'starting', 'on', 'stopping'].map((state) => ({ state })),
      ...PLATFORMS.map((only_platform) => ({ only_platform })),
      ...['automatic', 'approve', 'suggest'].map((mode) => ({ mode })),
      { terms_version: 'v'.repeat(60), terms_by: newId(), terms_at: AT },
      { budget_minor: 0, budget_currency: 'EUR', ceiling_minor: 0, ceiling_currency: 'USD' },
      ...['lower', 'stop'].map((what) => ({ port_owed: { what } })),
      { port_owed: owed(MARK_LIMIT) },
      { ...TERMS, country_fees_at: AT },
      { ...TERMS, country_fees_at: AT, percent_on_all_at: AT },
      { stop_reason: 'r'.repeat(500), domains: bigList(LIMIT), bindings: big(LIMIT) },
    ];
    const accounts: JsonObject[] = [
      ...PLATFORMS.map((platform) => ({ platform })),
      ...['active', 'requested', 'lost_access'].map((status) => ({ status })),
      ...['automatic', 'approve', 'suggest', null].map((mode) => ({ mode })),
      ...['tenant', 'staff'].map((needs_who) => ({
        needs: 'n'.repeat(60),
        needs_who,
        needs_from: 'f'.repeat(60),
      })),
      { needs: 'sign_in' },
      closed(),
      closed({ connection_id: null }),
      closed(managed()),
      managed({ status: 'requested', external_id: null }),
      {
        external_id: 'e'.repeat(200),
        parent_external_id: 'p'.repeat(200),
        identity_id: 'i'.repeat(200),
        name: 'n'.repeat(200),
        time_zone: 'z'.repeat(64),
        stop_cause: 's'.repeat(60),
        resume_plan: big(LIMIT),
        cap_minor: 0,
        cap_reading: big(MARK_LIMIT),
        // The largest whole number the code can hold.
        spent_archived_minor: Number.MAX_SAFE_INTEGER,
      },
    ];
    const limits: JsonObject[] = [
      ...['tenant', 'planner', 'staff'].map((set_by) => ({ set_by, amount_minor: 0 })),
      { peak_month: '2030-12', peak_minor: 0 },
      { base_minor: 0 },
      { scope_id: tenant, split_minor: 0, base_minor: 0 },
    ];
    const months: JsonObject[] = [{ month: '2030-01' }, { month: '2030-12', rates: big(LIMIT) }];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: string[] = [];
        for (const over of settings) {
          // One row per tenant: each case in a savepoint of its own.
          await c.query('savepoint one');
          out.push(await put(c, 'ads_settings', rowOf('ads_settings', tenant, over)));
          await c.query('rollback to savepoint one');
        }
        for (const [table, list] of [
          ['ads_accounts', accounts],
          ['ads_limits', limits],
          ['ads_months', months],
        ] as const) {
          for (const over of list) out.push(await put(c, table, rowOf(table, tenant, over)));
        }
        return out;
      });
      expect(got, id).toEqual(got.map(() => 'accepted'));
      expect(got.length, id).toBe(
        settings.length + accounts.length + limits.length + months.length,
      );
    }
  });

  it('give the defaults: advertising is off, an account not usable, no limit known', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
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
        ads_settings: {
          state: 'off',
          mode: 'automatic',
          stopped_by_staff: false,
          domains: [],
          bindings: {},
          version: 1,
        },
        ads_accounts: {
          name: '',
          usable: false,
          paused_until_fixed: false,
          spent_archived_minor: 0,
        },
        ads_limits: {},
        ads_months: { rates: {} },
      });
    }
  });
});

describe('the keys and unique indexes of the advertising tables', () => {
  // [what, first row, second row, answer to the second]
  const EXTERNAL = 'ads_accounts_external_idx';
  const MANAGED = 'ads_accounts_managed_idx';
  const PAIRS: [string, JsonObject, JsonObject, string][] = [
    ['two open managed accounts of a platform', managed(), managed(), MANAGED],
    [
      'a second request beside a first',
      managed({ status: 'requested', external_id: null }),
      managed({ status: 'requested', external_id: null }),
      MANAGED,
    ],
    [
      'a managed account beside one in lost_access',
      managed({ status: 'lost_access' }),
      managed(),
      MANAGED,
    ],
    ['a managed account after a closed one', closed(managed()), managed(), 'accepted'],
    ['managed accounts of two platforms', managed(), managed({ platform: 'meta' }), 'accepted'],
    ['a managed and a connected account', managed(), {}, 'accepted'],
    ['two connected accounts of a platform', {}, {}, 'accepted'],
    ['one account connected twice', { external_id: 'a-1' }, { external_id: 'a-1' }, EXTERNAL],
    [
      'one account managed and connected',
      managed({ external_id: 'a-1' }),
      { external_id: 'a-1' },
      EXTERNAL,
    ],
    [
      'an account connected again after its closing',
      closed({ external_id: 'a-1' }),
      { external_id: 'a-1' },
      'accepted',
    ],
    [
      'the same id at two platforms',
      { external_id: 'a-1' },
      { external_id: 'a-1', platform: 'tiktok' },
      'accepted',
    ],
  ];
  it.each(PAIRS)('%s', async (_what, first, second, answer) => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, a, async (c) => {
        const out = [
          await put(c, 'ads_accounts', rowOf('ads_accounts', a, first)),
          await put(c, 'ads_accounts', rowOf('ads_accounts', a, second)),
        ];
        // Another tenant is never in the way.
        await c.query(`select set_config('app.tenant_id', $1, true)`, [b]);
        out.push(await put(c, 'ads_accounts', rowOf('ads_accounts', b, second)));
        return out;
      });
      expect(got, id).toEqual(['accepted', answer, 'accepted']);
    }
  });

  it('each table has its key, which starts with the tenant, and no foreign key', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query(
          `select c.relname::text as name,
                  (select pg_get_constraintdef(o.oid) from pg_constraint o
                    where o.conrelid = c.oid and o.contype = 'p') as key,
                  (select count(*)::int from pg_constraint o
                    where o.contype = 'f' and (o.conrelid = c.oid or o.confrelid = c.oid)) as fks
             from pg_class c where c.oid = any($1::text[]::regclass[]) order by c.relname`,
          [TABLES.map((t) => `tenant.${t}`)],
        ),
      );
      expect(rows, id).toEqual([
        { name: 'ads_accounts', key: 'PRIMARY KEY (tenant_id, id)', fks: 0 },
        { name: 'ads_limits', key: 'PRIMARY KEY (tenant_id, scope_id)', fks: 0 },
        { name: 'ads_months', key: 'PRIMARY KEY (tenant_id, month)', fks: 0 },
        { name: 'ads_settings', key: 'PRIMARY KEY (tenant_id)', fks: 0 },
      ]);
    }
  });
});

describe('isolation and privileges of the advertising tables', () => {
  it.each(ROLES)('erp_%s: tenant B sees and changes nothing of tenant A', async (role) => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant(role, target, a, async (c) => {
        for (const t of TABLES) {
          expect(await put(c, t, rowOf(t, a)), `${id}: ${t}`).toBe('accepted');
        }
        const as = (tenant: string) =>
          c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
        const reach = async () => {
          const out: (number | string)[][] = [];
          for (const t of TABLES) {
            out.push([
              await countOrCode(c, `select count(*)::int as n from ${tbl(t)}`),
              await countOrCode(
                c,
                `with u as (update ${tbl(t)} set updated_at = updated_at returning 1)
                 select count(*)::int as n from u`,
              ),
            ]);
          }
          return out;
        };
        await as(b);
        const foreign = await reach();
        const planted: string[] = [];
        for (const t of TABLES) {
          planted.push(
            await put(c, t, rowOf(t, a, t === 'ads_months' ? { month: '2030-02' } : {})),
          );
        }
        await as('');
        const none = await reach();
        await as(a);
        const own = await reach();
        const moved: (number | string)[] = [];
        for (const t of TABLES) {
          moved.push(
            await countOrCode(
              c,
              `with u as (update ${tbl(t)} set tenant_id = $1::uuid returning 1)
               select count(*)::int as n from u`,
              [b],
            ),
          );
        }
        return { foreign, planted, none, own, moved };
      });
      expect(got, id).toEqual({
        foreign: TABLES.map(() => [0, 0]),
        planted: TABLES.map(() => DENIED),
        none: TABLES.map(() => [0, 0]),
        own: TABLES.map(() => [1, 1]),
        moved: TABLES.map(() => DENIED),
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

  it.each(ROLES)('erp_%s reads, adds and changes rows, and deletes none', async (role) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const held = await withConn('migrator', target, (c) =>
        c.query(
          `select t as name, string_agg(v, ',' order by v) as held
             from unnest($1::text[]) t,
                  unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES',
                               'TRIGGER']) v
            where has_table_privilege($2, 'tenant.' || t, v) group by t order by t`,
          [[...TABLES], `erp_${role}`],
        ),
      );
      expect(held, id).toEqual(
        [...TABLES].sort().map((name) => ({ name, held: 'INSERT,SELECT,UPDATE' })),
      );
      const deleted = await inTenant(role, target, tenant, async (c) => {
        const out: (number | string)[] = [];
        for (const t of TABLES) {
          out.push(
            await countOrCode(
              c,
              `with d as (delete from ${tbl(t)} returning 1) select count(*)::int as n from d`,
            ),
          );
        }
        return out;
      });
      expect(deleted, id).toEqual(TABLES.map(() => DENIED));
    }
  });
});
