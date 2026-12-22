// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createAdGroup } from '../src/ad-group.ts';
import { bidForGoal, bidOf } from '../src/bid.ts';
import { createCampaign } from '../src/campaign.ts';
import type { WireBid } from '../src/wire.ts';
import { defaultContext as ctx } from './conformance/context.ts';
import { adGroupInput, bid, bodyOf, campaignInput } from './create-inputs.ts';

const GOALS = ['leads', 'calls', 'sales', 'visits'] as const;
const target: WireBid = { strategy: 'target_cost', targetMinor: 1_800, maxClickMinor: null };

describe('what both requests of a creation send', () => {
  it.each([
    ['clicks', bid(), 'LOWEST_COST_WITHOUT_CAP', undefined],
    ['results', bid({ strategy: 'max_conversions' }), 'LOWEST_COST_WITHOUT_CAP', undefined],
    ['clicks with a cap', bid({ maxClickMinor: 300 }), 'LOWEST_COST_WITH_BID_CAP', 300],
    [
      'results with a cap',
      bid({ strategy: 'max_conversions', maxClickMinor: 300 }),
      'LOWEST_COST_WITH_BID_CAP',
      300,
    ],
    ['a target', target, 'COST_CAP', 1_800],
  ])(
    'bid-create: %s: the strategy on the campaign, the amount on the ad set',
    (_, wanted, strategy, amount) => {
      const campaign = bodyOf(createCampaign.build(ctx, campaignInput({ bid: wanted })));
      expect(campaign.bid_strategy).toBe(strategy);
      expect(campaign).not.toHaveProperty('bid_amount');
      const adSet = bodyOf(createAdGroup.build(ctx, adGroupInput({ bid: wanted })));
      expect(adSet.bid_amount).toBe(amount);
      expect(adSet).not.toHaveProperty('bid_strategy');
    },
  );

  it('bid-create: the strategy is sent for every goal', () => {
    for (const goal of GOALS) {
      for (const wanted of [bid(), bid({ strategy: 'max_conversions' }), target]) {
        const body = bodyOf(createCampaign.build(ctx, campaignInput({ goal, bid: wanted })));
        expect(body.bid_strategy).toMatch(/^(?:LOWEST_COST_WITHOUT_CAP|COST_CAP)$/);
      }
    }
  });

  it('bid-create: the most for one click throws for leads and calls, in campaign and ad set', () => {
    for (const goal of ['leads', 'calls'] as const) {
      const capped = { goal, bid: bid({ maxClickMinor: 300 }) };
      expect(() => bidForGoal(ctx, goal, capped.bid)).toThrow(TypeError);
      expect(() => createCampaign.build(ctx, campaignInput(capped))).toThrow(TypeError);
      expect(() => createAdGroup.build(ctx, adGroupInput(capped))).toThrow(TypeError);
    }
  });
});

describe('the amount', () => {
  it('bid-create: goes out in the unit of the currency, never times 1,000', () => {
    const amount = (currency: string, currencyDigits: number) =>
      bidOf({ ...ctx, currency, currencyDigits }, bid({ maxClickMinor: 300 })).amount;
    expect(amount('USD', 2)).toBe(300);
    expect(amount('JPY', 0)).toBe(300);
    expect(amount('TWD', 2)).toBe(3);
  });

  it.each([
    ['a target without an amount', { ...target, targetMinor: null }],
    ['a target with a cap', { ...target, maxClickMinor: 300 }],
    ['clicks with a target', bid({ targetMinor: 1_800 })],
    ['results with a target', bid({ strategy: 'max_conversions', targetMinor: 1_800 })],
    ['a cap of 0', bid({ maxClickMinor: 0 })],
    ['a target of 0', { ...target, targetMinor: 0 }],
    ['a negative cap', bid({ maxClickMinor: -300 })],
    ['a broken cap', bid({ maxClickMinor: 2.5 })],
    ['a strategy Meta does not have', bid({ strategy: 'manual' as 'max_clicks' })],
  ])('bid-create: %s throws', (_, wanted) => {
    expect(() => bidOf(ctx, wanted)).toThrow(TypeError);
  });
});
