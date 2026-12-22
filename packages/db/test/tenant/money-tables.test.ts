// The three money tables of part 14 (migrations 1410 to 1412, docs/design/part-14.md 3.2), as the
// app roles: every check refuses a bad row (one case per check), the default entity is one per
// tenant and live, a code is used once, and an entity cannot be deleted by either app role.
// The cross-tenant proof is the table-driven isolation suite (K1), which reads these tables from
// the catalog.
import { describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { newTenantId, tenantDatabases } from '../../src/testing.ts';
import { DENIED, insertSql, inTenant, tbl } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';

const entity = (tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows.legal_entities?.(tenant).row as JsonObject),
  ...over,
});
const currency = (tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows.currencies?.(tenant).row as JsonObject),
  ...over,
});
const rate = (tenant: string, over: JsonObject = {}): JsonObject => ({
  ...(tenantRows.exchange_rates?.(tenant).row as JsonObject),
  ...over,
});

/** The SQLSTATE of the insert, or 'accepted'; the failed statement is undone by a savepoint. */
async function put(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, row);
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return String((e as { code?: unknown }).code);
  }
}

/** The SQLSTATE of any statement run in a savepoint, or 'accepted'. */
async function run(c: SqlRunner, text: string, params: unknown[] = []): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    return String((e as { code?: unknown }).code);
  }
}

const asClient = <T>(target: DbTarget, tenant: string, fn: (c: SqlRunner) => Promise<T>) =>
  inTenant('client', target, tenant, fn);

const BAD_ENTITIES: [string, JsonObject][] = [
  ['code of lower case', { code: 'main' }],
  ['code of nine characters', { code: 'ABCDEFGHI' }],
  ['empty code', { code: '' }],
  ['name over 120 characters', { name: 'x'.repeat(121) }],
  ['legal_name over 200 characters', { legal_name: 'x'.repeat(201) }],
  ['country of three letters', { country: 'SWE' }],
  ['country in lower case', { country: 'se' }],
  ['registration_number over 40 characters', { registration_number: 'x'.repeat(41) }],
  ['address that is an array', { address: [] }],
  ['address that is a string', { address: 'Main street 1' }],
  ['base_currency of two letters', { base_currency: 'US' }],
  ['base_currency in lower case', { base_currency: 'usd' }],
  ['rate_type that starts with a digit', { rate_type: '1spot' }],
  ['rate_type over 20 characters', { rate_type: `a${'b'.repeat(20)}` }],
  ['fiscal_year_start_month 0', { fiscal_year_start_month: 0 }],
  ['fiscal_year_start_month 13', { fiscal_year_start_month: 13 }],
  ['an archived default', { is_default: true, archived_at: '2026-01-01T00:00:00Z' }],
];

const BAD_CURRENCIES: [string, JsonObject][] = [
  ['code of two letters', { code: 'US' }],
  ['code of four letters', { code: 'USDD' }],
  ['code in lower case', { code: 'usd' }],
  ['code with a digit', { code: 'US1' }],
];

const BAD_RATES: [string, JsonObject][] = [
  ['rate_type in upper case', { rate_type: 'Spot' }],
  ['base of two letters', { base: 'US' }],
  ['quote in lower case', { quote: 'sek' }],
  ['quote equal to base', { base: 'USD', quote: 'USD' }],
  ['rate 0', { rate: '0' }],
  ['negative rate', { rate: '-1.5' }],
  ['note over 200 characters', { note: 'x'.repeat(201) }],
];

