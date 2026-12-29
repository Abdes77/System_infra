// @vitest-environment node
// `capacityOf` and `accountLimit` against every case of `limit.json`, and against generated values.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CAPACITY_DEFAULTS } from '../../../src/advertising/capacity/defaults.ts';
import {
  accountLimit,
  capacityOf,
  capacitySchema,
} from '../../../src/advertising/capacity/limit.ts';
import {
  ADS_PLATFORMS,
  type BuiltAdsPlatform,
} from '../../../src/advertising/transport/platforms.ts';
import { limitCases } from './cases.ts';

const platforms = Object.keys(ADS_PLATFORMS) as BuiltAdsPlatform[];

describe('the cases of limit.json', () => {
  it.each(limitCases().map((one) => [one.id, one] as const))('%s', (_, one) => {
    const { setting, broken } = capacityOf(one.platform, one.stored);
    expect(setting).toEqual(one.setting);
    expect(accountLimit(setting)).toBe(one.limit);
    expect([...broken].sort()).toEqual([...one.broken].sort());
  });
});

describe('the schema of what staff may store', () => {
  it('takes a stored value of the cases exactly when no platform finds anything broken in it', () => {
    for (const { id, stored } of limitCases()) {
      if (stored === undefined) continue;
      const clean = platforms.every((platform) => capacityOf(platform, stored).broken.length === 0);
      expect([id, capacitySchema.safeParse(stored).success]).toEqual([id, clean]);
    }
  });

  it.each([null, [], 'x', { amazon: {} }, { google: { limit: 1 } }])('refuses %j', (value) => {
    expect(capacitySchema.safeParse(value).success).toBe(false);
  });
});

describe('what is named of a broken member', () => {
  it('is never a name that could be an id', () => {
    const stored = { google: { '00000000-0000-7000-8000-000000000001': true } };
    expect(capacityOf('google', stored).broken).toEqual(['google.?']);
  });

  it('gives each caller a setting of its own', () => {
    capacityOf('tiktok', undefined).setting.accounts = 1;
    expect(capacityOf('tiktok', undefined).setting.accounts).toBe(
      CAPACITY_DEFAULTS.tiktok.accounts,
    );
  });
});

describe('any stored value', () => {
  const member = fc.oneof(
    fc.anything(),
    fc.integer({ min: -10, max: 2_000_000 }),
    fc.boolean(),
    fc.array(fc.oneof(fc.uuid(), fc.string()), { maxLength: 3 }),
  );
  const row = fc.oneof(
    fc.anything(),
    fc.record(
      {
        on: member,
        accounts: member,
        forms: member,
        dailyRequests: member,
        perAccountDaily: member,
        passes: member,
      },
      { requiredKeys: [] },
    ),
  );
  const stored = fc.oneof(
    fc.anything(),
    fc.dictionary(fc.oneof(fc.constantFrom(...platforms), fc.string()), row),
  );

  it('never throws and gives a whole number from 0', async () => {
    await fc.assert(
      fc.property(fc.constantFrom(...platforms), stored, (platform, value) => {
        const { setting } = capacityOf(platform, value);
        const limit = accountLimit(setting);
        expect(Number.isInteger(limit) && limit >= 0).toBe(true);
      }),
      { seed: 4122, numRuns: 1000 },
    );
  });
});
