// The tables of managed advertising accounts (TADMS03, autobuild/specs/TADM/SPEC.md Q41.1201,
// migration 4120), written as erp_client inside a tenant context: each check refuses its bad row
// and no check is without one; without a Page nothing of a Page stands but the instant it went; one
// open deposit for each account, also from two connections at once; one row for each transaction of
// TikTok's list; no foreign key; closed to other tenants; no delete of a deposit.
import { describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const T = '2027-03-01T04:00:00Z';
const LATER = '2027-03-01T05:00:00Z';
const TABLES = ['ads_account_requests', 'ads_advertisers', 'ads_balances', 'ads_deposits'] as const;
type Table = (typeof TABLES)[number];
const [REQUESTS, ADVERTISERS, BALANCES, DEPOSITS] = TABLES;

/** Where the cases start: a deposit not sent yet, a balance never read (the factory's are over). */
const START: Partial<Record<Table, JsonObject>> = {
  ads_balances: { balance_minor: null, balance_read_at: null },
  ads_deposits: { state: 'ready', failed_how: null, ended_at: null },
};
/** The factory's valid row of `table` for `tenant`, from `START`, with `over` set on it. */
const rowOf = (table: Table, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...START[table], ...over };
};
/** 'ok', the name of the constraint that refused the statement, or the SQLSTATE without one. */
async function tried(c: SqlRunner, text: string, params: readonly unknown[] = []) {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'ok';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    const { constraint_name, code } = e as { constraint_name?: string; code?: string };
    return String(constraint_name ?? code ?? e);
  }
}
const put = (c: SqlRunner, table: Table, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return tried(c, text, params);
};
/** What each row answers when it is written alone, all in one transaction that is rolled back. */
const answers = (target: DbTarget, table: Table, rows: readonly JsonObject[]) => {
  const tenant = newTenantId();
  return inTenant('client', target, tenant, async (c) => {
    const out: string[] = [];
    for (const over of rows) {
      await c.query('savepoint alone');
      out.push(await put(c, table, rowOf(table, tenant, over)));
      await c.query('rollback to savepoint alone');
    }
    return out;
  });
};
/** Runs `fn` with a tenant whose committed rows are removed afterwards. */
async function withTenant(target: DbTarget, fn: (tenant: string) => Promise<void>) {
  const tenant = newTenantId();
  try {
    await fn(tenant);
  } finally {
    const purge = async (c: SqlRunner) => {
      await c.query('select tenant_fn.purge_tenant($1::uuid)', [tenant]);
    };
    await inTenant('migrator', target, tenant, purge, true);
  }
}

const big = { text: 'x'.repeat(16_384 - 11) };
/** `{"text": "..."}` is 12 bytes besides the text: 16,384 bytes in all is the limit. */
const full = { text: 'x'.repeat(16_384 - 12) };
const SENT = { request_id: '123456789', sent_at: T, balance_minor: 0 };
/** Done and sent by us; an entry of the list that is none of ours; what staff wrote off. */
const DONE = { ...SENT, state: 'done', ended_at: T };
const OUTSIDE = { cause: 'outside', state: 'done', sent_at: T, ended_at: T, transaction_id: '1' };
/** Done, with the amounts of its entry: 59.50 went, of which 50.00 arrived. */
const FOUND = { ...DONE, transaction_id: '7', moved_minor: 5950 };
const LOSS = { cause: 'loss', state: 'done', ended_at: T };
const FAILED = { state: 'failed', ended_at: T, failed_how: 'answer' };
const PAGE = { identity_id: '1001' };
const READING = { day: '2027-03-01', askedAt: '2027-03-01T04:00:00.000Z', balanceMinor: -5 };
/** `n` readings in the longest form the code writes. */
const readings = (n: number) => Array(n).fill({ ...READING, balanceMinor: -9007199254740991 });
/** An array whose text has this many bytes. */
const readingsOf = (bytes: number) => [
  { ...READING, x: 'x'.repeat(bytes - JSON.stringify([{ ...READING, x: '' }]).length - 7) },
];

