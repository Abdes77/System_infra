// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createAdGroup } from '../src/ad-group.ts';
import type { CreateAdGroupInput } from '../src/wire.ts';
import { errorOf, expectSturdy, goodOf, respond, unreadable } from './answer.ts';
import { defaultContext as ctx } from './conformance/context.ts';
import { adGroupInput, bid, bodyOf, place, radius, targeting } from './create-inputs.ts';

const GOALS = ['leads', 'calls', 'sales', 'visits'] as const;
const FACETS = ['industry', 'job_function', 'seniority', 'firm_size', 'audience'] as const;
const build = (more: object = {}, context = ctx) =>
  createAdGroup.build(context, adGroupInput(more as Partial<CreateAdGroupInput>));

describe('days', () => {
  it('adset-end: the end is always sent, as the last second in the zone', () => {
    for (const goal of GOALS) {
      for (const status of ['active', 'paused']) {
        const body = bodyOf(build({ goal, status }));
        expect(body.start_time).toBe('2027-01-04T00:00:00-0500');
        expect(body.end_time).toBe('2027-01-31T23:59:59-0500');
      }
    }
  });

  it('adset-end: a start of today or before is left out, the end stays', () => {
    // 03:00 UTC on the 23rd is still the 22nd in New York.
    const late = { ...ctx, now: '2026-12-23T03:00:00.000Z' };
    for (const startDay of ['2026-12-22', '2026-12-21', '2025-01-01']) {
      const body = bodyOf(build({ startDay, endDay: '2026-12-31' }, late));
      expect(body).not.toHaveProperty('start_time');
      expect(body.end_time).toBe('2026-12-31T23:59:59-0500');
    }
    expect(bodyOf(build({ startDay: '2026-12-23' }, late)).start_time).toBe(
      '2026-12-23T00:00:00-0500',
    );
  });

  it('adset-bad-end: an end that is empty, impossible, past or before the start throws', () => {
    const past = { startDay: '2026-12-01' };
    for (const more of [
      ...['', '0', '2027-02-30', '2027-1-31', '31.01.2027', undefined, null, 0].map((endDay) => ({
        endDay,
      })),
      { ...past, endDay: '2026-12-21' },
      { ...past, endDay: '1970-01-01' },
      { endDay: '2027-01-03' },
      { startDay: '', endDay: '2027-01-31' },
    ]) {
      expect(() => build(more), JSON.stringify(more)).toThrow(TypeError);
    }
  });

  it('adset-bad-end: what is built never holds an empty, 0 or past end', () => {
    let built = 0;
    for (const startDay of ['2026-12-01', '2026-12-22', '2027-01-04']) {
      for (const endDay of ['', '0', '1970-01-01', '2026-12-21', '2026-12-22', '2027-01-04']) {
        let body: { end_time: string };
        try {
          body = bodyOf(build({ startDay, endDay }));
        } catch {
          continue;
        }
        built += 1;
        expect(body.end_time).toMatch(/^\d{4}-\d\d-\d\dT23:59:59-0500$/);
        expect(Date.parse(body.end_time.replace(/00$/, ':00'))).toBeGreaterThan(
          Date.parse(ctx.now),
        );
      }
    }
    // Today for the two earlier starts, and 4 January for all three.
    expect(built).toBe(5);
  });
});

