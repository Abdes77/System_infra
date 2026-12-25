// @vitest-environment node
// The money's view (contract section 14, step TADSS07d): one registration and no answer without it. What the
// types promise stands in `src/advertising/ports.type-cases.ts`, which `pnpm typecheck` holds.
import { readFileSync } from 'node:fs';
import type { Actor, TenantDb } from '@erp/db';
import { afterEach, describe, expect, it } from 'vitest';
import {
  type FundsCharge,
  type FundsQuote,
  type FundsViewPort,
  fundsView,
  registerFundsView,
} from '../../src/advertising/funds-view-port.ts';
import { AS_PUBLISHED, caseTax, caseTotalChanged } from '../../src/advertising/ports.type-cases.ts';

let undo: (() => void)[] = [];
const register = (port: FundsViewPort) => {
  const away = registerFundsView(port);
  undo.push(away);
  return away;
};
afterEach(() => {
  for (const one of undo) one();
  undo = [];
});

const db = { tenantId: 't' } as TenantDb;
const actor: Actor = { userId: 'u', staffId: null, requestId: 'r' };

/** The least that fits the type: 15 % fee, 10 % tax, one charge that is kept until it is paid. */
function fake({ tax = 0.1, card = true }: { tax?: number; card?: boolean } = {}) {
  const totalOf = (budgetMinor: number) => Math.round(budgetMinor * 1.15 * (1 + tax));
  let taken = 0;
  const port: FundsViewPort = {
    quote: async (_, { budgetMinor, currency }): Promise<FundsQuote> => ({
      ok: true,
      kind: 'first',
      mediaMinor: budgetMinor,
      feeMinor: Math.round(budgetMinor * 0.15),
      feeBp: 1_500,
      taxMinor: totalOf(budgetMinor) - Math.round(budgetMinor * 1.15),
      taxUnknown: null,
      totalMinor: totalOf(budgetMinor),
      currency,
    }),
    setBudgetUpTo: async (_, __, { budgetMinor, maxTotalMinor }): Promise<FundsCharge> => {
      const totalMinor = totalOf(budgetMinor);
      const page = { chargeMinor: totalMinor, taxMinor: null, paymentUrl: 'https://pay.test/1' };
      if (maxTotalMinor === null || !card) return { ok: true, paid: false, ...page };
      if (totalMinor > maxTotalMinor) return { ok: false, reason: 'total_changed', totalMinor };
      taken += totalMinor;
      return { ok: true, paid: true, chargeMinor: totalMinor, taxMinor: 0, paymentUrl: null };
    },
    openCharge: async () => null,
  };
  return { port, taken: () => taken };
}

describe('the view of the money', () => {
  it('is null until somebody registers it, and again when it is taken away', () => {
    expect(fundsView()).toBeNull();
    const { port } = fake();
    const away = register(port);
    expect(fundsView()).toBe(port);
    away();
    expect(fundsView()).toBeNull();
  });

  it('is registered once: a second one throws and changes nothing', () => {
    const { port } = fake();
    const away = register(port);
    expect(() => registerFundsView(fake().port)).toThrow('registerFundsView: there is one already');
    expect(() => registerFundsView(port)).toThrow();
    expect(fundsView()).toBe(port);
    // One that is gone takes nobody else's away.
    away();
    const next = fake().port;
    register(next);
    away();
    expect(fundsView()).toBe(next);
  });

  it('lets a caller hand the total of the quote back, and nothing above it is taken', async () => {
    const { port, taken } = fake();
    register(port);
    const budget = { budgetMinor: 10_000, currency: 'USD' };
    const quote = await fundsView()?.quote(db, budget);
    if (!quote?.ok) throw new Error('no quote');
    expect(quote.totalMinor).toBe(12_650);
    const set = (maxTotalMinor: number | null) =>
      fundsView()?.setBudgetUpTo(db, actor, { ...budget, maxTotalMinor });
    const less = { ok: false, reason: 'total_changed', totalMinor: 12_650 };
    expect(await set((quote.totalMinor ?? 0) - 1)).toEqual(less);
    expect(await set(null)).toMatchObject({ paid: false, paymentUrl: 'https://pay.test/1' });
    expect(taken()).toBe(0);
    expect(await set(quote.totalMinor)).toMatchObject({ paid: true, chargeMinor: 12_650 });
    expect(taken()).toBe(12_650);
  });
});

describe('the types', () => {
  it('are the published form where an answer is handed on', () => {
    expect(AS_PUBLISHED).toEqual({ need: true, openCharge: true, because: true });
  });

  it('stay in src, with their refused lines', () => {
    const path = '../../src/advertising/ports.type-cases.ts';
    const text = readFileSync(new URL(path, import.meta.url), 'utf8');
    expect(text.match(/^\s*\/\/ @ts-expect-error/gm)).toHaveLength(9);
    // The refused ones are among them: a case that is taken out is missed here.
    expect(caseTax()).toHaveLength(5);
    expect(caseTotalChanged()).toHaveLength(3);
  });
});