type Case = [constraint: string, over: JsonObject];
const BAD: Record<Table, Case[]> = {
  ads_advertisers: [
    ...(
      [
        ['legal_name', 200],
        ['street', 200],
        ['city', 120],
        ['region', 120],
        ['postal_code', 20],
        ['phone', 40],
        ['website_url', 2048],
        ['time_zone', 64],
        ['trade', 60],
        ['trade_allowed', 60],
      ] as const
    ).flatMap(([column, most]): Case[] => [
      [`ads_advertisers_${column}_length`, { [column]: '' }],
      [`ads_advertisers_${column}_length`, { [column]: 'x'.repeat(most + 1) }],
    ]),
    ['ads_advertisers_country_check', { country: 'nl' }],
    ['ads_advertisers_country_check', { country: 'NLD' }],
    ['ads_advertisers_sources_check', { sources: ['tenant'] }],
    ['ads_advertisers_sources_check', { sources: { ['x'.repeat(16_384)]: 'tenant' } }],
    ['ads_advertisers_sources_known', { sources: { city: 'guess' } }],
    ['ads_advertisers_sources_known', { sources: { city: 'tenant', trade: ['staff'] } }],
    ['ads_advertisers_sources_known', { sources: { city: null } }],
    ['ads_advertisers_version_min', { version: 0 }],
  ],
  ads_account_requests: [
    ['platform_check', { platform: 'x' }],
    ['platform_check', { platform: 'Google' }],
    ['round_min', { round: 0 }],
    ['marker_pattern', { marker: 'abcdefgh234' }],
    ['marker_pattern', { marker: 'abcdefgh23456' }],
    ['marker_pattern', { marker: 'abcdefgh2341' }],
    ['marker_pattern', { marker: 'Abcdefgh2345' }],
    ['state_check', { state: 'closed' }],
    ['reason_waiting', { state: 'waiting' }],
    ...['ready', 'sending', 'unknown', 'made', 'open', 'refused', 'leaving', 'left'].map(
      (state): Case => [
        'reason_waiting',
        { state, reason: 'slot', reason_since: T, sent_at: T, external_id: '1' },
      ],
    ),
    ...['Slot', '1slot', '', 'no-slot', `s${'x'.repeat(40)}`].map(
      (reason): Case => ['reason_pattern', { state: 'waiting', reason, reason_since: T }],
    ),
    ['reason_dated', { state: 'waiting', reason: 'slot' }],
    ['wanted_by_check', { wanted_by: 'staff' }],
    ['sent_check', { state: 'sending' }],
    ['sent_check', { state: 'unknown' }],
    ['made_check', { state: 'made' }],
    ['made_check', { state: 'open' }],
    ['counts_min', { attempt: -1 }],
    ['counts_min', { missing_reads: -1 }],
    ['counts_min', { paused_seconds: -1 }],
    ...['advertiser', 'error', 'identity_wanted'].flatMap((column): Case[] => [
      [`${column}_check`, { [column]: ['a'] }],
      [`${column}_check`, { [column]: 'a' }],
      [`${column}_check`, { [column]: big }],
    ]),
    ['external_id_length', { external_id: '' }],
    ['external_id_length', { external_id: '1'.repeat(101) }],
    ['parent_id_length', { parent_external_id: '' }],
    ['parent_id_length', { parent_external_id: '1'.repeat(101) }],
    ['made_how_check', { made_how: 'machine' }],
    ['identity_id_length', { identity_id: '' }],
    ['identity_id_length', { identity_id: '1'.repeat(101) }],
    ['identity_state_check', { ...PAGE, identity_state: 'pending' }],
    ['identity_proof_check', { ...PAGE, identity_proof: 'tenant' }],
    // Each column of the Page that still stands when the Page is gone.
    ['identity_absent', { identity_state: 'asked' }],
    ['identity_absent', { identity_state: 'granted' }],
    ['identity_absent', { identity_proof: 'signed_in' }],
    ['identity_absent', { identity_proof: 'staff' }],
    ['identity_absent', { identity_signed_by: newId() }],
    ['identity_absent', { identity_signed_from: T, identity_signed_at: T }],
    ...[
      'proved_from',
      'staff_at',
      'missing_at',
      'none_at',
      'asked_at',
      'lease_until',
      'looked_at',
    ].map((column): Case => ['identity_absent', { [`identity_${column}`]: T }]),
    ['identity_signed_check', { ...PAGE, identity_signed_from: T }],
    ['identity_signed_check', { ...PAGE, identity_signed_at: T }],
    ['identity_signed_check', { ...PAGE, identity_signed_from: LATER, identity_signed_at: T }],
    ...['infinity', '-infinity'].flatMap((at): Case[] => [
      ['looks_finite', { look_asked_at: at }],
      ['looks_finite', { ...PAGE, identity_looked_at: at }],
      ['looks_finite', { ...PAGE, look_asked_at: T, identity_looked_at: at }],
    ]),
  ].map(([name, over]) => [`ads_account_requests_${String(name)}`, over as JsonObject]),
  ads_balances: [
    ['ads_balances_balance_dated', { balance_minor: 1 }],
    ['ads_balances_balance_dated', { balance_read_at: T }],
    ['ads_balances_room_min', { min_in_minor: -1 }],
    ['ads_balances_room_min', { max_back_minor: -1 }],
    ['ads_balances_base_month_pattern', { base_month: '2027-13' }],
    ['ads_balances_base_month_pattern', { base_month: '2027-3' }],
    ['ads_balances_base_dated', { base_minor: 1 }],
    ['ads_balances_back_asked_check', { back_asked_minor: 5 }],
    ['ads_balances_back_asked_check', { back_asked_minor: 0, back_asked_at: T }],
    ...[{}, READING, 'x', 7, readingsOf(4097)].map(
      (value): Case => ['ads_balances_readings_check', { readings: value }],
    ),
    ...[
      null,
      1,
      'x',
      {},
      [READING],
      { ...READING, day: undefined },
      { ...READING, day: null },
      { ...READING, day: 20270301 },
      { ...READING, day: '2027-3-1' },
      { ...READING, day: '2027-03-01\n' },
      { ...READING, day: ['2027-03-01'] },
      { ...READING, askedAt: undefined },
      { ...READING, askedAt: 0 },
      { ...READING, askedAt: '2027-03-01' },
      { ...READING, askedAt: '2027-03-01T04:00:00+01:00' },
      { ...READING, balanceMinor: undefined },
      { ...READING, balanceMinor: null },
      { ...READING, balanceMinor: '5' },
      { ...READING, balanceMinor: 0.5 },
    ].map(
      (wrong): Case => [
        'ads_balances_readings_known',
        { readings: [READING, wrong] as unknown as JsonObject[] },
      ],
    ),
  ],
  ads_deposits: [
    ['delta_check', { ...OUTSIDE, delta_minor: 0 }],
    ['moved_sign', { moved_minor: -5000 }],
    ['moved_sign', { moved_minor: 0 }],
    ['moved_sign', { cause: 'lower', delta_minor: -5, moved_minor: 5 }],
    // Without tax there is an amount only with its entry.
    ['net_found', { ...FOUND, net_minor: 5000, moved_minor: null }],
    ['net_found', { ...FOUND, net_minor: 5000, transaction_id: null }],
    ['net_found', { net_minor: 5000 }],
    ['net_range', { ...FOUND, net_minor: 5951 }],
    ['net_range', { ...FOUND, net_minor: 0 }],
    ['net_range', { ...FOUND, net_minor: -5000 }],
    ...[-5951, 0, 5000].map(
      (net_minor): Case => [
        'net_range',
        { ...FOUND, cause: 'lower', delta_minor: -5950, moved_minor: -5950, net_minor },
      ],
    ),
    ['currency_check', { currency: 'eur' }],
    ['currency_check', { currency: 'EURO' }],
    ['cause_check', { cause: 'gift' }],
    ['cause_direction', { cause: 'top_up', delta_minor: -1 }],
    ...['lower', 'idle', 'stopped', 'leaving', 'staff'].map(
      (cause): Case => ['cause_direction', { cause, delta_minor: 1 }],
    ),
    ['state_check', { state: 'open' }],
    ...[
      { state: 'sending' },
      { state: 'unknown' },
      DONE,
      { ...DONE, cause: 'lower', delta_minor: -5 },
      { ...FAILED, failed_how: 'silence' },
    ].flatMap((row): Case[] =>
      ['request_id', 'sent_at', 'balance_minor'].map((column) => [
        'sent_check',
        { ...SENT, ...row, [column]: null },
      ]),
    ),
    ['loss_done', { ...SENT, cause: 'loss', state: 'unknown' }],
    ['loss_done', { ...FAILED, cause: 'loss' }],
    ['outside_ended', { ...OUTSIDE, state: 'ready', ended_at: null }],
    ['outside_entry', { ...OUTSIDE, transaction_id: null }],
    ['outside_entry', { ...FAILED, cause: 'outside', sent_at: T, failed_how: 'staff' }],
    ['outside_dated', { ...OUTSIDE, sent_at: null }],
    ['outside_dated', { ...OUTSIDE, ...FAILED, sent_at: null, failed_how: 'staff' }],
    ['transfer_check', { ...DONE, is_transfer: false }],
    ['failed_how_check', { ...FAILED, failed_how: 'guess' }],
    ['failed_check', { ...FAILED, failed_how: null }],
    ['failed_check', { ...DONE, failed_how: 'silence' }],
    ['failed_check', { state: 'ready', failed_how: 'answer' }],
    ['ended_check', { ...DONE, ended_at: null }],
    ['ended_check', { ...FAILED, ended_at: null }],
    ...['ready', 'sending', 'unknown'].map(
      (state): Case => ['ended_check', { ...SENT, state, ended_at: T }],
    ),
    ['request_id_length', { request_id: '' }],
    ['request_id_length', { request_id: '1'.repeat(65) }],
    ['transaction_id_length', { transaction_id: '' }],
    ['transaction_id_length', { transaction_id: '1'.repeat(101) }],
    ['counts_min', { reads: -1 }],
    ['counts_min', { paused_seconds: -1 }],
    ['error_check', { error: ['a'] }],
    ['error_check', { error: big }],
    ['note_length', { note: 'x'.repeat(501) }],
  ].map(([name, over]) => [`ads_deposits_${String(name)}`, over as JsonObject]),
};