describe('what the ad set asks for', () => {
  it('adset-advantage: advantage_audience is 0 for every goal, and the shop has no switch', () => {
    for (const goal of GOALS) {
      const body = bodyOf(build({ goal }));
      expect(body.targeting.targeting_automation).toEqual({ advantage_audience: 0 });
      expect(body).not.toHaveProperty('destination_spec');
      expect(body.billing_event).toBe('IMPRESSIONS');
    }
  });

  it('adset-places: the places and people asked for are sent, location_types never', () => {
    const wanted = targeting({
      places: [place('region:US:3847'), radius(80)],
      excludedPlaces: [place('zip:US:94304')],
      ageMin: 25,
      gender: 'male',
    });
    const { body } = build({ targeting: wanted });
    expect(JSON.parse(`${body}`).targeting).toEqual({
      geo_locations: {
        regions: [{ key: '3847' }],
        custom_locations: [
          { latitude: 40.7128, longitude: -74.006, radius: 80, distance_unit: 'kilometer' },
        ],
      },
      excluded_geo_locations: { zips: [{ key: 'US:94304' }] },
      age_min: 25,
      user_age_unknown: false,
      genders: [1],
      targeting_automation: { advantage_audience: 0 },
    });
    expect(body).not.toContain('location_types');
    expect(() => build({ targeting: targeting({ places: [] }) })).toThrow(TypeError);
  });

  it.each([
    ['a budget', { dailyMinor: 2_500 }],
    ['a budget of 0', { dailyMinor: 0 }],
    ['a name without the marker', { name: 'Spring' }],
    ['a name of over 400 characters', { name: `${'x'.repeat(386)} [k3x9m2p7q4wd]` }],
    ['a kind Meta does not have', { campaignKind: 'search' }],
    ['a status it cannot start with', { status: 'removed' }],
    ['an unknown goal', { goal: 'awareness' }],
    ['a campaign that is no id', { campaignId: 'act_1001' }],
    ['a bid Meta does not have', { bid: bid({ targetMinor: 100 }) }],
  ])('adset-throws: %s', (_, more) => {
    expect(() => build(more)).toThrow(TypeError);
  });

  it('adset-throws: a name of 400 characters still passes', () => {
    const name = `${'x'.repeat(385)} [k3x9m2p7q4wd]`;
    expect(name).toHaveLength(400);
    expect(bodyOf(build({ name })).name).toBe(name);
  });

  it('adset-throws: a facet other than interest, also beside one', () => {
    const interest = { facet: 'interest', id: '6003107902433', label: 'Baseball' } as const;
    for (const facet of FACETS) {
      const targets = [interest, { facet, id: '1', label: 'x' }];
      expect(() => build({ targeting: targeting({ targets }) })).toThrow(TypeError);
    }
    const broken = targeting({ targets: [{ ...interest, id: 'Baseball' }] });
    expect(() => build({ targeting: broken })).toThrow(TypeError);
  });

  it('adset-throws: leads and calls without the Page; sales and visits do not name it', () => {
    const noPage = { ...ctx, identityId: null };
    for (const goal of ['leads', 'calls']) {
      expect(() => build({ goal }, noPage)).toThrow(TypeError);
      expect(bodyOf(build({ goal })).promoted_object).toEqual({ page_id: '3001' });
    }
    for (const goal of ['sales', 'visits']) {
      expect(bodyOf(build({ goal }, noPage))).not.toHaveProperty('promoted_object');
    }
  });

  it('adset-eu: a German place builds without payor and beneficiary', () => {
    const berlin = { ...ctx, currency: 'EUR', timeZone: 'Europe/Berlin' };
    for (const id of ['country:DE', 'region:DE:1', 'city:DE:2', 'zip:DE:10115']) {
      const { body } = build({ targeting: targeting({ places: [place(id)] }) }, berlin);
      expect(body).toContain('"geo_locations":{"');
      expect(body).not.toMatch(/dsa_payor|dsa_beneficiary/);
    }
  });
});

describe('the request and its answer', () => {
  it('create-repeat-key: the ad set sends requestId in the header; a bad one throws', () => {
    expect(build({ requestId: 'a_1-Z' }).headers['x-client-idempotent-key']).toBe('a_1-Z');
    for (const requestId of ['', 'a b', 'ä', 'a'.repeat(129), undefined, null]) {
      expect(() => build({ requestId })).toThrow(TypeError);
    }
  });

  it('create-no-id: an ad set without an id is unknown', () => {
    const parse = (body: unknown) => createAdGroup.parse(ctx, adGroupInput(), respond(body));
    expect(goodOf(parse({ id: '5001' }))).toEqual({ id: '5001' });
    for (const body of [{}, { success: true }, { id: null }, { id: 'x' }, '']) {
      expect(errorOf(parse(body))).toMatchObject(unreadable);
    }
    expectSturdy(createAdGroup, adGroupInput(), [{ id: '5001' }]);
  });
});
