// @vitest-environment node
// Broken data (Q41.116): `guardChanges` never throws, answers the same bytes in any order, holds no pause
// back and lets no start pass.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type GuardAccount,
  type GuardInput,
  type GuardVerdict,
  guardChanges,
} from '../src/guard.ts';
import { broken, deepFreeze, guardInput, shuffled } from './guard-inputs.ts';

const textOf = (input: GuardInput): string => JSON.stringify(guardChanges(input));

const seeds = fc.integer({ min: 1, max: 1 << 30 });

describe('broken values', () => {
  it.each([5, 6, 7, 8])(
    'never throw and give the same bytes in any order: 500 inputs, seed %i',
    async (seed) => {
      await fc.assert(
        fc.property(guardInput(), seeds, seeds, (input, pick, which) => {
          const bad = deepFreeze(broken(input, pick, which));
          const text = textOf(bad);
          const verdicts = JSON.parse(text) as GuardVerdict[];
          expect(verdicts.map(({ key }) => key)).toEqual(bad.changes.map(({ key }) => key));
          expect(textOf(shuffled(bad, pick))).toBe(text);
        }),
        { numRuns: 500, seed },
      );
    },
  );

  it('of every account hold back no pause of an item of ours, and let no start pass', async () => {
    const breaks: ((account: GuardAccount) => Partial<GuardAccount>)[] = [
      () => ({ timeZone: 'nowhere' }),
      () => ({ from: 'no day' }),
      () => ({ figuresReadAt: 'never' }),
      () => ({ limitMinor: Number.NaN }),
      () => ({ spentBeforeMinor: -1 }),
      ({ items }) => ({ items: [...items, ...items] }),
      ({ items }) => ({ items: items.map((item) => ({ ...item, dailyMinor: 0.5 })) }),
      ({ items }) => ({ items: items.map((item) => ({ ...item, edits: ['x'] })) }),
      ({ items }) => ({ items: items.map((item) => ({ ...item, endDay: '2027-02-30' })) }),
      () => ({ spend: [{ itemId: 'c', day: '2027-13-01', minor: 1 }] }),
    ];
    let seen = 0;
    await fc.assert(
      fc.property(guardInput(), fc.nat(breaks.length - 1), (input, n) => {
        const accounts = input.accounts.map((account) => ({
          ...account,
          mode: 'automatic' as const,
          ...breaks[n]?.(account),
        }));
        const start = { kind: 'set_status', planKey: null, status: 'active' } as const;
        const pauses = accounts.flatMap((account) =>
          account.items
            .filter(({ ours }) => ours)
            .flatMap(({ id }) =>
              (['active', 'paused'] as const).map((status) => ({
                key: status,
                accountId: account.id,
                platform: account.platform,
                action: { ...start, objectId: id, status },
                basis: { kind: 'policy', policyKey: 'k', policyVersion: 1, day: 'd' } as const,
                reason: { code: 'test', figures: {} },
              })),
            ),
        );
        for (const { key, verdict } of guardChanges({ ...input, accounts, changes: pauses })) {
          const wanted = key === 'paused' ? 'allowed' : 'refused';
          if (verdict !== wanted) expect(verdict).toBe(wanted);
          seen += 1;
        }
      }),
      { numRuns: 300, seed: 9 },
    );
    expect(seen).toBeGreaterThan(1000);
  });
});
