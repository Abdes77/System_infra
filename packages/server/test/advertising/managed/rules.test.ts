// The rules per platform (Q41.1203), cell by cell, and the numbers migration 4121 repeats.
import { readFileSync } from 'node:fs';
import { CAPABILITIES } from '@erp/ads';
import { describe, expect, it } from 'vitest';
import { PLATFORM_RULES } from '../../../src/advertising/managed/rules.ts';

const SQL = readFileSync(
  new URL('../../../../db/migrations/platform/4121_ads_slots.sql', import.meta.url),
  'utf8',
);
const COLUMNS = [
  'identity',
  'readBack',
  'billingBy',
  'passesBillingId',
  'extra',
  'closes',
  'reusable',
  'slots',
] as const;
const slots = (active: number, perWeek: number) => ({ active, perWeek });
const BY_ID = 'staff_unless_billing_id';

describe('the rules per platform', () => {
  // identity, readBack, billingBy, passesBillingId, extra, closes, reusable, slots
  it.each([
    ['google', 'none', false, BY_ID, true, null, 'staff', true, slots(50, 15)],
    ['meta', 'before_creating', false, BY_ID, true, null, 'staff', false, slots(5, 5)],
    ['microsoft', 'none', true, 'staff', false, null, 'leave', false, slots(20, 20)],
    [
      'tiktok',
      'after_creating',
      false,
      'deposit',
      false,
      'smart_plus',
      'api',
      false,
      slots(1000, 100),
    ],
    ['linkedin', 'before_creating', false, 'staff', true, null, 'later', false, slots(1000, 25)],
  ] as const)('%s', (platform, ...cells) => {
    expect(PLATFORM_RULES[platform]).toStrictEqual(
      Object.fromEntries(COLUMNS.map((column, i) => [column, cells[i]])),
    );
  });

  it('agrees with the kernel on the platforms, the identity and the balance', () => {
    const kernel = Object.entries(CAPABILITIES).filter(([platform]) => platform !== 'amazon');
    expect(Object.keys(PLATFORM_RULES).sort()).toEqual(kernel.map(([platform]) => platform).sort());
    const differences = kernel.flatMap(([platform, { managed }]) => {
      const rule = PLATFORM_RULES[platform as keyof typeof PLATFORM_RULES];
      const found: string[] = [];
      if ((rule.identity !== 'none') !== managed.needsIdentity) {
        found.push(
          `${platform}: identity ${rule.identity}, needsIdentity ${managed.needsIdentity}`,
        );
      }
      if ((rule.billingBy === 'deposit') !== (managed.hardLimit === 'balance')) {
        found.push(`${platform}: billingBy ${rule.billingBy}, hardLimit ${managed.hardLimit}`);
      }
      return found;
    });
    expect(differences).toEqual([]);
  });

  it('has these five platforms, the ones the slots table allows', () => {
    const check = /check \(platform in \(([^)]*)\)\)/.exec(SQL)?.[1] ?? '';
    expect(Object.keys(PLATFORM_RULES)).toEqual([...check.matchAll(/'(\w+)'/g)].map((m) => m[1]));
  });

  it('slots and reusable equal the constants of 4121', () => {
    const defaults = /v_defaults pg_catalog\.jsonb := '([^']*)'/.exec(SQL)?.[1] ?? '';
    const reusable = /v_reusable [^:]*:= p_platform in \(([^)]*)\)/.exec(SQL)?.[1] ?? '';
    const rules = Object.entries(PLATFORM_RULES);
    expect(JSON.parse(defaults)).toEqual(Object.fromEntries(rules.map(([p, r]) => [p, r.slots])));
    expect([...reusable.matchAll(/'(\w+)'/g)].map((m) => m[1])).toEqual(
      rules.filter(([, r]) => r.reusable).map(([p]) => p),
    );
  });

  it('cannot be changed', () => {
    expect(Object.isFrozen(PLATFORM_RULES)).toBe(true);
    for (const rule of Object.values(PLATFORM_RULES)) {
      expect(Object.isFrozen(rule)).toBe(true);
      expect(Object.isFrozen(rule.slots)).toBe(true);
    }
  });
});
