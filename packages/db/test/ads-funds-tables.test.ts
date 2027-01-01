// The tables of advertising money (TADYS01, autobuild/SPEC.md Q41.501 and Q41.502): the ledger
// `tenant.ads_funds`, `tenant.ads_charges`, `tenant.ads_funding` and `tenant.ads_refunds` (4105),
// written as an app role inside a tenant context, and `platform.ads_fees` with
// `platform_api.ads_fee_of` (4106). Each check refuses a bad value, each unique key holds per
// tenant, a ledger row is insert only for both app roles, and the client reaches a fee only
// through the function.
import { readFileSync } from 'node:fs';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import type { DbRole, JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { adsCharges, adsFunding } from '../src/schema/tenant.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const TABLES = ['ads_funds', 'ads_charges', 'ads_funding', 'ads_refunds'];
const ROLES: DbRole[] = ['client', 'admin'];

type Conn = Parameters<typeof countOrCode>[0];
type Target = Parameters<typeof inTenant>[1];
type Codes = (number | string)[];

/** The factory's valid row of `table` for `tenant`, with `over` set on it. */
const rowOf = (table: string, tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[table];
  if (make === undefined) throw new Error(`no row factory for ${table}`);
  return { ...make(tenant).row, ...over };
};
/** Inserts a row: 1, or the SQLSTATE it was refused with. */
const code = (c: Conn, table: string, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** One code per row, each inserted for a tenant of its own, so no unique key is met. */
const codesAlone = async (target: Target, table: string, overs: JsonObject[]): Promise<Codes> => {
  const out: Codes = [];
  for (const over of overs) {
    const tenant = newTenantId();
    out.push(
      await inTenant('client', target, tenant, (c) => code(c, table, rowOf(table, tenant, over))),
    );
  }
  return out;
};

describe('ads funds tables: checks', () => {
  const FEES = [-1, 10_001];
  const CURRENCIES = ['usd', 'US', 'U1D', ''];
  const MONTHS = ['2030-00', '2030-13', '2030-1', '203-011', '2030/01', ''];
  const bad: Record<string, Record<string, JsonObject[]>> = {
    ads_funds: {
      kind: [{ kind: 'gift' }, { kind: 'Received' }, { kind: '' }],
      currency: CURRENCIES.map((currency) => ({ currency })),
      source_key: [{ source_key: '' }, { source_key: 'k'.repeat(501) }],
      account_id: [{ account_id: '' }, { account_id: 'a'.repeat(201) }],
      note: [{ note: 'n'.repeat(501) }],
    },
    ads_charges: {
      purpose: [{ purpose: 'topup' }, { purpose: '' }],
      period: [
        '2030-1',
        '2030-011',
        '30-01',
        '2030-01#',
        '2030-01#0',
        '2030-01#01',
        '2030-01#-1',
        '2030-01#2 ',
        '2030-01#2#3',
        ' 2030-01',
        '2030-01\n',
        '',
      ].map((period) => ({ period })),
      through_month: MONTHS.map((through_month) => ({ through_month })),
      state: [{ state: 'pending' }, { state: '' }],
      fee_bp: FEES.map((fee_bp) => ({ fee_bp })),
      currency: CURRENCIES.map((currency) => ({ currency })),
      amounts: ['budget_minor', 'media_minor', 'fee_minor', 'tax_minor'].map((c) => ({ [c]: -1 })),
      tries: [{ tries: -1 }],
      error_code: [{ error_code: 'expired_card' }, { error_code: '' }],
      stripe_invoice_id: [{ stripe_invoice_id: 'i'.repeat(256) }],
      payment_url: [{ payment_url: 'u'.repeat(5001) }],
    },
    ads_funding: {
      currency: CURRENCIES.map((currency) => ({ currency })),
      next_from: MONTHS.map((next_from) => ({ next_from, next_budget_minor: 1 })),
      'next budget and month apart': [{ next_from: '2030-02' }, { next_budget_minor: 1 }],
      fee_bp_override: FEES.map((fee_bp_override) => ({ fee_bp_override })),
      agreed_fee_bp: FEES.map((agreed_fee_bp) => ({ agreed_fee_bp })),
      amounts: [
        { budget_minor: -1 },
        { wanted_minor: -1 },
        { agreed_budget_minor: -1 },
        { next_budget_minor: -1, next_from: '2030-02' },
      ],
    },
    ads_refunds: {
      cause: [{ cause: 'dispute' }, { cause: '' }],
      via: [{ via: 'credit' }, { via: '' }],
      state: [{ state: 'pending' }, { state: '' }],
      currency: CURRENCIES.map((currency) => ({ currency })),
      amounts: ['media_minor', 'fee_minor', 'tax_minor', 'refund_minor', 'credit_minor'].map(
        (c) => ({ [c]: -1 }),
      ),
      stripe_credit_note_id: [{ stripe_credit_note_id: 'c'.repeat(256) }],
      stripe_refund_id: [{ stripe_refund_id: 'r'.repeat(256) }],
      error_code: [{ error_code: 'e'.repeat(101) }],
    },
  };
  const cases = Object.entries(bad).flatMap(([table, columns]) =>
    Object.entries(columns).map(([what, overs]) => [table, what, overs] as const),
  );
  it.each(cases)('%s refuses every bad value of %s', async (table, _what, overs) => {
    for (const { id, target } of tenantDatabases()) {
      const got = await codesAlone(target, table, overs);
      expect(
        got.map((g, i) => [JSON.stringify(overs[i]).slice(0, 60), g]),
        id,
      ).toEqual(overs.map((o) => [JSON.stringify(o).slice(0, 60), CHECK]));
    }
  });

  it('accept every valid value at its limit', async () => {
    const at = '2030-01-07T09:00:00Z';
    const good: Record<string, JsonObject[]> = {
      ads_funds: [
        ...[
          'received',
          'refunded',
          'disputed',
          'spent',
          'corrected',
          'absorbed',
          'adjusted',
          'shared',
        ].map((kind) => ({ kind })),
        // All three amounts are signed, up to the largest whole number the server reads.
        { media_minor: -1, fee_minor: -1, tax_minor: -1 },
        { media_minor: Number.MAX_SAFE_INTEGER, fee_minor: 0, tax_minor: 0 },
        { source_key: 'k', account_id: 'a', day: '2030-01-31', charge_id: newId(), note: '' },
        { source_key: 'k'.repeat(500), account_id: 'a'.repeat(200), note: 'n'.repeat(500) },
      ],
      ads_charges: [
        ...['first', 'renewal', 'raise'].map((purpose) => ({ purpose })),
        ...['draft', 'open', 'paid', 'failed', 'void'].map((state) => ({ state })),
        ...['card_declined', 'action_needed', 'no_card', 'tax_location', 'stripe'].map(
          (error_code) => ({ error_code }),
        ),
        ...['2030-01', '2030-12', '2030-01#1', '2030-01#2', '2030-01#10'].map((period) => ({
          period,
        })),
        ...['2030-01', '2030-09', '2030-10', '2030-12'].map((through_month) => ({
          through_month,
        })),
        { fee_bp: 0, fee_minor: 0, budget_minor: 0, media_minor: 0, tax_minor: 0 },
        {
          fee_bp: 10_000,
          currency: 'HUF',
          tries: 32_767,
          stripe_invoice_id: 'i'.repeat(255),
          payment_url: 'u'.repeat(5000),
          next_at: at,
          lease_until: at,
          synced_at: at,
          paid_at: at,
        },
      ],
      ads_funding: [
        { fee_bp_override: 0, agreed_fee_bp: 0, budget_minor: 0, wanted_minor: 0 },
        {
          fee_bp_override: 10_000,
          agreed_fee_bp: 10_000,
          agreed_budget_minor: 0,
          agreed_at: at,
          agreed_by: newId(),
          currency: 'EUR',
          next_budget_minor: 0,
          next_from: '2030-12',
          renew: true,
          refund_after: at,
          stopped_at: at,
        },
      ],
      ads_refunds: [
        ...['stopped', 'asked', 'staff', 'deleted'].map((cause) => ({ cause })),
        ...['credit_note', 'refund'].map((via) => ({ via })),
        ...['sending', 'waiting', 'done', 'failed'].map((state) => ({ state })),
        {
          media_minor: 0,
          fee_minor: 0,
          tax_minor: 0,
          refund_minor: 0,
          credit_minor: 0,
          stripe_credit_note_id: 'c'.repeat(255),
          stripe_refund_id: 'r'.repeat(255),
          error_code: 'e'.repeat(100),
          next_at: at,
          synced_at: at,
        },
      ],
    };
    for (const { id, target } of tenantDatabases()) {
      for (const [table, overs] of Object.entries(good)) {
        const got = await codesAlone(target, table, overs);
        expect(
          got.map((g, i) => [JSON.stringify(overs[i]).slice(0, 60), g]),
          `${id}: ${table}`,
        ).toEqual(overs.map((o) => [JSON.stringify(o).slice(0, 60), 1]));
      }
    }
  });

  it('refuse a null in every column that is required', async () => {
    const required: Record<string, string[]> = {
      ads_funds: ['source_key', 'kind', 'media_minor', 'fee_minor', 'tax_minor', 'currency'],
      ads_charges: [
        'purpose',
        'period',
        'through_month',
        'budget_minor',
        'media_minor',
        'fee_minor',
        'fee_bp',
        'currency',
        'state',
        'tries',
      ],
      ads_funding: ['renew'],
      ads_refunds: [
        'charge_id',
        'media_minor',
        'fee_minor',
        'tax_minor',
        'currency',
        'cause',
        'via',
        'refund_minor',
        'credit_minor',
        'state',
      ],
    };
    for (const { id, target } of tenantDatabases()) {
      for (const [table, columns] of Object.entries(required)) {
        const got = await codesAlone(
          target,
          table,
          columns.map((c) => ({ [c]: null })),
        );
        expect(Object.fromEntries(columns.map((c, i) => [c, got[i]])), `${id}: ${table}`).toEqual(
          Object.fromEntries(columns.map((c) => [c, NOT_NULL])),
        );
      }
    }
  });

  it('give a new row its defaults: an empty funding state, a draft charge, a refund being sent', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        const out: Record<string, unknown> = {};
        for (const t of TABLES) {
          // The factory's rows are those of a tenant whose money is settled; the defaults are not.
          const { stopped_at: _stopped, state: _state, ...bare } = rowOf(t, tenant);
          const { text, params } = insertSql(t, bare);
          await c.query(text, params);
          const [row] = await c.query(
            `select to_jsonb(t) - 'tenant_id' - 'created_at' - 'updated_at' as row,
                    created_at is not null and updated_at is not null as at from tenant.${t} t`,
          );
          expect(row?.at, `${id}: ${t}`).toBe(true);
          out[t] = row?.row;
        }
        return out;
      });
      expect(rows.ads_funding, id).toEqual({
        budget_minor: null,
        wanted_minor: null,
        currency: null,
        next_budget_minor: null,
        next_from: null,
        renew: false,
        refund_after: null,
        stopped_at: null,
        fee_bp_override: null,
        agreed_at: null,
        agreed_by: null,
        agreed_fee_bp: null,
        agreed_budget_minor: null,
        alarms: [],
      });
      expect(rows.ads_charges, id).toMatchObject({
        state: 'draft',
        tries: 0,
        tax_minor: null,
        next_at: null,
        lease_until: null,
        synced_at: null,
        paid_at: null,
        error_code: null,
        stripe_invoice_id: null,
        payment_url: null,
      });
      expect(rows.ads_refunds, id).toMatchObject({
        state: 'sending',
        next_at: null,
        synced_at: null,
        error_code: null,
        stripe_credit_note_id: null,
        stripe_refund_id: null,
      });
      expect(rows.ads_funds, id).toMatchObject({
        account_id: null,
        day: null,
        charge_id: null,
        note: null,
      });
    }
  });

  it.each([
    { table: adsCharges, column: ['paid_at', 'timestamp with time zone', false, false] },
    { table: adsFunding, column: ['alarms', 'text[]', true, true] },
  ])(
    'the columns of $column.0 and its table in the schema are those of the database',
    async ({ table, column }) => {
      const { name, columns } = getTableConfig(table);
      const inSchema = columns.map((c) => [
        c.name,
        c.getSQLType().replace(/^char\(/, 'character('),
        c.notNull,
        c.hasDefault,
      ]);
      expect(inSchema).toContainEqual(column);
      for (const { id, target } of tenantDatabases()) {
        const rows = await withConn('migrator', target, (c) =>
          c.query(
            `select attname::text as name, format_type(atttypid, atttypmod) as type,
                  attnotnull as required, atthasdef as has_default
             from pg_attribute
            where attrelid = $1::regclass and attnum > 0 and not attisdropped`,
            [`tenant.${name}`],
          ),
        );
        expect(rows.map((row) => Object.values(row)).sort(), id).toEqual([...inSchema].sort());
      }
    },
  );
});