const GOOD: Record<Table, JsonObject[]> = {
  ads_advertisers: [
    {},
    {
      legal_name: 'x'.repeat(200),
      country: 'US',
      region: 'TX',
      website_url: 'x'.repeat(2048),
      trade: 'plumber',
      sources: { legal_name: 'entity', region: 'stripe', website_url: 'knowledge', a: 'tenant' },
      confirmed_by: newId(),
      confirmed_at: T,
      no_answer_since: T,
      trade_allowed: 'x'.repeat(60),
    },
  ],
  ads_account_requests: [
    ...['google', 'meta', 'microsoft', 'tiktok', 'linkedin'].map((platform) => ({ platform })),
    ...['ready', 'refused', 'leaving', 'left'].map((state) => ({ state })),
    { state: 'waiting', reason: `s${'x'.repeat(39)}`, reason_since: T },
    ...['sending', 'unknown'].map((state) => ({ state, sent_at: T })),
    // Counting goes on, and the instant of sending may stay, while the account is made.
    ...['made', 'open'].map((state) => ({ state, external_id: '1', sent_at: T, missing_reads: 2 })),
    { state: 'made', external_id: '1', attempt: 1, last_complete_at: T },
    { advertiser: full, error: full, identity_wanted: full },
    { made_how: 'hand', parent_external_id: '2', hold: true },
    // The Page went: when it went may stand alone.
    { identity_changed_at: T },
    // So may the customer's wish for a look, which is not about one Page.
    { look_asked_at: T },
    // A Page that was only named, and one with every column.
    { ...PAGE, identity_proof: 'signed_in', identity_changed_at: T },
    {
      ...PAGE,
      identity_state: 'granted',
      identity_proof: 'staff',
      identity_signed_from: T,
      identity_signed_at: T,
      identity_proved_from: T,
      identity_staff_at: LATER,
      identity_missing_at: T,
      identity_none_at: T,
      identity_asked_at: T,
      identity_signed_by: newId(),
      identity_lease_until: LATER,
      look_asked_at: LATER,
      identity_looked_at: T,
    },
  ],
  ads_balances: [
    {},
    // The newest 21 days, and as many bytes as there may be.
    { readings: readings(21) },
    { readings: readingsOf(4096) },
    { readings: [{ ...READING, askedAt: '2027-03-01T04:00:00Z', balanceMinor: 0 }] },
    { balance_minor: -5, balance_read_at: T, seen_minor: 0, out_minor: -1 },
    { min_in_minor: 0, max_back_minor: 0, base_month: '2027-12', base_minor: -1 },
    // The first reading of all: a month without a base. Staff asked for all of it back.
    { base_month: '2027-01', back_asked_at: T },
    { back_asked_at: T, back_asked_minor: 1 },
  ],
  ads_deposits: [
    ...['lower', 'idle', 'stopped', 'leaving', 'staff'].map((cause) => ({
      cause,
      delta_minor: -5,
      moved_minor: -6,
    })),
    ...['sending', 'unknown'].map((state) => ({ ...SENT, state })),
    { ...FOUND, note: 'x'.repeat(500) },
    // With tax on top of it, out of it, and without tax, in and back.
    ...[5000, 4202, 5950, 1].map((net_minor) => ({ ...FOUND, net_minor })),
    ...[-5000, -5950, -1].map((net_minor) => ({
      ...FOUND,
      cause: 'lower',
      delta_minor: -5000,
      moved_minor: -5950,
      net_minor,
    })),
    { ...OUTSIDE, delta_minor: -5, moved_minor: -6, net_minor: -5, is_transfer: false },
    ...['answer', 'silence', 'staff'].map((failed_how) => ({
      ...SENT,
      ...FAILED,
      failed_how,
      error: full,
    })),
    // Given up by the next claim before it was ever sent.
    FAILED,
    // A loss and its reversal; an entry nobody can name, before and after staff settled it.
    ...[-5, 5].map((delta_minor) => ({ ...LOSS, delta_minor })),
    ...[-5, 5].map((delta_minor) => ({
      ...OUTSIDE,
      delta_minor,
      is_transfer: false,
    })),
    { ...OUTSIDE, ...FAILED, failed_how: 'staff', is_transfer: false },
  ],
};

