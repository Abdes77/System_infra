// The tenant's currency list (docs/design/part-14.md 4.2 "Currencies", step T14ES06):
// `setCurrencies` replaces the rows in one change with its audit row and event, keeps the order
// given, refuses more than 50 codes, an unknown code and a repeat, allows the empty list, writes
// nothing for an unchanged list, and `usableCurrencies` reads the result.
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { CURRENCY_CODES } from '@erp/money';
import { ensureDefaultEntity } from '@erp/records/entities';
import { afterAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  enabledCurrencies,
  MAX_CURRENCIES,
  setCurrencies,
  usableCurrencies,
} from '../../src/money/currencies.ts';
import type { MoneyCallContext } from '../../src/money/entities.ts';

const actor = { userId: newId(), staffId: null, requestId: 'test.money.currencies' };
const tenants: TestTenant[] = [];

async function fresh(): Promise<{ t: TestTenant; db: TenantDb; ctx: MoneyCallContext }> {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  return { t, db, ctx: { db, actor, tenant: { id: t.tenantId, name: 'Workspace' }, limits: {} } };
}

const admin = <T = Record<string, unknown>>(t: TestTenant, text: string, params: unknown[] = []) =>
  inTenant('admin', t.target, t.tenantId, (c) => c.query(text, params)) as Promise<T[]>;

const rowsOf = (t: TestTenant) =>
  admin<{ code: string; position: number }>(
    t,
    `select code, position from tenant.currencies order by position`,
  );
const auditOf = (t: TestTenant) =>
  admin<{ action: string; object_kind: string; object_id: string; detail: unknown }>(
    t,
    `select action, object_kind, object_id, detail from tenant.audit_log
      where action = 'money.currencies.set' order by at, id`,
  );
const eventsOf = (t: TestTenant) =>
  admin<{ topic: string; payload: unknown }>(
    t,
    `select topic, payload from tenant.outbox where topic = 'money.currencies.changed' order by id`,
  );

/** `{ path, code }` of the ValidationError `fn` rejects with. */
const issuesOf = (fn: () => Promise<unknown>) =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) =>
      e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e,
  );

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

describe('setCurrencies', () => {
  it('stores the codes in the given order, with one audit row and one event', async () => {
    const { t, ctx } = await fresh();
    expect(await setCurrencies(ctx, ['SEK', 'EUR', 'USD'])).toEqual(['SEK', 'EUR', 'USD']);
    expect(await rowsOf(t)).toEqual([
      { code: 'SEK', position: 0 },
      { code: 'EUR', position: 1 },
      { code: 'USD', position: 2 },
    ]);
    expect(await auditOf(t)).toEqual([
      {
        action: 'money.currencies.set',
        object_kind: 'currencies',
        object_id: t.tenantId,
        detail: { changes: { codes: [[], ['SEK', 'EUR', 'USD']] } },
      },
    ]);
    expect(await eventsOf(t)).toEqual([{ topic: 'money.currencies.changed', payload: {} }]);
  });

  it('replaces the whole list; the audit holds the old and the new list', async () => {
    const { t, ctx } = await fresh();
    await setCurrencies(ctx, ['SEK', 'EUR']);
    await setCurrencies(ctx, ['NOK', 'SEK']);
    expect(await rowsOf(t)).toEqual([
      { code: 'NOK', position: 0 },
      { code: 'SEK', position: 1 },
    ]);
    const audit = await auditOf(t);
    expect(audit.at(-1)?.detail).toEqual({
      changes: {
        codes: [
          ['SEK', 'EUR'],
          ['NOK', 'SEK'],
        ],
      },
    });
    expect(await eventsOf(t)).toHaveLength(2);
  });

  it('allows the empty list', async () => {
    const { t, ctx } = await fresh();
    await setCurrencies(ctx, ['EUR']);
    expect(await setCurrencies(ctx, [])).toEqual([]);
    expect(await rowsOf(t)).toEqual([]);
    expect((await auditOf(t)).at(-1)?.detail).toEqual({ changes: { codes: [['EUR'], []] } });
  });

  it('writes nothing when the list is the stored one', async () => {
    const { t, ctx } = await fresh();
    await setCurrencies(ctx, ['EUR', 'SEK']);
    expect(await setCurrencies(ctx, ['EUR', 'SEK'])).toEqual(['EUR', 'SEK']);
    expect(await auditOf(t)).toHaveLength(1);
    expect(await eventsOf(t)).toHaveLength(1);
  });

  it('accepts 50 codes and refuses 51 (too_many)', async () => {
    const { t, ctx } = await fresh();
    const fifty = CURRENCY_CODES.slice(0, MAX_CURRENCIES);
    expect(fifty).toHaveLength(50);
    await setCurrencies(ctx, fifty);
    expect(await rowsOf(t)).toHaveLength(50);
    const more = CURRENCY_CODES.slice(0, MAX_CURRENCIES + 1);
    expect(await issuesOf(() => setCurrencies(ctx, more))).toEqual([
      { path: 'codes', code: 'too_many' },
    ]);
    expect(await rowsOf(t)).toHaveLength(50);
  });

  it('refuses an unknown code and a repeat, by index, and writes nothing', async () => {
    const { t, ctx } = await fresh();
    expect(await issuesOf(() => setCurrencies(ctx, ['EUR', 'QQQ', 'eur', 'EUR']))).toEqual([
      { path: 'codes.1', code: 'unknown_currency' },
      { path: 'codes.2', code: 'unknown_currency' },
      { path: 'codes.3', code: 'duplicate' },
    ]);
    expect(await rowsOf(t)).toEqual([]);
    expect(await auditOf(t)).toEqual([]);
    expect(await eventsOf(t)).toEqual([]);
  });
});

describe('usableCurrencies and enabledCurrencies after setCurrencies', () => {
  it('the list in its order, the base currency of the entity in front when missing', async () => {
    const { db, ctx } = await fresh();
    expect(await usableCurrencies(db)).toEqual(['USD']);
    await setCurrencies(ctx, ['NOK', 'EUR']);
    expect(await enabledCurrencies(db)).toEqual(['NOK', 'EUR']);
    expect(await usableCurrencies(db)).toEqual(['NOK', 'EUR']);
    await ensureDefaultEntity(db, actor, { name: 'Main', baseCurrency: 'SEK' });
    expect(await usableCurrencies(db)).toEqual(['SEK', 'NOK', 'EUR']);
    await setCurrencies(ctx, ['EUR', 'SEK']);
    expect(await usableCurrencies(db)).toEqual(['EUR', 'SEK']);
    await setCurrencies(ctx, []);
    expect(await enabledCurrencies(db)).toEqual([]);
    expect(await usableCurrencies(db)).toEqual(['SEK']);
  });

  it('another tenant list is not read', async () => {
    const a = await fresh();
    const b = await fresh();
    await setCurrencies(b.ctx, ['JPY']);
    expect(await enabledCurrencies(a.db)).toEqual([]);
    expect(await usableCurrencies(a.db)).toEqual(['USD']);
  });
});