describe('ads funds tables: unique keys', () => {
  /** The codes of `overs` inserted one after the other in tenant `a`, then of the first in `b`. */
  const codesOf = async (target: Target, table: string, overs: JsonObject[]): Promise<Codes> => {
    const [a, b] = [newTenantId(), newTenantId()];
    const own = await inTenant(
      'client',
      target,
      a,
      async (c) => {
        const out: Codes = [];
        for (const over of overs) out.push(await code(c, table, rowOf(table, a, over)));
        return out;
      },
      true,
    );
    try {
      // The rows of `a` are committed, so another tenant's insert meets them in the index.
      const theirs = await inTenant('client', target, b, (c) =>
        code(c, table, rowOf(table, b, overs[0])),
      );
      return [...own, theirs];
    } finally {
      await inTenant(
        'migrator',
        target,
        a,
        (c) => c.query('select tenant_fn.purge_tenant($1::uuid)', [a]),
        true,
      );
    }
  };

  it('refuse a source_key a second time in one tenant, also of another kind, and allow it in another', async () => {
    const source_key = 'paid:in_1';
    for (const { id, target } of tenantDatabases()) {
      const got = await codesOf(target, 'ads_funds', [
        { source_key },
        { source_key },
        { source_key, kind: 'adjusted' },
        { source_key: 'absorbed:paid:in_1' },
      ]);
      expect(got, id).toEqual([1, UNIQUE, UNIQUE, 1, 1]);
    }
  });

  it('refuse a second funding row of one tenant, not of another', async () => {
    for (const { id, target } of tenantDatabases()) {
      expect(await codesOf(target, 'ads_funding', [{}, {}]), id).toEqual([1, UNIQUE, 1]);
    }
  });

  it('refuse a period twice for one purpose, whatever the state, not for another purpose', async () => {
    for (const { id, target } of tenantDatabases()) {
      const got = await codesOf(target, 'ads_charges', [
        { purpose: 'raise', period: '2030-01', state: 'void' },
        { purpose: 'raise', period: '2030-01' },
        { purpose: 'raise', period: '2030-01#2' },
        { purpose: 'first', period: '2030-01' },
        { purpose: 'renewal', period: '2030-01' },
      ]);
      expect(got, id).toEqual([1, UNIQUE, 1, 1, 1, 1]);
    }
  });

  it('refuse a second first while one is draft, open or failed, not in another tenant', async () => {
    for (const { id, target } of tenantDatabases()) {
      for (const state of ['draft', 'open', 'failed']) {
        const got = await codesOf(target, 'ads_charges', [
          { state },
          ...['draft', 'open', 'failed'].map((s, i) => ({ period: `2030-01#${i + 2}`, state: s })),
          // Finished ones, and charges of another purpose, stand beside it.
          { period: '2030-01#5', state: 'paid' },
          { period: '2030-01#6', state: 'void' },
          { purpose: 'raise' },
        ]);
        expect(got, `${id}: ${state}`).toEqual([1, UNIQUE, UNIQUE, UNIQUE, 1, 1, 1, 1]);
      }
      for (const state of ['paid', 'void']) {
        const got = await codesOf(target, 'ads_charges', [
          { state },
          { period: '2030-01#2', state: 'open' },
        ]);
        expect(got, `${id}: ${state}`).toEqual([1, 1, 1]);
      }
    }
  });

  it('refuse a second renewal of a month unless the older is void, not in another tenant', async () => {
    const renewal = { purpose: 'renewal', period: '2030-02', through_month: '2030-02' };
    const again = { ...renewal, period: '2030-02#2' };
    for (const { id, target } of tenantDatabases()) {
      for (const state of ['draft', 'open', 'paid', 'failed']) {
        const got = await codesOf(target, 'ads_charges', [
          { ...renewal, state },
          again,
          { ...again, state: 'paid' },
          // Another month, and a raise that lasts through the same month.
          { ...renewal, period: '2030-03', through_month: '2030-03' },
          { ...renewal, purpose: 'raise' },
        ]);
        expect(got, `${id}: ${state}`).toEqual([1, UNIQUE, UNIQUE, 1, 1, 1]);
      }
      const got = await codesOf(target, 'ads_charges', [
        { ...renewal, state: 'void' },
        again,
        { ...again, period: '2030-02#3' },
      ]);
      expect(got, id).toEqual([1, 1, UNIQUE, 1]);
    }
  });

  it('are the keys and indexes of the design; every one starts with tenant_id, no foreign key', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename = any($1::text[])`,
          [TABLES],
        ),
      );
      const short = (def: string) =>
        `${def.startsWith('CREATE UNIQUE') ? 'unique ' : ''}${def.replace(/^.* USING /, '')}`;
      expect(Object.fromEntries(rows.map((r) => [r.name, short(r.def)])), id).toEqual({
        ads_funds_pkey: 'unique btree (tenant_id, id)',
        ads_funds_source_key_key: 'unique btree (tenant_id, source_key)',
        ads_charges_pkey: 'unique btree (tenant_id, id)',
        ads_charges_period_key: 'unique btree (tenant_id, purpose, period)',
        ads_charges_due_idx: 'btree (tenant_id, state, next_at)',
        ads_charges_renewal_idx:
          "unique btree (tenant_id, through_month) WHERE ((purpose = 'renewal'::text) AND (state <> 'void'::text))",
        ads_charges_first_idx:
          "unique btree (tenant_id) WHERE ((purpose = 'first'::text) AND (state = ANY (ARRAY['draft'::text, 'open'::text, 'failed'::text])))",
        ads_funding_pkey: 'unique btree (tenant_id)',
        ads_refunds_pkey: 'unique btree (tenant_id, id)',
        ads_refunds_due_idx: 'btree (tenant_id, state, next_at)',
      });
      const facts = await withConn('migrator', target, (c) =>
        c.query<{ name: string; rls: boolean; forced: boolean; fks: number }>(
          `select c.relname::text as name, c.relrowsecurity as rls, c.relforcerowsecurity as forced,
                  (select count(*)::int from pg_constraint o
                    where o.conrelid = c.oid and o.contype = 'f') as fks
             from pg_class c
            where c.relnamespace = 'tenant'::regnamespace and c.relname = any($1::text[])
            order by 1`,
          [TABLES],
        ),
      );
      expect(facts, id).toEqual(
        [...TABLES].sort().map((name) => ({ name, rls: true, forced: true, fks: 0 })),
      );
    }
  });
});

describe('ads funds tables: insert only', () => {
  const purge = (role: DbRole, target: Target, tenant: string) =>
    inTenant(
      role,
      target,
      tenant,
      async (c) => {
        // The admin role may empty only a tenant that a deletion closed (tenancy.md §2.5).
        await c.query('select tenant_fn.close_tenant_writes($1::uuid)', [tenant]);
        await c.query('select tenant_fn.purge_tenant($1::uuid)', [tenant]);
      },
      true,
    );
  const rowsOf = (target: Target, tenant: string) =>
    inTenant('migrator', target, tenant, async (c) => {
      const out: Record<string, unknown[]> = {};
      for (const t of TABLES) {
        out[t] = await c.query(`select to_jsonb(t) as row from tenant.${t} t order by 1`);
      }
      return out;
    });

  it('update, delete and truncate of a ledger row are refused to both app roles; purge_tenant removes it', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      try {
        for (const tenant of [a, b]) {
          // Each app role may add and read its tenant's rows.
          for (const role of ROLES) {
            const n = await inTenant(
              role,
              target,
              tenant,
              async (c) => [
                await code(c, 'ads_funds', rowOf('ads_funds', tenant)),
                await countOrCode(c, 'select count(*)::int as n from tenant.ads_funds'),
              ],
              true,
            );
            expect(n, `${id}: ${role}`).toEqual([1, role === 'client' ? 1 : 2]);
          }
        }
        const before = await rowsOf(target, a);
        for (const role of ROLES) {
          const got = await inTenant(role, target, a, async (c) => {
            const out: Codes = [];
            for (const statement of [
              `update tenant.ads_funds set note = 'changed'`,
              'update tenant.ads_funds set media_minor = 0',
              'delete from tenant.ads_funds',
              'truncate tenant.ads_funds',
              `insert into tenant.ads_funds select * from tenant.ads_funds
                 on conflict (tenant_id, source_key) do update set media_minor = 0`,
            ]) {
              out.push(await countOrCode(c, statement));
            }
            return out;
          });
          expect(got, `${id}: ${role}`).toEqual(got.map(() => DENIED));
          expect(got, `${id}: ${role}`).toHaveLength(5);
        }
        expect(await rowsOf(target, a), id).toEqual(before);
        await purge('admin', target, a);
        expect((await rowsOf(target, a)).ads_funds, id).toEqual([]);
        expect((await rowsOf(target, b)).ads_funds, id).toHaveLength(2);
      } finally {
        for (const tenant of [a, b]) await purge('admin', target, tenant);
      }
    }
  });

  it('the app roles hold select and insert on ads_funds and all four verbs on the other three', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ table: string; role: string; verbs: string[] }>(
          `select t as "table", r as role,
                  array(select v from unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) v
                         where has_table_privilege(r, 'tenant.' || t, v)) as verbs
             from unnest($1::text[]) t, unnest(array['erp_client','erp_admin']) r`,
          [TABLES],
        ),
      );
      expect(rows, id).toHaveLength(8);
      for (const r of rows) {
        expect(r.verbs, `${id}: ${r.role} on ${r.table}`).toEqual(
          r.table === 'ads_funds' ? ['SELECT', 'INSERT'] : ['SELECT', 'INSERT', 'UPDATE', 'DELETE'],
        );
      }
      // Nor through a right on a single column.
      const columns = await withConn('migrator', target, (c) =>
        c.query<{ role: string; any: boolean }>(
          `select r as role, has_any_column_privilege(r, 'tenant.ads_funds', 'UPDATE') as any
             from unnest(array['erp_client','erp_admin']) r`,
        ),
      );
      expect(
        columns.map((c) => c.any),
        id,
      ).toEqual([false, false]);
    }
  });

  it("a tenant neither reads another's rows of the four tables nor adds to them", async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      try {
        await inTenant(
          'client',
          target,
          a,
          async (c) => {
            for (const t of TABLES) expect(await code(c, t, rowOf(t, a)), t).toBe(1);
          },
          true,
        );
        for (const role of ROLES) {
          const seen = await inTenant(role, target, b, async (c) => {
            const out: Codes = [];
            for (const t of TABLES) {
              out.push(await countOrCode(c, `select count(*)::int as n from tenant.${t}`));
              out.push(await code(c, t, rowOf(t, a, t === 'ads_funding' ? {} : { id: newId() })));
            }
            return out;
          });
          expect(seen, `${id}: ${role}`).toEqual(TABLES.flatMap(() => [0, DENIED]));
        }
        await purge('admin', target, a);
        for (const [t, rows] of Object.entries(await rowsOf(target, a))) {
          expect(rows, `${id}: ${t}`).toEqual([]);
        }
      } finally {
        await purge('admin', target, a);
      }
    }
  });
});

describe('ads fees', () => {
  const sql = (text: string, params: unknown[] = [], role: DbRole = 'admin') =>
    withConn(role, 'platform', (c) => c.query(text, params));
  /** Runs `fn` with new plans, removed with their fees afterwards. */
  const withPlans = async (n: number, fn: (keys: string[]) => Promise<void>): Promise<void> => {
    const keys = Array.from({ length: n }, () => `t-ads-${newId()}`);
    try {
      for (const key of keys) {
        await sql('insert into platform.plans (key, name) values ($1, $1)', [key], 'migrator');
      }
      await fn(keys);
    } finally {
      await sql('delete from platform.ads_fees where plan_key = any($1::text[])', [keys]);
      await sql('delete from platform.plans where key = any($1::text[])', [keys], 'migrator');
    }
  };
  const setFee = (key: string, feeBp: number) =>
    sql('insert into platform.ads_fees (plan_key, fee_bp, set_by) values ($1, $2, $3::uuid)', [
      key,
      feeBp,
      newId(),
    ]);

  it('ads_fee_of answers null without a fee and for an unknown plan, 0, and a value, to both app roles', async () => {
    await withPlans(3, async ([none, zero, some]) => {
      await setFee(zero as string, 0);
      await setFee(some as string, 1550);
      for (const role of ROLES) {
        const api = platformApi(role);
        expect(await api.ads_fee_of(none as string), role).toBeNull();
        expect(await api.ads_fee_of(zero as string), role).toBe(0);
        expect(await api.ads_fee_of(some as string), role).toBe(1550);
        expect(await api.ads_fee_of(`t-ads-${newId()}`), role).toBeNull();
        expect(await api.ads_fee_of('%'), role).toBeNull();
      }
    });
  });

  it('refuses a fee outside 0 to 10,000, a second fee of a plan and a plan that does not exist', async () => {
    await withPlans(1, async ([key]) => {
      const refused = async (plan: string, feeBp: number) =>
        await setFee(plan, feeBp).then(
          () => 'stored',
          (e: { code?: string }) => e.code,
        );
      expect(await refused(key as string, -1)).toBe(CHECK);
      expect(await refused(key as string, 10_001)).toBe(CHECK);
      expect(await refused(`t-ads-${newId()}`, 100)).toBe('23503');
      expect(await refused(key as string, 10_000)).toBe('stored');
      expect(await refused(key as string, 100)).toBe(UNIQUE);
      expect(await platformApi('client').ads_fee_of(key as string)).toBe(10_000);
    });
  });

  it('erp_client can neither read nor write platform.ads_fees', async () => {
    for (const statement of [
      'select * from platform.ads_fees',
      `insert into platform.ads_fees (plan_key, fee_bp) values ('standard', 0)`,
      'update platform.ads_fees set fee_bp = 0',
      'delete from platform.ads_fees',
    ]) {
      await expect(sql(statement, [], 'client'), statement).rejects.toMatchObject({ code: DENIED });
    }
  });

  it('ads_fee_of is security definer with pg_temp last, granted to the two app roles by name only', async () => {
    const rows = await sql(
      `select pg_get_function_identity_arguments(p.oid) as args,
              pg_get_function_result(p.oid) as result, p.prosecdef as definer,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), false) as public
         from pg_proc p
        where p.pronamespace = 'platform_api'::regnamespace and p.proname = 'ads_fee_of'`,
      [],
      'migrator',
    );
    expect(rows).toEqual([
      {
        args: 'p_plan_key text',
        result: 'integer',
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: true,
        public: false,
      },
    ]);
  });

  it('the migration run again changes nothing, and writes no staff permission', async () => {
    const file = readFileSync(
      new URL('../migrations/platform/4106_ads_fees.sql', import.meta.url),
      'utf8',
    );
    const [before, after] = await withConn('migrator', 'platform', async (c) => {
      const state = async () => [
        await c.query('select key, permissions, version from staff.roles order by key'),
        await c.query('select plan_key, fee_bp from platform.ads_fees order by plan_key'),
      ];
      // One snapshot, so that what another test writes meanwhile is not seen.
      await c.query('begin isolation level repeatable read');
      try {
        const first = await state();
        await c.query(file);
        return [first, await state()];
      } finally {
        await c.query('rollback');
      }
    });
    expect(after).toEqual(before);
  });
});