describe('the checks of 4120', () => {
  it.each(TABLES)('%s: each bad row is refused by the check it names', async (table) => {
    for (const { id, target } of tenantDatabases()) {
      const got = await answers(
        target,
        table,
        BAD[table].map(([, over]) => over),
      );
      // A row that breaks two checks is named by the first in the alphabet: none here does.
      expect(
        BAD[table].map(([, over], i) => [got[i], over]),
        id,
      ).toEqual(BAD[table]);
    }
  });

  it.each(TABLES)('%s: each row the rules can hold is taken', async (table) => {
    for (const { id, target } of tenantDatabases()) {
      const got = await answers(target, table, GOOD[table]);
      expect(
        GOOD[table].filter((_, i) => got[i] !== 'ok').map((over) => [got, over]),
        id,
      ).toEqual([]);
    }
  });

  it('no check is without a bad row', async () => {
    const tested = new Set(Object.values(BAD).flatMap((cases) => cases.map(([name]) => name)));
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string }>(
          `select o.conname::text as name from pg_constraint o
            where o.contype = 'c' and o.conrelid = any ($1::text[]::regclass[]) order by 1`,
          [TABLES.map((t) => `tenant.${t}`)],
        ),
      );
      expect(
        rows.map((r) => r.name),
        id,
      ).toEqual([...tested].sort());
    }
  });
});

