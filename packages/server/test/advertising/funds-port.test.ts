// @vitest-environment node
// Q41.1102: the funds port holds the text of design 14.8 (TADY's Q41.523), and is one registration.
import { readFileSync } from 'node:fs';
import { closeConnections } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { type FundsPort, fundsPort, registerFundsPort } from '../../src/advertising/funds-port.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const INTERFACE = `
/** TADY gives it, TADS takes it: packages/server/src/advertising/funds-port.ts, word for word in both; the later merged keeps one. */
export interface FundsPort {
  /** Inside the claim's transaction. received: 'received' + 'adjusted' + 'absorbed' less 'refunded' and 'disputed', without fee and tax. */
  view(tx: TenantWriteTx): Promise<{ receivedMinor: number; currency: string } | null>;
  /** Starts or changes the monthly collection. The higher budget holds only when \`paid\`. */
  setBudget(db: TenantDb, actor: Actor, input: { budgetMinor: number; currency: string }): Promise<
    | { ok: true; paid: boolean; chargeMinor: number; paymentUrl: string | null }
    | { ok: false; reason: 'fee_not_set' | 'no_customer' | 'currency' }>;
  summary(db: TenantDb): Promise<{ leftMinor: number; feeMinor: number; feeBp: number; nextChargeOn: string | null; nextChargeMinor: number } | null>;
  stop(db: TenantDb, actor: Actor, input: { refundNow: boolean }): Promise<void>;
  /** Settled spending of a managed account's day; the same day again books only the difference. */
  bookSpend(tx: TenantWriteTx, input: { accountId: string; day: string; spendMinor: number; currency: string }): Promise<void>;
}`;
const REGISTER = 'export function registerFundsPort(port: FundsPort): void';
const GIVE = 'export function fundsPort(): FundsPort | null';

/** Without white space, commas and semicolons, which the formatter moves. */
const bare = (text: string) => text.replace(/[\s,;]/g, '');
const read = (path: string) =>
  readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8');

const port = (): FundsPort => ({
  view: async () => null,
  setBudget: async () => ({ ok: false, reason: 'fee_not_set' }),
  summary: async () => null,
  stop: async () => {},
  bookSpend: async () => {},
});

describe('the funds port', () => {
  it('is the text of design 14.8', () => {
    const design = read('docs/design/part-41.md').split('### 14.8 ')[1] as string;
    const block = design.slice(design.indexOf('/** TADY gives it'), design.indexOf('/** TADS:'));
    expect(bare(block)).toBe(bare(`${INTERFACE}\n${REGISTER};\n${GIVE};`));
  });

  it('holds that text', () => {
    const source = bare(read('packages/server/src/advertising/funds-port.ts'));
    for (const text of [INTERFACE, `${REGISTER} {`, `${GIVE} {`]) {
      expect(source).toContain(bare(text));
    }
  });

  it('answers null, then what was registered last', () => {
    expect(fundsPort()).toBeNull();
    const first = port();
    registerFundsPort(first);
    expect(fundsPort()).toBe(first);
    const second = port();
    registerFundsPort(second);
    expect(fundsPort()).toBe(second);
  });
});
