// @vitest-environment node
// The money's view (contract section 14, step TADSS07d): one registration and no answer without it. What the
// types promise stands in `src/advertising/ports.type-cases.ts`, which `pnpm typecheck` holds.
import { readFileSync } from 'node:fs';
import type { Actor, TenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  type FundsViewPort,
  fundsView,
  registerFundsView,
} from '../../src/advertising/funds-view-port.ts';
import {
  AS_PUBLISHED,
  caseFundsView,
  caseTax,
  caseTotalChanged,
} from '../../src/advertising/ports.type-cases.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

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

/** The port of `caseFundsView`: it fits the type, and `pnpm typecheck` holds that. */
const fake = caseFundsView;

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