describe('the shape of 4120', () => {
  it('has the columns the rules take as input (contract section 6, point 10), with their types', async () => {
    const at = 'timestamp with time zone';
    const want: Record<Table, Record<string, string>> = {
      ads_advertisers: { no_answer_since: at },
      ads_account_requests: {
        reason_since: at,
        last_complete_at: at,
        looked_at: at,
        paused_seconds: 'integer',
        identity_asked_at: at,
        identity_wanted: 'jsonb',
        identity_none_at: at,
        identity_signed_by: 'uuid',
        identity_lease_until: at,
        close_tried_since: at,
        close_sent_at: at,
        look_asked_at: at,
        identity_looked_at: at,
        // Q41.1234
        identity_proved_from: at,
        identity_signed_from: at,
        identity_signed_at: at,
        identity_staff_at: at,
        identity_missing_at: at,
        identity_changed_at: at,
      },
      ads_deposits: {
        ended_at: at,
        balance_since_minor: 'bigint',
        last_complete_at: at,
        looked_at: at,
        paused_seconds: 'integer',
        is_transfer: 'boolean',
        note: 'text',
        net_minor: 'bigint',
      },
      ads_balances: {
        min_in_minor: 'bigint',
        transfers_long_read_at: at,
        small_since: at,
        back_since: at,
        back_asked_at: at,
        back_asked_minor: 'bigint',
        unreadable_since: at,
        closed_by_hand_at: at,
        closed_at: at,
        readings: 'jsonb',
      },
    };
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ t: Table; name: string; type: string }>(
          `select table_name::text as t, column_name::text as name, data_type::text as type
             from information_schema.columns
            where table_schema = 'tenant' and table_name = any ($1::text[])`,
          [TABLES],
        ),
      );
      const got = Object.fromEntries(
        TABLES.map((t) => [
          t,
          Object.fromEntries(
            rows.filter((r) => r.t === t && r.name in want[t]).map((r) => [r.name, r.type]),
          ),
        ]),
      );
      expect(got, id).toEqual(want);
    }
  });

  it('is protected, keyed by tenant first, without a foreign key either way, with its indexes', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query(
          `select c.relname::text as t, c.relrowsecurity as rls, c.relforcerowsecurity as forced,
                  (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies,
                  (select count(*)::int from pg_constraint o
                    where o.contype = 'f' and c.oid in (o.conrelid, o.confrelid)) as fks,
                  (select array_agg(case when x.indisunique then 'unique ' else '' end
                            || regexp_replace(pg_get_indexdef(x.indexrelid), '^.* USING btree ', '')
                            order by x.indisprimary desc, i.relname)
                     from pg_index x join pg_class i on i.oid = x.indexrelid
                    where x.indrelid = c.oid) as indexes
             from pg_class c where c.oid = any ($1::text[]::regclass[]) order by 1`,
          [TABLES.map((t) => `tenant.${t}`)],
        ),
      );
      const of = (t: Table, ...indexes: string[]) => ({
        t,
        rls: true,
        forced: true,
        policies: expect.any(Number),
        fks: 0,
        indexes,
      });
      expect(rows, id).toEqual([
        of(REQUESTS, 'unique (tenant_id, platform)', '(tenant_id, state, next_at)'),
        of(ADVERTISERS, 'unique (tenant_id)'),
        of(BALANCES, 'unique (tenant_id, account_id)'),
        of(
          DEPOSITS,
          'unique (tenant_id, id)',
          '(tenant_id, state, next_at)',
          "unique (tenant_id, account_id) WHERE (state = ANY (ARRAY['ready'::text, 'sending'::text, 'unknown'::text]))",
          '(tenant_id, account_id, sent_at)',
          'unique (tenant_id, account_id, transaction_id) WHERE (transaction_id IS NOT NULL)',
        ),
      ]);
      for (const r of rows) expect(r.policies, `${id}: ${String(r.t)}`).toBeGreaterThan(0);
    }
  });

  it('is never rewound by a restore', () => {
    expect(TABLES.map((t) => TENANT_TABLES[t])).toEqual(TABLES.map(() => ({ restore: 'keep' })));
  });
});

