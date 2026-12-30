// @vitest-environment node
// Contract section 12, "Which protection" (step TADSS07d): the prepaid balance of an account as its filler says
// it. What nobody can say is null, never 0 and never the answer of before.
import type { TenantDb, TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type BalanceFiller,
  readBalance,
  refreshBalance,
  registerBalance,
} from '../../../src/advertising/limits/balance.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const tenantId = newId();
const db = { tenantId } as TenantDb;
const tx = { tenantId } as TenantWriteTx;
const tiktok = { id: 'a4', platform: 'tiktok' } as const;
const AT = '2027-02-10T12:00:00.000Z';

let undo: (() => void)[] = [];
const fill = (over: { read?: () => unknown; refresh?: BalanceFiller['refresh'] }) => {
  const away = registerBalance('tiktok', {
    read: async () => null,
    refresh: async () => {},
    ...over,
  } as BalanceFiller);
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

describe('readBalance', () => {
  it('is null without a filler, and for another platform than the filled one', async () => {
    expect(await readBalance(db, tiktok)).toBeNull();
    fill({ read: async () => ({ leftMinor: 5, askedAt: AT }) });
    expect(await readBalance(db, { id: 'a1', platform: 'google' })).toBeNull();
    expect(noted).not.toHaveBeenCalled();
  });

  it('gives the amount and the instant it was asked for, of the account it is asked about', async () => {
    const read = vi.fn(async () => ({ leftMinor: 0, askedAt: AT, raw: 'SECRET' }));
    fill({ read });
    // An empty balance is an answer, and nothing else of it goes on.
    expect(await readBalance(db, tiktok)).toEqual({ leftMinor: 0, askedAt: AT });
    expect(read.mock.calls).toEqual([[db, 'a4']]);
  });

  it.each([
    ['null', null, 0],
    ['undefined', undefined, 0],
    ['false', false, 1],
    ['no amount', { askedAt: AT }, 1],
    ['a fraction', { leftMinor: 0.5, askedAt: AT }, 1],
    ['less than nothing', { leftMinor: -1, askedAt: AT }, 1],
    ['a text', { leftMinor: '5', askedAt: AT }, 1],
    ['no instant', { leftMinor: 5 }, 1],
    ['a day', { leftMinor: 5, askedAt: '2027-02-10' }, 1],
    ['an instant of no zone', { leftMinor: 5, askedAt: '2027-02-10T12:00:00' }, 1],
    ['no real instant', { leftMinor: 5, askedAt: 'soon' }, 1],
  ])('is null for %s', async (_, answer, times) => {
    fill({ read: async () => answer });
    expect(await readBalance(db, tiktok)).toBeNull();
    // Each mistake is its line and one alarm.
    const names = noted.mock.calls.map(([name]) => name);
    expect(names).toEqual(times === 0 ? [] : ['ads.our_mistake', 'ads.alarm']);
  });

  it('is null for one that throws, and staff hear of it without its text', async () => {
    fill({ read: () => Promise.reject(new TypeError('SECRET')) });
    expect(await readBalance(db, tiktok)).toBeNull();
    const at = { tenantId, platform: 'tiktok', accountId: 'a4' };
    expect(noted.mock.calls).toEqual([
      ['ads.our_mistake', { where: 'balance', ...at, error: 'TypeError' }],
      ['ads.alarm', { code: 'our_mistake', ...at }],
    ]);
  });

  it('asks anew each time: known, not known, known in one run', async () => {
    const known = { leftMinor: 7, askedAt: AT };
    const answers = [known, null, known];
    fill({ read: async () => answers.shift() });
    expect([
      await readBalance(db, tiktok),
      await readBalance(db, tiktok),
      await readBalance(db, tiktok),
    ]).toEqual([known, null, known]);
  });
});

describe('refreshBalance', () => {
  it('hands the transaction on, as often as it is called; without a filler it does nothing', async () => {
    await refreshBalance(tx, tiktok);
    const refresh = vi.fn(async () => {});
    fill({ refresh });
    await refreshBalance(tx, tiktok);
    await refreshBalance(tx, tiktok);
    expect(refresh.mock.calls).toEqual([
      [tx, 'a4'],
      [tx, 'a4'],
    ]);
  });

  it('fails its transaction when the filler does', async () => {
    fill({ refresh: () => Promise.reject(new Error('no job')) });
    await expect(refreshBalance(tx, tiktok)).rejects.toThrow('no job');
  });
});

it('a platform has one filler', () => {
  const away = fill({});
  expect(() => fill({})).toThrow('registerBalance: tiktok has one already');
  away();
  fill({});
  away();
  expect(() => fill({})).toThrow();
});
