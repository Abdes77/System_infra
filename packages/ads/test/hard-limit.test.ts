// @vitest-environment node
// `managed.hardLimit` says that a platform can stop spending by itself. It is a second net and never a
// reason to look less closely (Q41.103, design 4.8): with any other value at any platform the guard, the
// watchdog and the worst case give the same bytes. `src` has no switch for it, so the module is replaced.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Capability } from '../src/capabilities.ts';
import type { AdsPlatform } from '../src/index.ts';
import * as real from '../src/index.ts';
import { guardCases, watchCases } from './run/guard.ts';
import { spendCases } from './run/spend.ts';

type Table = Record<AdsPlatform, Capability>;
type HardLimit = Capability['managed']['hardLimit'];

const VALUES: HardLimit[] = ['cap', 'balance', null];
const PLATFORMS = Object.keys(real.CAPABILITIES) as AdsPlatform[];

const answersOf = ({ guardChanges, watchSpend, worstCase }: typeof real): string[] => [
  ...guardCases.map(({ input }) => JSON.stringify(guardChanges(input))),
  ...watchCases.map(({ input }) => JSON.stringify(watchSpend(input))),
  ...spendCases.map(({ input }) => JSON.stringify(worstCase(input))),
];
const expected = answersOf(real);

/** The package loaded anew, every module of it, with another table of capabilities. */
async function withTable(CAPABILITIES: Table): Promise<typeof real> {
  vi.resetModules();
  vi.doMock('../src/capabilities.ts', () => ({ CAPABILITIES }));
  const loaded = await import('../src/index.ts');
  expect(loaded.CAPABILITIES).toBe(CAPABILITIES);
  return loaded;
}

afterEach(() => {
  vi.doUnmock('../src/capabilities.ts');
  vi.resetModules();
});

describe('managed.hardLimit', () => {
  const others = PLATFORMS.flatMap((platform) =>
    VALUES.filter((value) => value !== real.CAPABILITIES[platform].managed.hardLimit).map(
      (value) => [platform, value] as const,
    ),
  );

  it('has two other values at each platform', () => {
    expect(others).toHaveLength(12);
  });

  it.each(others)('of %s as %s changes no answer', async (platform, hardLimit) => {
    const now = real.CAPABILITIES[platform];
    const loaded = await withTable({
      ...real.CAPABILITIES,
      [platform]: { ...now, managed: { ...now.managed, hardLimit } },
    });
    expect(answersOf(loaded)).toStrictEqual(expected);
  });

  it('stands in a table that is read: a higher day factor in it changes answers', async () => {
    const higher = PLATFORMS.map((platform) => {
      const { spend, ...rest } = real.CAPABILITIES[platform];
      return [platform, { ...rest, spend: { ...spend, dayPerMille: spend.dayPerMille + 100 } }];
    });
    const loaded = await withTable(Object.fromEntries(higher) as Table);
    const changed = answersOf(loaded).filter((answer, i) => answer !== expected[i]);
    expect(changed.length).toBeGreaterThan(100);
  });
});
