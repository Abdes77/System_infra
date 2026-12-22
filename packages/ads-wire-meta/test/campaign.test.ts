// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createCampaign } from '../src/campaign.ts';
import type { CreateCampaignInput } from '../src/wire.ts';
import { errorOf, expectSturdy, goodOf, respond, unreadable } from './answer.ts';
import { defaultContext as ctx } from './conformance/context.ts';
import { bodyOf, campaignInput, targeting } from './create-inputs.ts';

const build = (more: object = {}) =>
  createCampaign.build(ctx, campaignInput(more as Partial<CreateCampaignInput>));

describe('createCampaign', () => {
  it('campaign-paused: PAUSED, AUCTION and no shared budget, whatever the input holds', () => {
    for (const more of [
      {},
      { status: 'active' },
      { status: 'ACTIVE', buying_type: 'RESERVED', is_adset_budget_sharing_enabled: 1 },
      { status: undefined },
      { goal: 'leads', categories: ['housing'] },
      { startDay: '2026-12-22' },
    ]) {
      expect(bodyOf(build(more))).toMatchObject({
        status: 'PAUSED',
        buying_type: 'AUCTION',
        is_adset_budget_sharing_enabled: 0,
      });
    }
  });

  it.each([
    ['a search campaign', { kind: 'search' }],
    ['a Performance Max campaign', { kind: 'performance_max' }],
    ['a demand campaign', { kind: 'demand_gen' }],
    ['a product campaign', { kind: 'product' }],
    ['no daily budget', { dailyMinor: null }],
    ['a daily budget of 0', { dailyMinor: 0 }],
    ['negative keywords', { negativeKeywords: ['free'] }],
    ['local services', { localServices: true }],
    ['an unknown goal', { goal: 'awareness' }],
    ['a name without the marker', { name: 'Spring' }],
    ['a marker that is not at the end', { name: 'Spring [k3x9m2p7q4wd] 2' }],
    ['a marker without its space', { name: 'Spring[k3x9m2p7q4wd]' }],
    ['the marker of another', { marker: 'aaaaaaaaaaaa' }],
    ['an empty marker', { name: 'Spring []', marker: '' }],
    ['no end', { endDay: '' }],
    ['an end that is past', { startDay: '2026-12-01', endDay: '2026-12-21' }],
    ['an end before the start', { endDay: '2027-01-03' }],
    ['a start that does not exist', { startDay: '2026-13-01' }],
  ])('campaign-throws: %s', (_, more) => {
    expect(() => build(more)).toThrow(TypeError);
  });

  it('campaign: the days and the people are not sent', () => {
    const body = bodyOf(build({ targeting: targeting({ ageMin: 30 }) }));
    expect(Object.keys(body).filter((name) => /time|day|targeting/.test(name))).toEqual([]);
  });

  it('create-repeat-key: the campaign sends requestId in the header; a bad one throws', () => {
    expect(build({ requestId: 'c_1-Z' }).headers['x-client-idempotent-key']).toBe('c_1-Z');
    for (const requestId of ['', 'a b', 'a.b', 'a'.repeat(129), undefined, null]) {
      expect(() => build({ requestId })).toThrow(TypeError);
    }
  });

  it('create-no-id: a campaign without an id is unknown', () => {
    const parse = (body: unknown) => createCampaign.parse(ctx, campaignInput(), respond(body));
    expect(goodOf(parse({ id: '4001' }))).toEqual({ id: '4001' });
    for (const body of [{}, { success: true }, { id: null }, { id: '' }, { id: 'x' }, [], '']) {
      expect(errorOf(parse(body))).toMatchObject(unreadable);
    }
    expectSturdy(createCampaign, campaignInput(), [{ id: '4001' }]);
  });
});
