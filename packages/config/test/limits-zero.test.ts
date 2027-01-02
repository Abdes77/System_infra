// Finding J-2 of chain F: a limit of 0 means the same everywhere, none allowed. Every reader of a
// limit of the tenant is asked here with 0, with nothing and with a value it cannot take.
import { rolesPerUserLimit } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import {
  CONFIG_LIMIT_KEYS,
  configLimitsOf,
  FAIR_USE,
  fairUseOf,
  isLimitValue,
  limitOr,
  portalRolesPerUserLimit,
} from '../src/index.ts';

const readers: [key: string, read: (limits: Record<string, number>) => number | null][] = [
  ...(Object.keys(FAIR_USE) as (keyof typeof FAIR_USE)[])
    // Without the three switches, which hold no amount.
    .filter(
      (member) =>
        member !== 'limitsEnforce' && member !== 'limitsEnforceQuotas' && member !== 'aiOverage',
    )
    .map((member): (typeof readers)[number] => [
      FAIR_USE[member].key,
      (limits) => fairUseOf(limits)[member],
    ]),
  ...(Object.keys(CONFIG_LIMIT_KEYS) as (keyof typeof CONFIG_LIMIT_KEYS)[]).map(
    (member): (typeof readers)[number] => [
      CONFIG_LIMIT_KEYS[member],
      (limits) => configLimitsOf(limits)[member],
    ],
  ),
  // The readers of the server that hold a default of their own (AI requests, money entities, units).
  ['any.key', (limits) => limitOr(limits['any.key'], 7)],
  ['roles.perUser', rolesPerUserLimit],
  ['portal.rolesPerUser', portalRolesPerUserLimit],
];

describe('a limit of 0', () => {
  it.each(readers)('%s: 0 is zero, nothing is the default, and so is nonsense', (key, read) => {
    const unset = read({});
    expect(unset).not.toBe(0);
    expect(read({ [key]: 0 })).toBe(0);
    expect(read({ [key]: 1 })).toBe(1);
    for (const bad of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, null, '0']) {
      expect(read({ [key]: bad as number }), String(bad)).toBe(unset);
    }
  });

  it('counts by one rule', () => {
    expect([0, 1, Number.MAX_SAFE_INTEGER].every(isLimitValue)).toBe(true);
    expect([-0.5, -1, 2 ** 53, '1', null, undefined].some(isLimitValue)).toBe(false);
  });
});