describe('one tenant and another', () => {
  it.each(TABLES)('%s: B neither sees, changes nor writes a row of A', async (table) => {
    for (const { id, target } of tenantDatabases()) {
      await withTenant(target, async (a) => {
        const row = rowOf(table, a);
        const wrote = await inTenant('client', target, a, (c) => put(c, table, row), true);
        expect(wrote, id).toBe('ok');
        const sees = (tenant: string) =>
          inTenant('client', target, tenant, async (c) => [
            (await c.query(`select 1 from tenant.${table}`)).length,
            (await c.query(`update tenant.${table} set updated_at = now() returning 1`)).length,
          ]);
        const b = newTenantId();
        expect(await sees(a), id).toEqual([1, 1]);
        expect(await sees(b), id).toEqual([0, 0]);
        const foreign = rowOf(table, a, table === REQUESTS ? { platform: 'meta' } : {});
        expect(await inTenant('client', target, b, (c) => put(c, table, foreign)), id).toBe(
          '42501',
        );
        // The same account, request and deposit in another tenant is that tenant's own row.
        const own = { ...row, tenant_id: b };
        expect(await inTenant('client', target, b, (c) => put(c, table, own)), id).toBe('ok');
      });
    }
  });

  it('the newer columns: a tenant reads them in its own rows only, and an older form of a row has their defaults', async () => {
    const iso = (at: string) => new Date(at).toISOString();
    /** Table; what a row is given; what is read of it, and of a row that was given nothing. */
    const newer: [Table, JsonObject, JsonObject, JsonObject][] = [
      [
        REQUESTS,
        { ...PAGE, platform: 'meta', look_asked_at: T, identity_looked_at: LATER },
        { look_asked_at: iso(T), identity_looked_at: iso(LATER) },
        { look_asked_at: null, identity_looked_at: null },
      ],
      [BALANCES, { readings: [READING] }, { readings: [READING] }, { readings: [] }],
      [DEPOSITS, { ...FOUND, net_minor: 5000 }, { net_minor: '5000' }, { net_minor: null }],
    ];
    for (const { id, target } of tenantDatabases()) {
      for (const [table, given, filled, empty] of newer) {
        await withTenant(target, async (a) => {
          const seen = (tenant: string) =>
            inTenant('client', target, tenant, async (c) => {
              const rows = await c.query(
                `select ${Object.keys(empty).join(', ')} from tenant.${table} order by created_at`,
              );
              return JSON.parse(JSON.stringify(rows));
            });
          for (const over of [{}, given]) {
            const row = rowOf(table, a, over);
            const wrote = await inTenant('client', target, a, (c) => put(c, table, row), true);
            expect(wrote, `${id}: ${table}`).toBe('ok');
          }
          expect(await seen(a), `${id}: ${table}`).toEqual([empty, filled]);
          expect(await seen(newTenantId()), `${id}: ${table}`).toEqual([]);
        });
      }
    }
  });

  it('neither app role may delete a deposit', async () => {
    for (const { id, target } of tenantDatabases()) {
      for (const role of ['client', 'admin'] as const) {
        const got = await inTenant(role, target, newTenantId(), (c) =>
          tried(c, 'delete from tenant.ads_deposits'),
        );
        expect(got, `${id}: ${role}`).toBe('42501');
      }
    }
  });
});

