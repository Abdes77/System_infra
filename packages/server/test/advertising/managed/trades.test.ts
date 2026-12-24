// The trades a customer can name (Q41.1205).
import { describe, expect, it } from 'vitest';
import { isHeld, tiktokTradeOf, tradeOf, trades } from '../../../src/advertising/managed/trades.ts';

const HELD = [
  'adult',
  'alcohol',
  'finance',
  'gambling',
  'garage_doors',
  'health',
  'legal_claims',
  'locksmith',
  'other',
  'weapons',
];
/** `Customer.Industry` without `Internal`, which Microsoft keeps for itself. */
const INDUSTRIES = [
  'AgencySalesHouse',
  'Automotive',
  'ConsumerPackagedGoods',
  'Education',
  'Entertainment',
  'FinancialServices',
  'FoodServices',
  'Gaming',
  'GovernmentNonprofitPolitical',
  'Healthcare',
  'NA',
  'Other',
  'Pharmaceuticals',
  'PublishingAndWebMedia',
  'RealEstate',
  'Retail',
  'Services',
  'Technology',
  'Telecommunications',
  'TravelHospitality',
];

describe('the trades', () => {
  it('are 40 to 70, each with its own key of at most 60 characters and an English label', () => {
    const all = trades();
    expect(all.length).toBeGreaterThanOrEqual(40);
    expect(all.length).toBeLessThanOrEqual(70);
    expect(new Set(all.map((t) => t.key)).size).toBe(all.length);
    for (const trade of all) {
      expect(trade.key).toMatch(/^[a-z][a-z_]{0,59}$/);
      expect(trade.label.en?.trim()).toBeTruthy();
      expect(Object.keys(trade).sort()).toEqual(['held', 'key', 'label', 'microsoft']);
      expect(INDUSTRIES, trade.key).toContain(trade.microsoft);
    }
  });

  it('hold exactly the trades of the spec', () => {
    const held = trades().filter((t) => t.held);
    expect(held.map((t) => t.key).sort()).toEqual(HELD);
  });

  // A customer whose trade is held must not find it under a wider or a second name that is free.
  it('no free trade names a held one, or says that it is not meant', () => {
    const held =
      /lock|garage|loan|insur|invest|financ|credit|doctor|dentist|therap|medic|pharma|optic|legal|law|claim|gambl|betting|casino|alcohol|\b(bar|wine|beer)\b|weapon|hunt|\bgun|adult|entertainment|online|other/i;
    const free = trades().filter((t) => !t.held);
    for (const { key, label } of free) {
      expect(`${key} ${label.en}`.replace(/ \(not [^)]*\)$/, '')).not.toMatch(held);
    }
    expect(
      Object.fromEntries(free.map((t) => [t.key, /\(not (.*)\)$/.exec(t.label.en ?? '')?.[1]])),
    ).toMatchObject({
      windows_doors: 'garage doors',
      handyman: 'locks or garage doors',
      security: 'locks',
      beauty_salon: 'medical treatments',
      events: 'gambling or adult',
      consulting: 'finance or legal',
    });
    // A way of selling, not a trade: anything could stand behind it.
    expect(isHeld('online_shop', [])).toBe(true);
  });

  it('cannot be changed', () => {
    expect(Object.isFrozen(trades())).toBe(true);
    expect(Object.isFrozen(tradeOf('bakery'))).toBe(true);
    expect(Object.isFrozen(tradeOf('bakery')?.label)).toBe(true);
  });

  it('are found by key; a word that is not a key is no trade and is held', () => {
    expect(tradeOf('bakery')?.microsoft).toBe('FoodServices');
    for (const key of ['nothing', '', '__proto__', 'constructor', 'Bakery']) {
      expect(tradeOf(key)).toBeNull();
      expect(isHeld(key, [])).toBe(true);
    }
    expect(isHeld('bakery', HELD)).toBe(false);
    expect(isHeld('weapons', HELD)).toBe(true);
    expect(isHeld('weapons', [])).toBe(false);
  });

  it('give TikTok the number staff set, and null without one', () => {
    const set = { bakery: '290000000001', nothing: '7' };
    expect(tiktokTradeOf('bakery', set)).toBe('290000000001');
    expect(tiktokTradeOf('florist', set)).toBeNull();
    expect(tiktokTradeOf('bakery', null)).toBeNull();
    expect(tiktokTradeOf('nothing', set)).toBeNull();
    expect(tiktokTradeOf('constructor', set)).toBeNull();
  });
});
