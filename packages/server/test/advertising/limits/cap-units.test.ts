// @vitest-environment node
// Contract section 13 (step TADSS07d): the unit of a platform's limit is confirmed only while its filler says
// exactly `true`, asked anew each time.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type CapUnits,
  capUnitsConfirmed,
  registerCapUnits,
} from '../../../src/advertising/limits/cap-units.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

let undo: (() => void)[] = [];
const fill = (confirmed: () => unknown, platform: 'google' | 'meta' = 'meta') => {
  const away = registerCapUnits(platform, { confirmed } as CapUnits);
  undo.push(away);
  return away;
};
const noted = vi.fn();
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(noted);
});
afterEach(() => {
  for (const one of undo) one();
  undo = [];
  vi.restoreAllMocks();
  noted.mockReset();
});

describe('capUnitsConfirmed', () => {
  it('is false without a filler, and one platform says nothing of another', async () => {
    expect(await capUnitsConfirmed('meta')).toBe(false);
    fill(async () => true, 'google');
    expect(await capUnitsConfirmed('google')).toBe(true);
    expect(await capUnitsConfirmed('meta')).toBe(false);
    expect(noted).not.toHaveBeenCalled();
  });

  it.each([
    ['false', false],
    ['undefined', undefined],
    ['null', null],
    ['1', 1],
    ['a text', 'true'],
    ['an object', { confirmed: true }],
  ])('is false for %s', async (_, answer) => {
    fill(async () => answer);
    expect(await capUnitsConfirmed('meta')).toBe(false);
  });

  it.each([
    ['throws', () => Promise.reject(new Error('SECRET'))],
    [
      'throws at once',
      () => {
        throw new Error('SECRET');
      },
    ],
  ])('is false for one that %s, and staff hear of it without its text', async (_, confirmed) => {
    fill(confirmed);
    expect(await capUnitsConfirmed('meta')).toBe(false);
    expect(noted.mock.calls).toEqual([
      ['ads.our_mistake', { where: 'cap_units', platform: 'meta', error: 'Error' }],
    ]);
  });

  it('asks anew each time: true, then false, then true in one run', async () => {
    const answers = [true, false, true];
    fill(async () => answers.shift());
    const heard: boolean[] = [];
    for (let n = 0; n < 4; n += 1) heard.push(await capUnitsConfirmed('meta'));
    expect(heard).toEqual([true, false, true, false]);
  });

  it('has one filler for each platform', async () => {
    const away = fill(async () => false);
    expect(() => fill(async () => true)).toThrow('registerCapUnits: meta has one already');
    expect(await capUnitsConfirmed('meta')).toBe(false);
    away();
    fill(async () => true);
    away();
    expect(await capUnitsConfirmed('meta')).toBe(true);
  });
});
