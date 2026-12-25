// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readAddress } from '../src/index.ts';
import { ACCEPTED, REFUSED } from './address-cases.ts';

describe('readAddress', () => {
  it('is tried with at least 60 addresses, none twice', () => {
    const all = [...ACCEPTED, ...REFUSED].map(([value]) => value);
    expect(all.length).toBeGreaterThanOrEqual(60);
    expect(new Set(all).size).toBe(all.length);
  });

  it.each(ACCEPTED)('accepts %j as %j: %s', (value, expected) => {
    expect(readAddress(value)).toEqual(expected);
  });

  it.each(REFUSED)('refuses %j: %s', (value) => {
    expect(readAddress(value)).toBeNull();
  });

  it('reads what it gave back the same way', () => {
    for (const [value] of ACCEPTED) {
      const address = readAddress(value);
      if (address?.kind === 'link') expect(readAddress(address.href)).toEqual(address);
    }
  });

  it('refuses what is no string', () => {
    for (const value of [undefined, null, 7, ['home'], { toString: () => 'home' }]) {
      expect(readAddress(value as unknown as string)).toBeNull();
    }
  });

  it('answers a huge value at once', () => {
    const start = performance.now();
    for (const c of ['a', 'a.', 'a-', ' ', '1', '[', '@']) {
      for (const scheme of ['', 'https://', 'mailto:', 'tel:']) {
        expect(readAddress(scheme + c.repeat(1_000_000))).toBeNull();
      }
    }
    expect(performance.now() - start).toBeLessThan(1_000);
  });
});