describe('one open deposit for each account', () => {
  const OPEN = 'ads_deposits_open_key';
  const open = ['ready', 'sending', 'unknown'].map((state) => ({ ...SENT, state }));

  it('refuses a second one in every pair of open states, by insert and by update', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      for (const first of open) {
        const account = { account_id: newId() };
        const got = await inTenant('client', target, tenant, async (c) => {
          const out = [await put(c, DEPOSITS, rowOf(DEPOSITS, tenant, { ...account, ...first }))];
          for (const second of open) {
            out.push(await put(c, DEPOSITS, rowOf(DEPOSITS, tenant, { ...account, ...second })));
          }
          // Ended ones stand beside it, but none of them opens again; another account is free.
          out.push(await put(c, DEPOSITS, rowOf(DEPOSITS, tenant, { ...account, ...DONE })));
          out.push(await put(c, DEPOSITS, rowOf(DEPOSITS, tenant, { ...account, ...FAILED })));
          const reopen = `update tenant.ads_deposits
              set state = 'ready', ended_at = null, failed_how = null where state = `;
          out.push(await tried(c, `${reopen}'done'`), await tried(c, `${reopen}'failed'`));
          out.push(await put(c, DEPOSITS, rowOf(DEPOSITS, tenant, first)));
          return out;
        });
        expect(got, `${id}: ${first.state}`).toEqual([
          'ok',
          OPEN,
          OPEN,
          OPEN,
          'ok',
          'ok',
          OPEN,
          OPEN,
          'ok',
        ]);
      }
    }
  });

  it('refuses the second of two connections that write at once', async () => {
    for (const { id, target } of tenantDatabases()) {
      await withTenant(target, async (tenant) => {
        const account = { account_id: newId() };
        const write = (c: SqlRunner) => put(c, DEPOSITS, rowOf(DEPOSITS, tenant, account));
        let second: Promise<string> | undefined;
        let waits = false;
        const first = await inTenant(
          'client',
          target,
          tenant,
          async (c) => {
            const wrote = await write(c);
            second = inTenant('client', target, tenant, write, true);
            // Commit only when the second one waits for this transaction.
            for (let i = 0; i < 150 && !waits; i += 1) {
              await c.query('select pg_sleep(0.02)');
              const [row] = await c.query(
                `select exists (select 1 from pg_locks l
                   where pg_backend_pid() = any (pg_blocking_pids(l.pid))) as waits`,
              );
              waits = row?.waits === true;
            }
            return wrote;
          },
          true,
        );
        expect([first, waits, await second], id).toEqual(['ok', true, OPEN]);

        // And many at once: one row in all.
        const other = { account_id: newId() };
        const all = await Promise.all(
          Array.from({ length: 5 }, () =>
            inTenant(
              'client',
              target,
              tenant,
              (c) => put(c, DEPOSITS, rowOf(DEPOSITS, tenant, other)),
              true,
            ),
          ),
        );
        expect(all.sort(), id).toEqual([...Array(4).fill(OPEN), 'ok']);
      });
    }
  });

  it('refuses a second row with one transaction of an account, not of another account', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const account = { account_id: newId() };
      const entry = { ...DONE, transaction_id: '7001' };
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: string[] = [];
        for (const over of [
          { ...account, ...entry },
          { ...account, ...OUTSIDE, ...entry, delta_minor: -1, is_transfer: false },
          { ...account, ...FAILED, transaction_id: '7001' },
          { ...account, ...DONE, transaction_id: '7002' },
          { ...account, ...DONE },
          { ...account, ...DONE },
          entry,
        ]) {
          out.push(await put(c, DEPOSITS, rowOf(DEPOSITS, tenant, over)));
        }
        return out;
      });
      const twice = 'ads_deposits_transaction_key';
      expect(got, id).toEqual(['ok', twice, twice, 'ok', 'ok', 'ok', 'ok']);
    }
  });
});
