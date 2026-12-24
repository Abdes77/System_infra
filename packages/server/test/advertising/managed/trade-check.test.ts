// The trade check (Q41.1216): what waits for a person, what staff allowed, and TikTok's number.
import { commitChange, getTenantDb, type TenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { missingFor, readDetails, saveDetails } from '../../../src/advertising/managed/details.ts';
import { type ManagedPlatform, PLATFORM_RULES } from '../../../src/advertising/managed/rules.ts';
import { allowTrade, tradeState } from '../../../src/advertising/managed/trade-check.ts';
import { trades } from '../../../src/advertising/managed/trades.ts';
import { managedCase } from './attacks/cases.ts';

const NOW = '2027-03-01T10:00:00.000Z';
const PLATFORMS = Object.keys(PLATFORM_RULES) as ManagedPlatform[];
const HELD = trades()
  .filter((trade) => trade.held)
  .map((trade) => trade.key);
const FREE = trades()
  .filter((trade) => !trade.held)
  .map((trade) => trade.key);
const NUMBERS = Object.fromEntries(trades().map((trade, i) => [trade.key, String(1000 + i)]));
const actor = { userId: newId(), staffId: null, requestId: 'test.ads.trade' };

const ids: string[] = [];
async function fresh(): Promise<TenantDb> {
  const { tenantId } = await createTestTenant();
  ids.push(tenantId);
  return getTenantDb(tenantId);
}
afterAll(async () => {
  for (const id of ids) await purgeTenant(id);
});

const stateOf = (
  trade: string | null,
  tradeAllowed: string | null = null,
  over: Partial<Parameters<typeof tradeState>[0]> = {},
) =>
  tradeState({
    trade,
    tradeAllowed,
    heldTrades: HELD,
    tiktokTrades: NUMBERS,
    platform: 'google',
    ...over,
  });

const allow = (db: TenantDb, trade: string) =>
  commitChange(db, {
    actor,
    action: 'test.trade.allow',
    object: { kind: 'advertiser', id: db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => allowTrade(tx, { trade, now: NOW }),
    audit: () => ({}),
    events: () => [{ topic: 'test.trade.allow', payload: {} }],
  });
const saveTrade = (db: TenantDb, trade: string | null) =>
  saveDetails(db, actor, { values: { trade }, source: 'tenant', now: NOW });

describe('the state of a trade', () => {
  it.each(PLATFORMS)('%s: every held trade waits until exactly it is allowed', (platform) => {
    expect(HELD).toContain('other');
    for (const trade of HELD) {
      expect(stateOf(trade, null, { platform }), trade).toBe('trade_check');
      expect(stateOf(trade, trade, { platform }), trade).toBe('ok');
      for (const other of [...HELD, ...FREE].filter((key) => key !== trade)) {
        expect(stateOf(trade, other, { platform }), `${trade}, ${other}`).toBe('trade_check');
      }
    }
    for (const trade of FREE) expect(stateOf(trade, null, { platform }), trade).toBe('ok');
  });

  it('staff choose what is held', () => {
    expect(stateOf('bakery', null, { heldTrades: ['bakery'] })).toBe('trade_check');
    expect(stateOf('bakery', 'bakery', { heldTrades: ['bakery'] })).toBe('ok');
    expect(stateOf('weapons', null, { heldTrades: ['bakery'] })).toBe('ok');
  });

  it('no trade and a word that is no trade are never ok, not even allowed or free', () => {
    for (const trade of [null, '', 'Weapons', 'weapons ', 'wea\u200bpons', 'constructor', 'x']) {
      for (const heldTrades of [HELD, []]) {
        expect(stateOf(trade, null, { heldTrades }), String(trade)).toBe('trade_check');
        expect(stateOf(trade, trade, { heldTrades }), String(trade)).toBe('trade_check');
      }
    }
  });

  it('TikTok without a number waits for it, after the check; the others never', () => {
    const { bakery: _, weapons: __, ...some } = NUMBERS;
    for (const tiktokTrades of [null, {}, some]) {
      for (const platform of PLATFORMS) {
        const want = platform === 'tiktok' ? 'trade_value' : 'ok';
        expect(stateOf('bakery', null, { platform, tiktokTrades })).toBe(want);
        expect(stateOf('weapons', 'weapons', { platform, tiktokTrades })).toBe(want);
        expect(stateOf('weapons', null, { platform, tiktokTrades })).toBe('trade_check');
      }
    }
  });
});

describe('what staff allowed', () => {
  const now = async (db: TenantDb) => {
    const { members, tradeAllowed } = await readDetails(db);
    return stateOf(members.trade.value, tradeAllowed);
  };

  it('counts for this tenant and trade; another trade is checked again', async () => {
    const [db, other] = [await fresh(), await fresh()];
    await saveTrade(db, 'locksmith');
    await saveTrade(other, 'locksmith');
    expect(await now(db)).toBe('trade_check');
    await allow(db, 'locksmith');
    expect(await now(db)).toBe('ok');
    expect(await now(other)).toBe('trade_check');
    await saveTrade(db, 'weapons');
    expect(await now(db)).toBe('trade_check');
    // The answer names the trade staff looked at, not the one that is there by now.
    await allow(db, 'locksmith');
    expect(await now(db)).toBe('trade_check');
    await saveTrade(db, 'locksmith');
    expect(await now(db)).toBe('ok');
  });

  it('leaves the data as it is, and can come before it', async () => {
    const db = await fresh();
    await allow(db, 'other');
    await saveTrade(db, 'other');
    expect(await now(db)).toBe('ok');
    await allow(db, 'gambling');
    const details = await readDetails(db);
    expect(details.members.trade).toEqual({ value: 'other', source: 'tenant' });
    expect(details).toMatchObject({ tradeAllowed: 'gambling', version: 3 });
    await expect(allow(db, 'Gambling')).rejects.toBeInstanceOf(ValidationError);
    expect((await readDetails(db)).version).toBe(3);
  });

  it(managedCase('M6-9').title, async () => {
    const db = await fresh();
    await allow(db, 'locksmith');
    const states = async () => {
      const { tradeAllowed } = await readDetails(db);
      return ['gambling', 'weapons', 'locksmith'].map((trade) => stateOf(trade, tradeAllowed));
    };
    expect(await states()).toEqual(['trade_check', 'trade_check', 'ok']);
    await allow(db, 'gambling');
    expect((await states()).slice(0, 2)).toEqual(['ok', 'trade_check']);
  });

  it(managedCase('M6-10').title, async () => {
    const db = await fresh();
    for (const platform of PLATFORMS) {
      expect(stateOf('other', null, { platform })).toBe('trade_check');
    }
    for (const trade of ['Other', 'unknown-trade']) {
      await expect(saveTrade(db, trade)).rejects.toBeInstanceOf(ValidationError);
    }
    const details = await readDetails(db);
    expect(details.members.trade).toEqual({ value: null, source: null });
    expect(details.version).toBe(0);
    for (const platform of PLATFORMS) expect(missingFor(details, platform)).toContain('trade');
    expect(stateOf(null)).toBe('trade_check');
  });
});
