// @vitest-environment node
// What a month end with accounts in two months does not change (Q41.118, Q41.123): whatever raises nothing is
// allowed, and the watchdog says what it said before unless two clocks are more than 24 hours apart.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { GuardInput } from '../src/guard.ts';
import { FAR_ZONES, monthEndInput, NEAR_ZONES, now, old } from './month-inputs.ts';
import { watchCases } from './run/guard.ts';

describe('what raises nothing at a month end', () => {
  it.each([21, 22, 23])('is allowed, with every basis: 200 inputs, seed %i', async (seed) => {
    let without = 0;
    await fc.assert(
      fc.property(monthEndInput([...NEAR_ZONES, ...FAR_ZONES]), (input) => {
        const [first] = input.changes as [GuardInput['changes'][0]];
        const changes = input.accounts.flatMap(({ id, platform, items }) =>
          items.flatMap(({ id: objectId, ours }) => {
            if (!ours) return [];
            const pause = {
              kind: 'set_status',
              objectId,
              planKey: null,
              status: 'paused',
            } as const;
            const one = {
              ...first,
              key: `${id} ${objectId}`,
              accountId: id,
              platform,
              action: pause,
            };
            const basis = { kind: 'safety', cause: 'total', at: input.now } as const;
            return [one, { ...one, action: { ...pause, status: 'removed' as const }, basis }];
          }),
        );
        for (const { verdict, reasons, worstCase: figures } of now.guardChanges({
          ...input,
          changes,
        })) {
          const isAllowed = verdict === 'allowed' && Array.isArray(reasons) && reasons.length === 0;
          if (!isAllowed) expect([verdict, reasons]).toEqual(['allowed', []]);
          if (figures === null) without += 1;
        }
      }),
      { numRuns: 200, seed },
    );
    expect(without).toBeGreaterThan(40);
  });
});

describe('watchSpend at a month end', () => {
  it.each([31, 32, 33, 34])(
    'up to 24 hours apart is as before; further apart never milder: 200 inputs, seed %i',
    async (seed) => {
      const seen = { paused: 0, near: 0, ok: 0, stricter: 0 };
      const RANK = { ok: 0, near: 1, pause: 2 };
      await fc.assert(
        fc.property(
          monthEndInput(NEAR_ZONES, false),
          monthEndInput(FAR_ZONES, false),
          fc.constantFrom(-1, 0, 0, 1000, 5000, 200_000),
          (near, far, above) => {
            const at = (input: GuardInput) => {
              // near what counts for the total in the code before: known and what could come in 15 minutes
              const loose = { ...input, total: { ...input.total, limitMinor: 1_000_000_000 } };
              const rate = Number(input.total.rates.EUR ?? 1);
              const counted = old.watchSpend(loose).map((verdict, n) => {
                const isEuro = input.accounts[n]?.currency === 'EUR';
                return Math.ceil(
                  (verdict.knownMinor + verdict.couldComeMinor) * (isEuro ? rate : 1),
                );
              });
              const limitMinor = Math.max(0, counted.reduce((a, b) => a + b, 0) + above);
              return { ...input, total: { ...input.total, limitMinor } };
            };
            const close = at(near);
            const verdicts = now.watchSpend(close);
            expect(verdicts).toStrictEqual(old.watchSpend(close));
            for (const { verdict } of verdicts) {
              if (verdict === 'pause') seen.paused += 1;
              else seen[verdict] += 1;
            }
            const apart = at(far);
            const [is, was] = [now.watchSpend(apart), old.watchSpend(apart)];
            for (const [n, { verdict }] of is.entries()) {
              const before = was[n]?.verdict ?? 'pause';
              const isMilder = !(RANK[verdict] >= RANK[before]);
              if (isMilder) expect(RANK[verdict]).toBeGreaterThanOrEqual(RANK[before]);
              if (verdict !== before) seen.stricter += 1;
            }
          },
        ),
        { numRuns: 200, seed },
      );
      expect(Math.min(...Object.values(seen))).toBeGreaterThan(0);
    },
  );

  it('gives the fixed cases of Amsterdam and New York the answers it gave before', () => {
    const cases = watchCases.filter(({ tags }) => tags.includes('two-months-near'));
    expect(cases.length).toBeGreaterThan(2);
    for (const { input, expected } of cases) expect(old.watchSpend(input)).toStrictEqual(expected);
  });
});
