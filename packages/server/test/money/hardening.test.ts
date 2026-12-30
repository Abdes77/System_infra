// The hardening pass of track T14E (step T14ES12, docs/design/part-14.md section 5): repairs found
// by reading the money path as an attacker and as a careless caller, each with the case that failed
// before it, and the procedure tables of design 4.3 and P10 held against the contract for all sixteen.
//
// - A currency list over the limit is refused with the one issue `too_many`: its members are not
//   judged one by one, so a request of thousands of codes is not answered with thousands of issues.
// - `rateSourceFor` refuses a tenant handle of another tenant than the one asked for, before any
//   read: such a source would answer the other tenant's manual rates as the asked tenant's.
// - The twelve `money.*` procedures of design 4.3 and the four `money.packs.*` of P10 have the
//   feature, the grant and the effect of their design row.

import { contract, eachProcedure, type ProcedureMeta } from '@erp/api-contract';
import { getTenantDb, type TenantDb, type TestTenant, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import { MAX_CURRENCIES, setCurrencies } from '../../src/money/currencies.ts';
import type { MoneyCallContext } from '../../src/money/entities.ts';
import { setRate } from '../../src/money/manual-rates.ts';
import { clearReferenceRateCache, rateSourceFor } from '../../src/money/rates.ts';
import { fakePlatform } from './fakes.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.restoreAllMocks();
});

const actor = { userId: newId(), staffId: null, requestId: 'test.money.hardening' };
const tenants: TestTenant[] = [];

async function fresh(): Promise<{ t: TestTenant; db: TenantDb; ctx: MoneyCallContext }> {
  const t = await createTestTenant();
  tenants.push(t);
  const db = getTenantDb(t.tenantId);
  return { t, db, ctx: { db, actor, tenant: { id: t.tenantId, name: 'Workspace' }, limits: {} } };
}

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

const admin = <T = Record<string, unknown>>(t: TestTenant, text: string, params: unknown[] = []) =>
  inTenant('admin', t.target, t.tenantId, (c) => c.query(text, params)) as Promise<T[]>;

/** `{ path, code }` of the ValidationError `fn` rejects with. */
const issuesOf = (fn: () => Promise<unknown>) =>
  fn().then(
    () => 'no error was thrown',
    (e: unknown) =>
      e instanceof ValidationError ? e.issues.map(({ path, code }) => ({ path, code })) : e,
  );

describe('setCurrencies: a list over the limit', () => {
  it('is refused with the one issue too_many, however many unknown codes or repeats it holds', async () => {
    const { t, ctx } = await fresh();
    const unknown = Array.from({ length: 5_000 }, () => 'QQQ');
    expect(await issuesOf(() => setCurrencies(ctx, unknown))).toEqual([
      { path: 'codes', code: 'too_many' },
    ]);
    const repeats = Array.from({ length: MAX_CURRENCIES + 1 }, () => 'EUR');
    expect(await issuesOf(() => setCurrencies(ctx, repeats))).toEqual([
      { path: 'codes', code: 'too_many' },
    ]);
    // Nothing was written: no row, no audit row, no event.
    expect(await admin(t, 'select code from tenant.currencies')).toEqual([]);
    expect(
      await admin(t, `select 1 from tenant.audit_log where action = 'money.currencies.set'`),
    ).toEqual([]);
    expect(
      await admin(t, `select 1 from tenant.outbox where topic = 'money.currencies.changed'`),
    ).toEqual([]);
  });

  it('within the limit still names each refused member by index (the control)', async () => {
    const { ctx } = await fresh();
    expect(await issuesOf(() => setCurrencies(ctx, ['EUR', 'QQQ', 'EUR']))).toEqual([
      { path: 'codes.1', code: 'unknown_currency' },
      { path: 'codes.2', code: 'duplicate' },
    ]);
  });
});

