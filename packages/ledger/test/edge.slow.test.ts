// @vitest-environment node
// T18PS10: the timing probes of @erp/ledger. Slow files are collected only with ERP_SLOW_TESTS=1
// (`ERP_SLOW_TESTS=1 pnpm test packages/ledger/test/edge.slow.test.ts`).
import { describe, expect, it } from 'vitest';
import { ACCOUNT_ROLES, checkChart, parseSie, type SieExport, writeSie4 } from '../src/index.ts';
import { int, random } from './helpers/random.ts';
import { SMALL } from './sie/fixtures.ts';

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** An export with `trans` (a multiple of 4) `#TRANS` lines in vouchers of four, with objects and texts. */
function bigExport(trans: number): SieExport {
  const accounts = ['1910', '1930', '2611', '3001', '5010'];
  const vouchers: SieExport['vouchers'] = [];
  for (let v = 0; v * 4 < trans; v++) {
    const a = 100 + v * 7;
    const b = 1 + ((v * 13) % 10_000);
    vouchers.push({
      series: v % 3 === 0 ? 'B 2' : 'A',
      number: String(v + 1),
      date: `2026-${pad2(1 + (v % 12))}-${pad2(1 + (v % 28))}`,
      text: `Verifikation ${v} "å" \\ ö`,
      lines: [a, -a, b, -b].map((amount, k) => ({
        account: accounts[(v + k) % accounts.length] as string,
        amount,
        costCenter: k === 0 ? '100' : null,
        project: k === 1 ? 'P 1' : null,
        text: k === 2 ? `rad ${v}` : null,
      })),
    });
  }
  return {
    ...structuredClone(SMALL),
    dimensions: [
      { dim: 1, name: 'Kostnadsställe' },
      { dim: 6, name: 'Projekt' },
    ],
    objects: [
      { dim: 1, code: '100', name: 'Sälj' },
      { dim: 6, code: 'P 1', name: 'Projekt 1' },
    ],
    vouchers,
  };
}

describe('timing of @erp/ledger', () => {
  it('checkChart checks 2,000 accounts within 1,000 ms', { timeout: 60_000 }, () => {
    const kinds = [
      ['asset', 'bs.assets.cash'],
      ['liability', 'bs.liabilities.other_current'],
      ['equity', 'bs.equity.capital'],
      ['income', 'pl.revenue'],
      ['expense', 'pl.external'],
    ] as const;
    const accounts = Array.from({ length: 2000 }, (_, i) => {
      const [kind, reportLine] = kinds[i % kinds.length] as (typeof kinds)[number];
      return { number: String(1000 + i), kind, reportLine };
    });
    const numberOf = (kind: string): string =>
      (accounts.find((a) => a.kind === kind) as { number: string }).number;
    const roles = Object.fromEntries(
      ACCOUNT_ROLES.map((r) => [r.key, numberOf(r.kinds[0] as string)]),
    );
    const taxAccounts = Object.fromEntries(
      Array.from({ length: 200 }, (_, i) => [`T${i}`, { output: String(1001 + 5 * (i % 400)) }]),
    );
    const start = performance.now();
    const issues = checkChart({ accounts, roles, taxAccounts });
    const ms = performance.now() - start;
    expect(issues).toEqual([]);
    expect(ms).toBeLessThan(1000);
  });

  it('writes and parses an SIE file of 100,000 #TRANS lines within 5 s in all', {
    timeout: 60_000,
  }, () => {
    const x = bigExport(100_000);
    const start = performance.now();
    const bytes = writeSie4(x);
    const r = parseSie(bytes);
    const ms = performance.now() - start;
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.file.vouchers).toHaveLength(25_000);
      expect(r.file.vouchers.reduce((n, v) => n + v.lines.length, 0)).toBe(100_000);
      expect(r.file.vouchers).toEqual(x.vouchers);
    }
    expect(ms).toBeLessThan(5000);
  });

  it('parses 1 MB of random bytes within 5 s', { timeout: 60_000 }, () => {
    const next = random(0x51e10);
    const bytes = new Uint8Array(1024 * 1024);
    for (let i = 0; i < bytes.length; i++) bytes[i] = int(next, 0, 255);
    const start = performance.now();
    const r = parseSie(bytes);
    const ms = performance.now() - start;
    expect(r.ok).toBe(false);
    expect(ms).toBeLessThan(5000);
  });
});