for (const db of tenantDatabases()) {
  describe(`the money tables as erp_client (${db.id})`, () => {
    const tenant = newTenantId();
    const other = newTenantId();

    it('accepts a row of each factory, with the defaults of design 3.2', async () => {
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, 'legal_entities', entity(tenant))).toBe('accepted');
        expect(await put(c, 'currencies', currency(tenant))).toBe('accepted');
        expect(await put(c, 'exchange_rates', rate(tenant))).toBe('accepted');
        const [e] = await c.query<Record<string, unknown>>(
          `select name, legal_name, country, registration_number, vat_number, address::text as address,
                  rate_type, fiscal_year_start_month, time_zone, is_default, archived_at,
                  currency_locked_at, version
             from ${tbl('legal_entities')}`,
        );
        expect(e).toEqual({
          name: '',
          legal_name: '',
          country: null,
          registration_number: '',
          vat_number: '',
          address: '{}',
          rate_type: 'spot',
          fiscal_year_start_month: 1,
          time_zone: 'UTC',
          is_default: false,
          archived_at: null,
          currency_locked_at: null,
          version: 1,
        });
        const [x] = await c.query<Record<string, unknown>>(
          `select note, created_by, rate::text as rate from ${tbl('exchange_rates')}`,
        );
        expect(x).toEqual({ note: '', created_by: null, rate: '1.500000000000' });
        const [k] = await c.query<Record<string, unknown>>(
          `select position from ${tbl('currencies')}`,
        );
        expect(k).toEqual({ position: 0 });
      });
    });

    it('accepts the edges of each check', async () => {
      await asClient(db.target, tenant, async (c) => {
        const edges: JsonObject[] = [
          { code: 'A1B2C3D4' },
          {
            name: 'x'.repeat(120),
            legal_name: 'x'.repeat(200),
            registration_number: 'x'.repeat(40),
          },
          { country: 'SE', address: { city: 'Malmo' }, fiscal_year_start_month: 12 },
          { rate_type: 'a'.repeat(20), fiscal_year_start_month: 1, vat_number: 'not checked here' },
          { is_default: true },
        ];
        for (const over of edges)
          expect(await put(c, 'legal_entities', entity(tenant, over))).toBe('accepted');
        expect(await put(c, 'exchange_rates', rate(tenant, { note: 'x'.repeat(200) }))).toBe(
          'accepted',
        );
      });
    });

    it.each(BAD_ENTITIES)('refuses a legal entity with %s', async (_name, over) => {
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, 'legal_entities', entity(tenant, over))).toBe(CHECK);
      });
    });

    it.each(BAD_CURRENCIES)('refuses a currency with %s', async (_name, over) => {
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, 'currencies', currency(tenant, over))).toBe(CHECK);
      });
    });

    it.each(BAD_RATES)('refuses an exchange rate with %s', async (_name, over) => {
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, 'exchange_rates', rate(tenant, over))).toBe(CHECK);
      });
    });

    it('refuses a second default entity of one tenant, and allows one in another tenant', async () => {
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, 'legal_entities', entity(tenant, { is_default: true }))).toBe(
          'accepted',
        );
        expect(await put(c, 'legal_entities', entity(tenant, { is_default: true }))).toBe(UNIQUE);
        const [row] = await c.query<{ n: number }>(
          `select count(*)::int as n from pg_indexes
            where schemaname = 'tenant' and indexname = 'legal_entities_default_idx'`,
        );
        expect(row?.n).toBe(1);
        expect(await put(c, 'legal_entities', entity(tenant))).toBe('accepted');
        expect(await put(c, 'legal_entities', entity(other, { is_default: true }))).toBe(DENIED);
      });
      await asClient(db.target, other, async (c) => {
        expect(await put(c, 'legal_entities', entity(other, { is_default: true }))).toBe(
          'accepted',
        );
      });
    });

    it('refuses to archive the default entity, and to make an archived entity the default', async () => {
      await asClient(db.target, tenant, async (c) => {
        const row = entity(tenant, { is_default: true });
        expect(await put(c, 'legal_entities', row)).toBe('accepted');
        expect(
          await run(
            c,
            `update ${tbl('legal_entities')} set archived_at = now() where id = $1::uuid`,
            [String(row.id)],
          ),
        ).toBe(CHECK);
        const plain = entity(tenant, { archived_at: '2026-01-01T00:00:00Z' });
        expect(await put(c, 'legal_entities', plain)).toBe('accepted');
        expect(
          await run(
            c,
            `update ${tbl('legal_entities')} set is_default = true where id = $1::uuid`,
            [String(plain.id)],
          ),
        ).toBe(CHECK);
      });
    });

    it('refuses a repeated code in one tenant, and allows it in another', async () => {
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, 'legal_entities', entity(tenant, { code: 'DUP' }))).toBe('accepted');
        expect(await put(c, 'legal_entities', entity(tenant, { code: 'DUP' }))).toBe(UNIQUE);
      });
      await asClient(db.target, other, async (c) => {
        expect(await put(c, 'legal_entities', entity(other, { code: 'DUP' }))).toBe('accepted');
      });
    });

    it('refuses a repeated key of a currency and of a rate', async () => {
      await asClient(db.target, tenant, async (c) => {
        expect(await put(c, 'currencies', currency(tenant, { code: 'SEK' }))).toBe('accepted');
        expect(await put(c, 'currencies', currency(tenant, { code: 'SEK' }))).toBe(UNIQUE);
        const r = rate(tenant);
        expect(await put(c, 'exchange_rates', r)).toBe('accepted');
        expect(await put(c, 'exchange_rates', { ...r, rate: '2' })).toBe(UNIQUE);
        expect(await put(c, 'exchange_rates', { ...r, rate_type: 'budget' })).toBe('accepted');
      });
    });

    it('lets erp_client update and delete currencies and rates, and update entities', async () => {
      await asClient(db.target, tenant, async (c) => {
        const e = entity(tenant);
        const k = currency(tenant);
        const r = rate(tenant);
        await put(c, 'legal_entities', e);
        await put(c, 'currencies', k);
        await put(c, 'exchange_rates', r);
        expect(
          await run(c, `update ${tbl('legal_entities')} set name = 'New' where id = $1::uuid`, [
            String(e.id),
          ]),
        ).toBe('accepted');
        expect(
          await run(c, `delete from ${tbl('currencies')} where code = $1`, [String(k.code)]),
        ).toBe('accepted');
        expect(
          await run(c, `delete from ${tbl('exchange_rates')} where day = $1::date`, [
            String(r.day),
          ]),
        ).toBe('accepted');
      });
    });

    it.each(['client', 'admin'] as const)(
      'refuses delete on legal_entities for erp_%s',
      async (role) => {
        const id = newId();
        await inTenant(role, db.target, tenant, async (c) => {
          expect(await put(c, 'legal_entities', entity(tenant, { id }))).toBe('accepted');
          expect(await run(c, `delete from ${tbl('legal_entities')}`)).toBe(DENIED);
          expect(
            await run(c, `delete from ${tbl('legal_entities')} where id = $1::uuid`, [id]),
          ).toBe(DENIED);
          const [row] = await c.query<{ n: number }>(
            `select count(*)::int as n from ${tbl('legal_entities')}`,
          );
          expect(row?.n).toBe(1);
        });
      },
    );
  });
}