describe('rateSourceFor: the tenant handle', () => {
  it("refuses a handle of another tenant before reading it, so B's manual rate never answers for A", async () => {
    const a = await fresh();
    const b = await fresh();
    await setRate(b.ctx, { base: 'USD', quote: 'SEK', day: '2026-01-05', rate: '99' });
    clearReferenceRateCache();
    const fake = fakePlatform();
    let reads = 0;
    const bRead: TenantDb = {
      tenantId: b.t.tenantId,
      read: (fn) => {
        reads += 1;
        return b.db.read(fn);
      },
    };
    expect(() => rateSourceFor(a.t.tenantId, { db: bRead, platform: fake.api })).toThrow(
      /not of the asked tenant/,
    );
    expect(reads).toBe(0);

    // The controls: A's own source (its handle, or none) has no manual rate; B's own has the 99.
    const day = { from: 'USD', to: 'SEK', day: '2026-01-06', rateType: 'spot' };
    expect(await rateSourceFor(a.t.tenantId, { db: a.db, platform: fake.api }).rateOn(day)).toBe(
      null,
    );
    expect(await rateSourceFor(a.t.tenantId, { platform: fake.api }).rateOn(day)).toBe(null);
    expect(
      (await rateSourceFor(b.t.tenantId, { db: bRead, platform: fake.api }).rateOn(day))?.rate,
    ).toBe('99');
    expect(reads).toBe(1);
  });
});

/** Design 4.3, row by row: feature, grant (`customize` for "admin"), effect. */
const DESIGN_4_3: [string, string, 'customize' | undefined, 'read' | 'change'][] = [
  ['money.context', 'core', undefined, 'read'],
  ['money.entities.list', 'money.entities', 'customize', 'read'],
  ['money.entities.create', 'money.entities', 'customize', 'change'],
  ['money.entities.update', 'money.entities', 'customize', 'change'],
  ['money.entities.setArchived', 'money.entities', 'customize', 'change'],
  ['money.entities.setDefault', 'money.entities', 'customize', 'change'],
  ['money.currencies.list', 'money.currencies', undefined, 'read'],
  ['money.currencies.set', 'money.currencies', 'customize', 'change'],
  ['money.rates.table', 'money.currencies', undefined, 'read'],
  ['money.rates.list', 'money.currencies', 'customize', 'read'],
  ['money.rates.set', 'money.currencies', 'customize', 'change'],
  ['money.rates.remove', 'money.currencies', 'customize', 'change'],
];

/** Design P10, the country packs in a workspace (track T14K). */
const P10_PACKS: typeof DESIGN_4_3 = [
  ['money.packs.list', 'money.packs', undefined, 'read'],
  ['money.packs.status', 'money.packs', undefined, 'read'],
  ['money.packs.defaults', 'money.packs', undefined, 'read'],
  ['money.packs.apply', 'money.packs', 'customize', 'change'],
];

describe('the sixteen money procedures of design 4.3 and P10', () => {
  const metas = new Map<string, ProcedureMeta>();
  eachProcedure(contract, (path, p) => {
    metas.set(path.join('.'), (p as unknown as { '~orpc': { meta: ProcedureMeta } })['~orpc'].meta);
  });

  it('are exactly the money.* procedures of design 4.3 and P10 (none of T14F and T14N in this track)', () => {
    const own = [...metas.keys()].filter(
      (path) => path.startsWith('money.') && !path.startsWith('money.numbering.'),
    );
    expect(own.sort()).toEqual([...DESIGN_4_3, ...P10_PACKS].map(([path]) => path).sort());
  });

  it.each([...DESIGN_4_3, ...P10_PACKS])(
    '%s has feature %s, grant %s and effect %s',
    (path, feature, grant, effect) => {
      const meta = metas.get(path);
      expect(meta?.scope).toBe('tenant');
      expect(meta?.feature).toBe(feature);
      expect(meta?.grant).toBe(grant);
      expect(meta?.effect).toBe(effect);
    },
  );
});
