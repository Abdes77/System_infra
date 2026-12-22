// @vitest-environment node
// `managed.hardLimit` says that a platform can stop spending by itself. It is a second net and never a
// reason to look less closely (Q41.103, design 4.8): with any other value at any platform the guard, the
// watchdog and the worst case give the same bytes. `src` has no switch for it, so the module is replaced.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Capability, CAPABILITIES as REAL } from '../src/capabilities.ts';
import { worstCase } from '../src/funds.ts';
import { guardChanges } from '../src/guard.ts';
import type { AdsPlatform } from '../src/index.ts';
import { watchSpend } from '../src/watch.ts';
import { guardCases, watchCases } from './run/guard.ts';
import { spendCases } from './run/spend.ts';

type Table = Record<AdsPlatform, Capability>;
type HardLimit = Capability['managed']['hardLimit'];

const VALUES: HardLimit[] = ['cap', 'balance', null];
const PLATFORMS = Object.keys(REAL) as AdsPlatform[];

interface Asked {
  guardChanges: typeof guardChanges;
  watchSpend: typeof watchSpend;
  worstCase: typeof worstCase;
}

const answersOf = ({ guardChanges, watchSpend, worstCase }: Asked): string[] => [
  ...guardCases.map(({ input }) => JSON.stringify(guardChanges(input))),
  ...watchCases.map(({ input }) => JSON.stringify(watchSpend(input))),
  ...spendCases.map(({ input }) => JSON.stringify(worstCase(input))),
];
const expected = answersOf({ guardChanges, watchSpend, worstCase });

/** What is asked, loaded anew with every module under it and another table of capabilities. */
async function withTable(CAPABILITIES: Table): Promise<Asked> {
  vi.resetModules();
  vi.doMock('../src/capabilities.ts', () => ({ CAPABILITIES }));
  const { guardChanges } = await import('../src/guard.ts');
  const { watchSpend } = await import('../src/watch.ts');
  const { worstCase } = await import('../src/funds.ts');
  expect((await import('../src/capabilities.ts')).CAPABILITIES).toBe(CAPABILITIES);
  return { guardChanges, watchSpend, worstCase };
}

afterEach(() => {
  vi.doUnmock('../src/capabilities.ts');
  vi.resetModules();
});

describe('managed.hardLimit', () => {
  const others = PLATFORMS.flatMap((platform) =>
    VALUES.filter((value) => value !== REAL[platform].managed.hardLimit).map(
      (value) => [platform, value] as const,
    ),
  );

  it('has two other values at each platform', () => {
    expect(others).toHaveLength(12);
  });

  it.each(others)('of %s as %s changes no answer', async (platform, hardLimit) => {
    const now = REAL[platform];
    const loaded = await withTable({
      ...REAL,
      [platform]: { ...now, managed: { ...now.managed, hardLimit } },
    });
    expect(answersOf(loaded)).toStrictEqual(expected);
  });

  it('stands in a table that is read: a higher day factor in it changes answers', async () => {
    const higher = PLATFORMS.map((platform) => {
      const { spend, ...rest } = REAL[platform];
      return [platform, { ...rest, spend: { ...spend, dayPerMille: spend.dayPerMille + 100 } }];
    });
    const loaded = await withTable(Object.fromEntries(higher) as Table);
    const changed = answersOf(loaded).filter((answer, i) => answer !== expected[i]);
    expect(changed.length).toBeGreaterThan(100);
  });
});
